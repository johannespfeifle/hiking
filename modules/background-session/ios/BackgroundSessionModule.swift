import CoreLocation
import CoreMotion
import CoreTelephony
import ExpoModulesCore
import UIKit

/// Records where the person goes. GPS runs at its best from the start to the end, with one setting that never changes, and nothing else runs
/// beside it. The positions are collected here, so that JavaScript only wakes up once in a while. Nothing of this keeps a screen or a timer busy.
final class Recorder: NSObject, CLLocationManagerDelegate {
  /// There is something to take.
  var onPositions: () -> Void = {}
  private(set) var isOn = false

  private let manager = CLLocationManager()
  /// Tells iOS that a recording is running, so that it does not stop the app with the screen off. Older versions of iOS do not know it.
  private var session: AnyObject?
  /// So far apart are the positions, in metres, and so long they are collected with the screen off, in seconds.
  private var metres = 5.0
  private var collect = 120.0
  private var startedAt = Date()
  private var lastTaken = Date()

  /// Time in milliseconds, latitude, longitude, height above the sea, how exact the height is, how exact the place is, metres per second, how exact
  /// they are, the direction in degrees, and how exact it is. What GPS does not know is negative.
  private var positions: [[Double]] = []
  /// Time in milliseconds and pressure in kPa, one after the other.
  private var pressures: [Double] = []

  private let barometer = CMAltimeter()
  private var measuring = false
  private var measuredAt = Date.distantPast
  /// The barometer would wake the app every second. One value in this time is enough, because nobody climbs more than some metres in it.
  private static let every = 20.0

  /// Is called again when one of them changes.
  func start(metres: Double, collect: Double, isWorkout: Bool) {
    self.metres = metres
    self.collect = collect
    // Apple names runs as workouts, but hikes and walking as other navigation, whose positions are "not tied to a road network, paths, or trails".
    manager.activityType = isWorkout ? .fitness : .otherNavigation
    guard !isOn else {
      if manager.distanceFilter != kCLDistanceFilterNone {
        manager.distanceFilter = metres
      }
      return
    }
    isOn = true
    startedAt = Date()
    lastTaken = startedAt
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest
    // Whoever stands still at the start needs a first position, and the first ones are rough.
    manager.distanceFilter = kCLDistanceFilterNone
    // iOS can pause GPS by itself, but does not start it again while the app is in the background.
    manager.pausesLocationUpdatesAutomatically = false
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    if #available(iOS 17.0, *) {
      session = CLBackgroundActivitySession()
    }
    manager.startUpdatingLocation()
  }

  func stop() {
    guard isOn else {
      return
    }
    isOn = false
    manager.stopUpdatingLocation()
    manager.allowsBackgroundLocationUpdates = false
    if #available(iOS 17.0, *) {
      (session as? CLBackgroundActivitySession)?.invalidate()
    }
    session = nil
    if measuring {
      barometer.stopRelativeAltitudeUpdates()
    }
    measuring = false
    positions = []
    pressures = []
  }

  /// What was measured since the last call.
  func take() -> [String: Any] {
    defer {
      positions = []
      pressures = []
      lastTaken = Date()
    }
    return ["positions": positions, "pressures": pressures]
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard isOn else {
      return
    }
    for l in locations where l.horizontalAccuracy >= 0 {
      positions.append([
        l.timestamp.timeIntervalSince1970 * 1000, l.coordinate.latitude, l.coordinate.longitude, l.altitude, l.verticalAccuracy, l.horizontalAccuracy,
        l.speed, l.speedAccuracy, l.course, l.courseAccuracy,
      ])
    }
    // From the first exact one on, iOS leaves the app alone until the person has moved.
    if manager.distanceFilter == kCLDistanceFilterNone, let last = locations.last, isFirst(last) {
      manager.distanceFilter = metres
    }
    measurePressure()
    let isOpen = UIApplication.shared.applicationState != .background
    if !positions.isEmpty, isOpen || Date().timeIntervalSince(lastTaken) >= collect {
      onPositions()
    }
  }

  /// Whether this is an exact position from GPS, which becomes the first point of the track. At the start, iOS also gives old ones, and some from
  /// Wi-Fi, which `src/lib/walked.ts` leaves out. GPS measures at every full second, and only GPS knows the speed. Nobody has to wait for it for ever.
  private func isFirst(_ l: CLLocation) -> Bool {
    guard l.horizontalAccuracy >= 0, l.horizontalAccuracy <= 10, l.timestamp >= startedAt else {
      return false
    }
    let time = l.timestamp.timeIntervalSince1970
    return l.speed >= 0 || abs(time - time.rounded()) <= 0.002 || l.timestamp.timeIntervalSince(startedAt) > 60
  }

  /// Mostly only that there is no position yet. iOS goes on looking for one.
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}

  /// Turns the barometer on for one value. The app is awake at that moment anyway. The first time, iOS asks for "Motion & Fitness".
  private func measurePressure() {
    guard maySense, !measuring, Date().timeIntervalSince(measuredAt) >= Self.every, CMAltimeter.isRelativeAltitudeAvailable() else {
      return
    }
    measuring = true
    measuredAt = Date()
    barometer.startRelativeAltitudeUpdates(to: .main) { [weak self] data, _ in
      guard let self, self.measuring else {
        return
      }
      self.barometer.stopRelativeAltitudeUpdates()
      self.measuring = false
      if let data {
        self.pressures += [Date().timeIntervalSince1970 * 1000, data.pressure.doubleValue]
      }
    }
  }
}

/// Without this text in the app, iOS would close it at the first use of a motion sensor.
private let maySense = Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil

public final class BackgroundSessionModule: Module {
  /// Only used on the main queue, like everything in it.
  private lazy var recorder: Recorder = {
    let recorder = Recorder()
    recorder.onPositions = { [weak self] in self?.sendEvent("onPositions") }
    return recorder
  }()
  private let pedometer = CMPedometer()
  private let phone = CTTelephonyNetworkInfo()

  public func definition() -> ModuleDefinition {
    Name("BackgroundSession")

    Events("onPositions")

    /// The first time, it has to be called while the app is open.
    AsyncFunction("start") { (metres: Double, collect: Double, isWorkout: Bool) in
      self.recorder.start(metres: metres, collect: collect / 1000, isWorkout: isWorkout)
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      self.recorder.stop()
    }.runOnQueue(.main)

    AsyncFunction("isOn") { () -> Bool in
      self.recorder.isOn
    }.runOnQueue(.main)

    AsyncFunction("take") { () -> [String: Any] in
      self.recorder.take()
    }.runOnQueue(.main)

    /// How many steps the person took between two times, in milliseconds. The iPhone counts them all day long, so looking them up costs nothing.
    AsyncFunction("steps") { (from: Double, to: Double, promise: Promise) in
      guard maySense, CMPedometer.isStepCountingAvailable() else {
        promise.resolve(nil as Int?)
        return
      }
      self.pedometer.queryPedometerData(from: Date(timeIntervalSince1970: from / 1000), to: Date(timeIntervalSince1970: to / 1000)) { data, _ in
        promise.resolve(data?.numberOfSteps.intValue)
      }
    }

    /// For the battery log. True from about 10 seconds after the phone was locked. Always false without a passcode.
    AsyncFunction("isLocked") { () -> Bool in
      MainActor.assumeIsolated { !UIApplication.shared.isProtectedDataAvailable }
    }.runOnQueue(.main)

    /// For the battery log: what the app itself used since it was started, and which mobile network the phone is in.
    AsyncFunction("usage") { () -> [String: Any] in
      var times = rusage()
      getrusage(RUSAGE_SELF, &times)
      var power = task_power_info_v2_data_t()
      var count = mach_msg_type_number_t(MemoryLayout<task_power_info_v2_data_t>.size / MemoryLayout<natural_t>.size)
      _ = withUnsafeMutablePointer(to: &power) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { numbers in
          task_info(mach_task_self_, task_flavor_t(TASK_POWER_INFO_V2), numbers, &count)
        }
      }
      var usage: [String: Any] = [
        "seconds": Double(times.ru_utime.tv_sec + times.ru_stime.tv_sec) + Double(times.ru_utime.tv_usec + times.ru_stime.tv_usec) / 1_000_000,
        "wakeups": Double(power.cpu_energy.task_interrupt_wakeups),
        "network": self.phone.serviceCurrentRadioAccessTechnology?.values.first ?? "",
      ]
      #if arch(arm64)
      usage["joules"] = Double(power.task_energy) / 1_000_000_000
      #endif
      return usage
    }
  }
}
