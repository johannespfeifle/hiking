import CoreLocation
import CoreMotion
import ExpoModulesCore
import UIKit

/// Tells iOS that a recording is running, so that it does not stop the app a few minutes after the screen went off. Meanwhile, it writes
/// down the air pressure and notices when the person stops and walks on. expo-location does none of this.
public final class BackgroundSessionModule: Module {
  /// The session ends as soon as nothing holds it anymore. Older versions of iOS do not know it.
  private var session: AnyObject?

  private let barometer = CMAltimeter()
  private var measuring = false
  /// Time in milliseconds and pressure in kPa, one after the other. Only touched on the main queue.
  private var pressures: [Double] = []
  /// The sensor answers every second. One value in this time is enough for someone who walks.
  private static let every = 4000.0

  private let activity = CMMotionActivityManager()
  private var watching = false
  private let pedometer = CMPedometer()
  private var counting = false
  /// Without this text in the app, iOS would close it at the first use of a motion sensor.
  private let maySense = Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil

  public func definition() -> ModuleDefinition {
    Name("BackgroundSession")

    /// `motion` is "walks", "stands" or "steps", see `src/lib/rest.ts`.
    Events("onMotion")

    /// Is called again when a rest starts or ends. Meanwhile the height stays the same, but the first steps matter.
    AsyncFunction("start") { (resting: Bool) in
      self.watch()
      if resting {
        self.stopMeasuring()
        self.count()
      } else {
        self.stopCounting()
        self.measure()
      }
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
      self.stopMeasuring()
      self.pressures = []
      self.stopCounting()
      if self.watching {
        self.activity.stopActivityUpdates()
      }
      self.watching = false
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

  /// The first time, iOS asks for "Motion & Fitness". Whoever says no gets heights from GPS only, and GPS stays on during rests.
  private func measure() {
    guard maySense, !measuring, CMAltimeter.isRelativeAltitudeAvailable() else {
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

  private func stopMeasuring() {
    if measuring {
      barometer.stopRelativeAltitudeUpdates()
    }
    measuring = false
  }

  /// The chip for motion runs anyway, and only wakes the app when something changes.
  private func watch() {
    guard maySense, !watching, CMMotionActivityManager.isActivityAvailable() else {
      return
    }
    watching = true
    activity.startActivityUpdates(to: .main) { [weak self] now in
      guard let self, let now else {
        return
      }
      if now.walking || now.running || now.cycling || now.automotive {
        self.sendEvent("onMotion", ["motion": "walks"])
      } else if now.stationary {
        self.sendEvent("onMotion", ["motion": "stands"])
      }
    }
  }

  /// It can notice the first steps sooner than `watch`. While the person walks it would wake the app all the time, so it only runs during rests.
  private func count() {
    guard maySense, !counting, CMPedometer.isStepCountingAvailable() else {
      return
    }
    counting = true
    pedometer.startUpdates(from: Date()) { [weak self] data, _ in
      guard let self, let data, data.numberOfSteps.intValue > 0 else {
        return
      }
      self.sendEvent("onMotion", ["motion": "steps"])
    }
  }

  private func stopCounting() {
    if counting {
      pedometer.stopUpdates()
    }
    counting = false
  }
}
