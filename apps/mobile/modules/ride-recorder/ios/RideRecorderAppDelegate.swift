import ExpoModulesCore
import UIKit

/// Finds a recording that was cut off, also when iOS starts the app in the background.
public final class RideRecorderAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    guard #available(iOS 17.0, *) else { return true }
    let center = NotificationCenter.default
    center.addObserver(
      forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
    ) { _ in
      RideRecorder.shared.resumeIfNeeded()
      RideRecorder.shared.cameToForeground()
    }
    center.addObserver(
      forName: UIApplication.willTerminateNotification, object: nil, queue: .main
    ) { _ in RideRecorder.shared.willTerminate() }
    // Before the first unlock after a restart the files cannot be read yet.
    center.addObserver(
      forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil, queue: .main
    ) { _ in RideRecorder.shared.resumeIfNeeded() }
    RideRecorder.shared.resumeIfNeeded()
    return true
  }
}
