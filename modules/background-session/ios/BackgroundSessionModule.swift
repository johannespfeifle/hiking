import CoreLocation
import CoreMotion
import ExpoModulesCore
import UIKit

/// Tells iOS that a recording is running, so that it does not stop the app a few minutes after the screen went off, and
/// writes down the air pressure meanwhile. expo-location does neither.
public final class BackgroundSessionModule: Module {
  /// The session ends as soon as nothing holds it anymore. Older versions of iOS do not know it.
  private var session: AnyObject?
  private let barometer = CMAltimeter()
  private var measuring = false
  /// Time in milliseconds and pressure in kPa, one after the other. Only touched on the main queue.
  private var pressures: [Double] = []
  /// The sensor answers every second. One value in this time is enough for someone who walks.
  private static let every = 4000.0

  public func definition() -> ModuleDefinition {
    Name("BackgroundSession")

    AsyncFunction("start") {
      self.measure()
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
      if self.measuring {
        self.barometer.stopRelativeAltitudeUpdates()
      }
      self.measuring = false
      self.pressures = []
    }.runOnQueue(.main)

    /// What was measured since the last call.
    AsyncFunction("takePressures") { () -> [Double] in
      defer { self.pressures = [] }
      return self.pressures
    }.runOnQueue(.main)

    /// For the battery log. True from about 10 seconds after the phone was locked. Always false without a passcode.
    AsyncFunction("isLocked") { () -> Bool in
      MainActor.assumeIsolated { !UIApplication.shared.isProtectedDataAvailable }
    }.runOnQueue(.main)
  }

  /// The first time, iOS asks for "Motion & Fitness". Whoever says no gets heights from GPS only.
  private func measure() {
    // Without this text in the app, iOS would close it here.
    guard !measuring, CMAltimeter.isRelativeAltitudeAvailable(),
      Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil
    else {
      return
    }
    measuring = true
    barometer.startRelativeAltitudeUpdates(to: .main) { [weak self] data, _ in
      guard let self, let data else {
        return
      }
      let now = Date().timeIntervalSince1970 * 1000
      if let last = self.pressures.dropLast().last, now - last < Self.every {
        return
      }
      self.pressures += [now, data.pressure.doubleValue]
    }
  }
}
