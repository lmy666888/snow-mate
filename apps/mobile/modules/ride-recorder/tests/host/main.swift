import CoreLocation
import UIKit
import UserNotifications

// A bare app around the real recorder, for scripts/test-recorder.mjs in the iOS
// Simulator. Not part of Snowmate. The simulator has no motion sensors and never
// locks, so this shows that recording, ending and going on work, and nothing about
// a locked phone.
final class Delegate: UIResponder, UIApplicationDelegate {
  private let access = CLLocationManager()

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let job = ProcessInfo.processInfo.arguments.last ?? ""
    if job == "silent" {
      Task { @MainActor in await recordWithSilentNotifications() }
      return true
    }
    let recorder = RideRecorder.shared
    recorder.resumeIfNeeded()
    say("resumed \(recorder.activeId ?? "none")")
    Timer.scheduledTimer(withTimeInterval: 2, repeats: false) { _ in
      if job == "record" {
        do { self.say("started " + (try recorder.start(alertTitle: "Test", alertBody: "Test"))) }
        catch { self.say("failed \(error)") }
      }
      if job == "finish" {
        Timer.scheduledTimer(withTimeInterval: 8, repeats: false) { _ in
          recorder.stop()
          self.say("stopped \(recorder.activeId ?? "none")")
        }
      }
    }
    return true
  }

  /// The recorder with a stand-in for iOS that never answers about notifications.
  @MainActor
  private func recordWithSilentNotifications() async {
    // A new simulator needs a while before it answers at all.
    for _ in 0..<30 {
      if await NotificationAccess.status() == .notDetermined { break }
    }
    Silence.question()
    var began = Date()
    await NotificationAccess.ask(within: 2)
    say(String(format: "asked %d times, %.1f s", Silence.questions, Date().timeIntervalSince(began)))
    Silence.everything()
    began = Date()
    let status = await NotificationAccess.status()
    say(String(format: "status %@, %.1f s", status == nil ? "none" : "some", Date().timeIntervalSince(began)))
    let recorder = RideRecorder.shared
    do { say("started " + (try recorder.start(alertTitle: "Test", alertBody: "Test"))) } catch {
      say("failed \(error)")
    }
    guard let end = try? RideRecorder.folder().appendingPathComponent("end") else { return }
    while !FileManager.default.fileExists(atPath: end.path) {
      try? await Task.sleep(nanoseconds: 200_000_000)
    }
    recorder.stop()
    say("stopped \(recorder.activeId ?? "none"), \(Silence.marker)")
  }

  private func say(_ text: String) {
    guard let folder = try? RideRecorder.folder() else { return }
    let url = folder.appendingPathComponent("log.txt")
    let old = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
    try? (old + text + "\n").write(to: url, atomically: true, encoding: .utf8)
  }
}
/// Replaces the calls of iOS themselves, so that the recorder needs no opening for
/// tests. Only this host contains it; check-phone-build.mjs looks for the marker.
enum Silence {
  static let marker = "snowmate.test.silent-notifications"
  private(set) static var questions = 0

  /// The person is never heard: the call returns, its answer never comes.
  static func question() {
    let block: @convention(block) (AnyObject, UInt, AnyObject?) -> Void = { _, _, _ in
      questions += 1
    }
    replace("requestAuthorizationWithOptions:completionHandler:", block)
  }

  /// The calls themselves never come back, as seen in the simulator.
  static func everything() {
    let one: @convention(block) (AnyObject, AnyObject?) -> Void = { _, _ in never() }
    let two: @convention(block) (AnyObject, AnyObject?, AnyObject?) -> Void = { _, _, _ in never() }
    replace("getNotificationSettingsWithCompletionHandler:", one)
    replace("removePendingNotificationRequestsWithIdentifiers:", one)
    replace("addNotificationRequest:withCompletionHandler:", two)
  }

  private static func never() { DispatchSemaphore(value: 0).wait() }

  private static func replace(_ name: String, _ block: Any) {
    guard let method = class_getInstanceMethod(UNUserNotificationCenter.self, Selector(name)) else {
      fatalError("iOS has no \(name)")
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
  }
}

/// iOS 27 ends apps without a scene at launch.
@objc(HostScene)
final class HostScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIViewController()
    window.makeKeyAndVisible()
    self.window = window
  }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
