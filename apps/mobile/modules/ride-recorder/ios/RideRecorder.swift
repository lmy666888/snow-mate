import CoreLocation
import CoreMotion
import UIKit
import UserNotifications

/// Records a day in the pocket. JavaScript starts and stops it, and nothing else:
/// sensors, clocks and writing work without the app's screens.
///
/// Apple keeps an app running in the background for location updates when
/// - UIBackgroundModes has "location" and allowsBackgroundLocationUpdates is on,
/// - a CLBackgroundActivitySession is held, which allows it with When In Use access,
/// - a CLServiceSession is held, and both are made again right after a relaunch.
/// Source: developer.apple.com, "Handling location updates in the background".
/// The motion sensors then keep delivering, because the app is running.
@available(iOS 17.0, *)
final class RideRecorder: NSObject, CLLocationManagerDelegate {
  static let shared = RideRecorder()

  struct Problem: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
  }

  /// Kept beside the recordings while one is running, to find it after a crash.
  private struct Marker: Codable {
    let id: String
    let startedAtMs: Double
    let alertTitle: String
    let alertBody: String
  }

  private struct Active {
    let marker: Marker
    let url: URL
    let writer: RideWriter
    var chunks = RideChunks()
    /// Data that is not on the disk yet. Normally less than a second of it.
    var waiting = Data()
    var fixes: [Fix] = []
    var air: [(uptimeUs: Int64, kPa: Float, relativeM: Float)] = []
    var pushes: [Vector] = []
    var turns: [Vector] = []
    /// When each kind of data last came in, on the continuous clock.
    var heard: [String: Int64] = [:]
    var restarted: [String: Int64] = [:]
    var accuracy: Double?
    var ticks = 0
    var problem: String?
  }

  private let queue = DispatchQueue(label: "snowmate.ride-recorder", qos: .userInitiated)
  /// Calls about notifications wait for another process of iOS, sometimes for ever.
  /// They must never hold up the screen or the writing.
  private let alarms = DispatchQueue(label: "snowmate.ride-recorder.alarms")
  private let motion = CMMotionManager()
  private let altimeter = CMAltimeter()
  private lazy var operations: OperationQueue = {
    let operations = OperationQueue()
    operations.maxConcurrentOperationCount = 1
    operations.underlyingQueue = queue
    return operations
  }()
  // Used on `queue` only.
  private var active: Active?
  private var timer: DispatchSourceTimer?
  // Used on the main thread only.
  private var manager: CLLocationManager?
  private var activity: CLBackgroundActivitySession?
  private var service: AnyObject?
  private var renewOnForeground = false

  // MARK: - Files

  /// Documents, so that a Mac can fetch recordings with the Finder even when the app
  /// itself no longer opens. Left out of iCloud and computer backups.
  static func folder() throws -> URL {
    let files = FileManager.default
    var url = try files.url(
      for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true
    ).appendingPathComponent("rides", isDirectory: true)
    try files.createDirectory(
      at: url, withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
    return url
  }

  private static func markerURL() throws -> URL {
    try folder().appendingPathComponent("active.json")
  }

  static func file(_ id: String) throws -> URL {
    guard id.range(of: "^ride-[0-9]{8}-[0-9]{6}$", options: .regularExpression) != nil else {
      throw Problem("Not a recording")
    }
    return try folder().appendingPathComponent(id + ".snowride")
  }

  static func freeBytes() -> Int64 {
    let home = URL(fileURLWithPath: NSHomeDirectory())
    let values = try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
    return values?.volumeAvailableCapacityForImportantUsage ?? 0
  }

  // MARK: - Start and stop (main thread)

  func start(alertTitle: String, alertBody: String) throws -> String {
    guard queue.sync(execute: { active == nil }) else { throw Problem("Already recording") }
    let access = CLLocationManager().authorizationStatus
    guard access == .authorizedWhenInUse || access == .authorizedAlways else {
      throw Problem("Location is not allowed")
    }
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyyMMdd-HHmmss"
    let marker = Marker(
      id: "ride-" + format.string(from: Date()), startedAtMs: Date().timeIntervalSince1970 * 1000,
      alertTitle: alertTitle, alertBody: alertBody)
    try open(marker, resumed: false)
    do {
      try JSONEncoder().encode(marker).write(
        to: Self.markerURL(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      stop()
      throw error
    }
    return marker.id
  }

  func stop() {
    timerOff()
    motion.stopAccelerometerUpdates()
    motion.stopGyroUpdates()
    altimeter.stopRelativeAltitudeUpdates()
    manager?.stopUpdatingLocation()
    manager = nil
    activity?.invalidate()
    activity = nil
    if #available(iOS 18.0, *) { (service as? CLServiceSession)?.invalidate() }
    service = nil
    renewOnForeground = false
    queue.sync {
      guard var run = active else { return }
      collect(&run)
      run.waiting.append(run.chunks.event("stop"))
      flush(&run)
      run.writer.close()
      active = nil
    }
    if let marker = try? Self.markerURL() { try? FileManager.default.removeItem(at: marker) }
    alarms.async {
      UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [
        Self.alert
      ])
    }
  }

  /// Called on every launch. Goes on with a recording that was cut off, in the same
  /// file. The time in between stays empty.
  func resumeIfNeeded() {
    guard queue.sync(execute: { active == nil }), let url = try? Self.markerURL(),
      let data = try? Data(contentsOf: url),
      let marker = try? JSONDecoder().decode(Marker.self, from: data),
      let file = try? Self.file(marker.id)
    else { return }
    let changed =
      (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date
    let access = CLLocationManager().authorizationStatus
    // After a long pause the ski day is over: nobody expects the app to record then.
    guard let changed, Date().timeIntervalSince(changed) < 3 * 3600,
      access == .authorizedWhenInUse || access == .authorizedAlways
    else {
      try? FileManager.default.removeItem(at: url)
      return
    }
    try? open(marker, resumed: true)
    // Core Location only starts a new background session from the foreground.
    renewOnForeground = true
  }

  func cameToForeground() {
    guard renewOnForeground, queue.sync(execute: { active != nil }) else { return }
    renewOnForeground = false
    startLocation()
  }

  private func open(_ marker: Marker, resumed: Bool) throws {
    let url = try Self.file(marker.id)
    var run = Active(marker: marker, url: url, writer: try RideWriter(url))
    var system = utsname()
    uname(&system)
    let model = withUnsafeBytes(of: &system.machine) { bytes in
      String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
    #if targetEnvironment(simulator)
      let origin = "synthetic"
    #else
      let origin = "real_unverified"
    #endif
    let device = UIDevice.current
    device.isBatteryMonitoringEnabled = true
    let first = run.chunks.start([
      "schema": "snowmate.recording", "origin": origin, "device": model,
      "os": device.systemName + " " + device.systemVersion, "resumed": resumed,
      "app": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "",
    ])
    // Fails here, with a message on the screen, rather than on the mountain.
    try run.writer.append(first + run.chunks.clock(.now()))
    run.writer.sync()
    queue.sync { active = run }
    startLocation()
    queue.sync { startMotion() }
    timerOn()
    note()
  }

  private func startLocation() {
    let manager = self.manager ?? CLLocationManager()
    manager.delegate = self
    // No filter and best accuracy: Apple may suspend apps that ask for less.
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.distanceFilter = kCLDistanceFilterNone
    manager.activityType = .otherNavigation
    manager.pausesLocationUpdatesAutomatically = false
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    self.manager = manager
    // The new session is made before the old one is let go.
    if #available(iOS 18.0, *) { service = CLServiceSession(authorization: .whenInUse) }
    activity = CLBackgroundActivitySession()
    manager.startUpdatingLocation()
  }

  // MARK: - Sensors (queue)

  private func startMotion() {
    motion.accelerometerUpdateInterval = 0.01
    motion.startAccelerometerUpdates(to: operations) { [weak self] data, _ in
      guard let data else { return }
      let a = data.acceleration
      self?.active?.pushes.append(
        Vector(uptimeUs: micro(data.timestamp), x: Float(a.x), y: Float(a.y), z: Float(a.z)))
      self?.heard("acceleration")
    }
    motion.gyroUpdateInterval = 0.01
    motion.startGyroUpdates(to: operations) { [weak self] data, _ in
      guard let data else { return }
      let r = data.rotationRate
      self?.active?.turns.append(
        Vector(uptimeUs: micro(data.timestamp), x: Float(r.x), y: Float(r.y), z: Float(r.z)))
      self?.heard("rotation")
    }
    startAltimeter()
  }

  private func startAltimeter() {
    altimeter.startRelativeAltitudeUpdates(to: operations) { [weak self] data, _ in
      guard let data else { return }
      self?.active?.air.append(
        (micro(data.timestamp), data.pressure.floatValue, data.relativeAltitude.floatValue))
      self?.heard("pressure")
    }
  }

  private func heard(_ key: String) {
    active?.heard[key] = ClockReading.now().continuousUs
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    let fixes = locations.map { l in
      Fix(
        wallUs: micro(l.timestamp.timeIntervalSince1970), lat: l.coordinate.latitude,
        lon: l.coordinate.longitude, accuracy: Float(l.horizontalAccuracy),
        altitude: Float(l.altitude), verticalAccuracy: Float(l.verticalAccuracy),
        speed: Float(l.speed), speedAccuracy: Float(l.speedAccuracy), course: Float(l.course),
        courseAccuracy: Float(l.courseAccuracy))
    }
    let accuracy = locations.last?.horizontalAccuracy
    queue.async {
      self.active?.fixes.append(contentsOf: fixes)
      self.active?.accuracy = accuracy
      self.heard("gps")
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    let error = error as NSError
    log("location_error", ["domain": error.domain, "code": error.code])
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let status = manager.authorizationStatus
    log(
      "location_access",
      [
        "status": Int(status.rawValue),
        "precise": manager.accuracyAuthorization == .fullAccuracy,
      ])
    let lost = status != .authorizedWhenInUse && status != .authorizedAlways
    queue.async { self.active?.problem = lost ? "location" : nil }
  }

  private func log(_ name: String, _ detail: [String: Any]) {
    queue.async {
      guard var run = self.active else { return }
      self.active = nil
      run.waiting.append(run.chunks.event(name, detail))
      self.active = run
    }
  }

  // MARK: - Writing (queue)

  private func timerOn() {
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + 1, repeating: 1, leeway: .milliseconds(100))
    timer.setEventHandler { [weak self] in self?.tick() }
    timer.resume()
    self.timer = timer
  }

  private func timerOff() {
    timer?.cancel()
    timer = nil
  }

  private func tick() {
    guard var run = active else { return }
    // The struct has one owner while it changes, so that its arrays are not copied.
    active = nil
    collect(&run)
    flush(&run)
    run.ticks += 1
    if run.ticks % 5 == 0 { run.writer.sync() }
    let now = ClockReading.now().continuousUs
    // A sensor that went silent is asked again, once a minute.
    func silent(_ key: String, _ seconds: Int64) -> Bool {
      let since = max(run.heard[key] ?? 0, run.restarted[key] ?? 0)
      if since == 0 {
        run.restarted[key] = now
        return false
      }
      guard now - since > seconds * 1_000_000 else { return false }
      run.restarted[key] = now
      run.waiting.append(run.chunks.event("restart", ["sensor": key]))
      return true
    }
    let still = silent("acceleration", 60) || silent("rotation", 60)
    let airless = silent("pressure", 60)
    let lost = silent("gps", 60)
    let minute = run.ticks % 60 == 0
    active = run
    if still {
      motion.stopAccelerometerUpdates()
      motion.stopGyroUpdates()
      altimeter.stopRelativeAltitudeUpdates()
      startMotion()
    } else if airless {
      altimeter.stopRelativeAltitudeUpdates()
      startAltimeter()
    }
    if lost { DispatchQueue.main.async { self.manager?.startUpdatingLocation() } }
    if minute { DispatchQueue.main.async { self.note() } }
  }

  private func collect(_ run: inout Active) {
    // The clocks come first: the reader needs them for the samples that follow.
    run.waiting.append(run.chunks.clock(.now()))
    if !run.fixes.isEmpty { run.waiting.append(run.chunks.gps(run.fixes)) }
    if !run.air.isEmpty { run.waiting.append(run.chunks.pressure(run.air)) }
    if !run.turns.isEmpty { run.waiting.append(run.chunks.rotation(run.turns)) }
    if !run.pushes.isEmpty { run.waiting.append(run.chunks.acceleration(run.pushes)) }
    run.fixes.removeAll(keepingCapacity: true)
    run.air.removeAll(keepingCapacity: true)
    run.turns.removeAll(keepingCapacity: true)
    run.pushes.removeAll(keepingCapacity: true)
  }

  private func flush(_ run: inout Active) {
    do {
      try run.writer.append(run.waiting)
      run.waiting.removeAll(keepingCapacity: true)
      if run.problem == "disk" { run.problem = nil }
    } catch {
      // Kept and tried again every second. After about 30 minutes the oldest is given
      // up, or iOS would end the app for using too much memory.
      if run.waiting.count > 8_000_000 {
        run.waiting.removeAll()
        run.waiting.append(run.chunks.event("dropped", ["reason": "\(error)"]))
      }
      if run.problem != "disk" {
        run.problem = "disk"
        alertNow(run.marker)
      }
    }
  }

  // MARK: - The phone (main thread)

  private static let alert = "snowmate.recording.stopped"

  /// Notes the battery, and moves the alarm on. When the app dies the alarm is no
  /// longer moved, and iOS shows it by itself.
  private func note() {
    let device = UIDevice.current
    log(
      "phone",
      [
        "battery": Double(device.batteryLevel), "charging": device.batteryState != .unplugged,
        "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled,
        "thermal": ProcessInfo.processInfo.thermalState.rawValue,
        "freeMB": Self.freeBytes() / 1_000_000,
      ])
    queue.async {
      guard let marker = self.active?.marker else { return }
      self.schedule(marker, after: 240)
    }
  }

  private func alertNow(_ marker: Marker) { schedule(marker, after: 1) }

  private func schedule(_ marker: Marker, after seconds: TimeInterval) {
    let content = UNMutableNotificationContent()
    content.title = marker.alertTitle
    content.body = marker.alertBody
    content.sound = .default
    let request = UNNotificationRequest(
      identifier: seconds < 60 ? Self.alert + ".now" : Self.alert, content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false))
    alarms.async { UNUserNotificationCenter.current().add(request) }
  }

  func willTerminate() {
    queue.sync {
      guard var run = active else { return }
      collect(&run)
      run.waiting.append(run.chunks.event("terminated"))
      flush(&run)
      run.writer.sync()
      active = run
    }
  }

  func status() -> [String: Any] {
    let level = UIDevice.current.batteryLevel
    return queue.sync {
      guard let run = active else { return ["recording": false] }
      let now = ClockReading.now().continuousUs
      let ages = run.heard.mapValues { Double(now - $0) / 1e6 }
      return [
        "recording": true, "id": run.marker.id, "startedAtMs": run.marker.startedAtMs,
        "nowMs": Date().timeIntervalSince1970 * 1000,
        "bytes": Double(run.writer.size), "agesS": ages,
        "accuracyM": (run.accuracy ?? -1) > 0 ? run.accuracy! as Any : NSNull(),
        "battery": level < 0 ? NSNull() : Double(level) as Any,
        "problem": run.problem.map { $0 as Any } ?? NSNull(),
      ]
    }
  }

  var activeId: String? { queue.sync { active?.marker.id } }
}

/// Questions about notifications that always come to an end. Without an answer from
/// iOS a recording starts all the same: only the alarm may be missing then.
enum NotificationAccess {
  /// One queue for all of them, so that a stuck call holds one thread and not many.
  private static let queue = DispatchQueue(label: "snowmate.ride-recorder.access")

  /// Nil when iOS does not answer in time.
  static func status(within seconds: Double = 3) async -> UNAuthorizationStatus? {
    await answer(within: seconds) { done in
      UNUserNotificationCenter.current().getNotificationSettings { done($0.authorizationStatus) }
    }
  }

  /// Asks the person once. The time is long enough to read and answer; after it the
  /// question stays on the screen and can still be answered.
  static func ask(within seconds: Double = 20) async {
    guard await status() == .notDetermined else { return }
    let _: Bool? = await answer(within: seconds) { done in
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) {
        granted, _ in done(granted)
      }
    }
  }

  private static func answer<T>(
    within seconds: Double, _ call: @escaping (@escaping (T) -> Void) -> Void
  ) async -> T? {
    await withCheckedContinuation { continuation in
      let first = First(continuation)
      queue.async { call { first.answer($0) } }
      DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { first.answer(nil) }
    }
  }

  /// Passes on the first answer only.
  private final class First<T> {
    private let lock = NSLock()
    private var waiting: CheckedContinuation<T?, Never>?
    init(_ waiting: CheckedContinuation<T?, Never>) { self.waiting = waiting }
    func answer(_ value: T?) {
      lock.lock()
      let waiting = self.waiting
      self.waiting = nil
      lock.unlock()
      waiting?.resume(returning: value)
    }
  }
}

private func micro(_ seconds: TimeInterval) -> Int64 { Int64((seconds * 1e6).rounded()) }
