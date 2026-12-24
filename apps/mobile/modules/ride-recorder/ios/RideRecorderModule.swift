import CoreLocation
import CoreMotion
import ExpoModulesCore
import UIKit
import UserNotifications

public final class RideRecorderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RideRecorder")

    /// Facts only. The app decides what they mean and says so before the start.
    AsyncFunction("check") { () async -> [String: Any] in
      await Self.check()
    }

    /// Asks for whatever was not asked yet, one question after the other.
    AsyncFunction("askPermissions") { () async -> [String: Any] in
      await Permissions().ask()
      return await Self.check()
    }

    AsyncFunction("start") { (alertTitle: String, alertBody: String) throws -> String in
      guard #available(iOS 17.0, *) else { throw Exception(name: "Unsupported", description: "") }
      return try RideRecorder.shared.start(alertTitle: alertTitle, alertBody: alertBody)
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      if #available(iOS 17.0, *) { RideRecorder.shared.stop() }
    }.runOnQueue(.main)

    AsyncFunction("status") { () -> [String: Any] in
      guard #available(iOS 17.0, *) else { return ["recording": false] }
      return RideRecorder.shared.status()
    }.runOnQueue(.main)

    AsyncFunction("list") { () throws -> [[String: Any]] in
      guard #available(iOS 17.0, *) else { return [] }
      let keys: Set<URLResourceKey> = [.fileSizeKey]
      return try FileManager.default.contentsOfDirectory(
        at: RideRecorder.folder(), includingPropertiesForKeys: Array(keys)
      )
      .filter { $0.pathExtension == "snowride" }
      .map { url in
        [
          "id": url.deletingPathExtension().lastPathComponent, "uri": url.absoluteString,
          "bytes": Double((try? url.resourceValues(forKeys: keys))?.fileSize ?? 0),
        ]
      }
    }

    AsyncFunction("remove") { (id: String) throws in
      guard #available(iOS 17.0, *) else { return }
      guard RideRecorder.shared.activeId != id else {
        throw Exception(name: "Recording", description: "This recording is still running")
      }
      let file = try RideRecorder.file(id)
      // The results first: they must never outlive the recording.
      for url in try FileManager.default.contentsOfDirectory(
        at: file.deletingLastPathComponent(), includingPropertiesForKeys: nil)
      where url.lastPathComponent.hasPrefix(id + ".") && url != file {
        try FileManager.default.removeItem(at: url)
      }
      try FileManager.default.removeItem(at: file)
    }

    AsyncFunction("openSettings") {
      if let url = URL(string: UIApplication.openSettingsURLString) {
        UIApplication.shared.open(url)
      }
    }.runOnQueue(.main)
  }

  private static func check() async -> [String: Any] {
    guard #available(iOS 17.0, *) else { return ["supported": false] }
    let services = await Task.detached { CLLocationManager.locationServicesEnabled() }.value
    let notifications = await UNUserNotificationCenter.current().notificationSettings()
    let motion = CMMotionManager()
    #if targetEnvironment(simulator)
      let simulator = true
    #else
      let simulator = false
    #endif
    let main = await MainActor.run { () -> [String: Any] in
      let manager = CLLocationManager()
      let device = UIDevice.current
      device.isBatteryMonitoringEnabled = true
      return [
        "location": word(manager.authorizationStatus),
        "precise": manager.accuracyAuthorization == .fullAccuracy,
        "battery": device.batteryLevel < 0 ? NSNull() : Double(device.batteryLevel) as Any,
      ]
    }
    return main.merging([
      "supported": true, "simulator": simulator, "services": services,
      "motion": word(CMAltimeter.authorizationStatus()),
      "notifications": notifications.authorizationStatus == .notDetermined
        ? "undetermined"
        : notifications.authorizationStatus == .denied ? "denied" : "granted",
      "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled,
      "freeBytes": Double(RideRecorder.freeBytes()),
      "barometer": CMAltimeter.isRelativeAltitudeAvailable(),
      "accelerometer": motion.isAccelerometerAvailable, "gyroscope": motion.isGyroAvailable,
    ]) { a, _ in a }
  }
}

private func word(_ status: CLAuthorizationStatus) -> String {
  switch status {
  case .notDetermined: return "undetermined"
  case .authorizedAlways, .authorizedWhenInUse: return "granted"
  default: return "denied"
  }
}

private func word(_ status: CMAuthorizationStatus) -> String {
  switch status {
  case .notDetermined: return "undetermined"
  case .authorized: return "granted"
  default: return "denied"
  }
}

/// iOS answers these questions in three different ways, so this simply looks until the
/// person has decided.
@MainActor
private final class Permissions {
  private let manager = CLLocationManager()
  private let altimeter = CMAltimeter()

  func ask() async {
    if manager.authorizationStatus == .notDetermined {
      manager.requestWhenInUseAuthorization()
      await wait { self.manager.authorizationStatus != .notDetermined }
    }
    if CMAltimeter.isRelativeAltitudeAvailable(), CMAltimeter.authorizationStatus() == .notDetermined
    {
      altimeter.startRelativeAltitudeUpdates(to: .main) { _, _ in }
      await wait { CMAltimeter.authorizationStatus() != .notDetermined }
      altimeter.stopRelativeAltitudeUpdates()
    }
    _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [
      .alert, .sound,
    ])
  }

  private func wait(until done: () -> Bool) async {
    for _ in 0..<600 where !done() { try? await Task.sleep(nanoseconds: 200_000_000) }
  }
}
