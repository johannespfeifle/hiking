import CoreLocation
import ExpoModulesCore
import UIKit

/// Tells iOS that a recording is running, so that it does not stop the app a few minutes after the screen went off.
/// expo-location does not do this itself. It uses no sensor, so it costs no extra power.
public final class BackgroundSessionModule: Module {
  /// The session ends as soon as nothing holds it anymore. Older versions of iOS do not know it.
  private var session: AnyObject?

  public func definition() -> ModuleDefinition {
    Name("BackgroundSession")

    AsyncFunction("start") {
      guard #available(iOS 17.0, *), self.session == nil else {
        return
      }
      self.session = CLBackgroundActivitySession()
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      if #available(iOS 17.0, *) {
        (self.session as? CLBackgroundActivitySession)?.invalidate()
      }
      self.session = nil
    }.runOnQueue(.main)

    /// For the battery log. True from about 10 seconds after the phone was locked. Always false without a passcode.
    AsyncFunction("isLocked") { () -> Bool in
      MainActor.assumeIsolated { !UIApplication.shared.isProtectedDataAvailable }
    }.runOnQueue(.main)
  }
}
