import CoreLocation
import UIKit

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

  private func say(_ text: String) {
    guard let folder = try? RideRecorder.folder() else { return }
    let url = folder.appendingPathComponent("log.txt")
    let old = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
    try? (old + text + "\n").write(to: url, atomically: true, encoding: .utf8)
  }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
