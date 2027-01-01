import CoreLocation
import CoreMotion
import CoreTelephony
import ExpoModulesCore
import Network
import UIKit

/// Records where the person goes. GPS runs at its best from the start to the end, with one setting that never changes, and nothing else runs
/// beside it. The positions are collected here, so that JavaScript only wakes up once in a while. Nothing of this keeps a screen or a timer busy.
final class Recorder: NSObject, CLLocationManagerDelegate {
  /// There is something to take.
  var onPositions: () -> Void = {}
  private(set) var isOn = false {
    didSet { MapRequests.change { $0.isRecording = isOn } }
  }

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

/// Stands between the map and the internet during a recording, so that the mobile radio can sleep. Tiles that the phone already has are shown at once,
/// but the map also asks whether they are still the same: at every look if their service does not say how long they are good, otherwise whenever that
/// time is over. What it could not load, it tries again and again. All of that also goes on in a pocket, because a recording keeps the app awake.
final class MapRequests: URLProtocol {
  struct State {
    var isRecording = false
    /// Nobody looks at the map from then on.
    var restsFrom: Date?
    /// Since then, the map wanted something that the phone does not have.
    var missed = false
    /// How many questions were answered here since the app was started.
    var answered = 0
  }
  private static var state = State()
  private static let lock = NSLock()
  /// The requests come on other threads.
  @discardableResult
  static func change<T>(_ work: (inout State) -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return work(&state)
  }

  /// Only tiles, letters and symbols, which have a number in their address. The description of a map has none, and can lead to tiles that are soon gone.
  private static func isSaved(_ request: URLRequest) -> Bool {
    guard let url = request.url, request.value(forHTTPHeaderField: "If-None-Match") != nil || request.value(forHTTPHeaderField: "If-Modified-Since") != nil else {
      return false
    }
    return (url.path + (url.query ?? "")).rangeOfCharacter(from: .decimalDigits) != nil
  }

  override class func canInit(with request: URLRequest) -> Bool {
    let now = change { $0 }
    return now.isRecording && (isSaved(request) || now.restsFrom.map { $0 <= Date() } ?? false)
  }

  override class func canonicalRequest(for request: URLRequest) -> URLRequest {
    request
  }

  override func startLoading() {
    // "Not modified", and good for a day, so that the map does not ask again during this hike.
    if Self.isSaved(request), let url = request.url,
      let same = HTTPURLResponse(url: url, statusCode: 304, httpVersion: "HTTP/1.1", headerFields: ["Cache-Control": "max-age=86400"]) {
      Self.change { $0.answered += 1 }
      client?.urlProtocol(self, didReceive: same, cacheStoragePolicy: .notAllowed)
      client?.urlProtocolDidFinishLoading(self)
    } else {
      Self.change { $0.missed = true }
      client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
    }
  }

  override func stopLoading() {}

  /// So long, the map may finish what it is loading when the person puts the phone away. The mobile radio is awake then anyway.
  private static let finish = 20.0
  /// Returns whether something was missing while it rested.
  static func rest(_ rests: Bool) -> Bool {
    change {
      let missed = $0.missed
      $0.restsFrom = rests ? Date().addingTimeInterval(finish) : nil
      $0.missed = false
      return missed
    }
  }

  private(set) static var isThere = false
  /// Has to come before the first map. This module does not know the map library, so it looks for it by name. Without it, nothing changes.
  static func install() {
    let shared = NSSelectorFromString("sharedManager")
    guard let type = NSClassFromString("MLNNetworkConfiguration") as? NSObject.Type, type.responds(to: shared),
      let manager = type.perform(shared)?.takeUnretainedValue() as? NSObject, manager.responds(to: NSSelectorFromString("sessionConfiguration")),
      let configuration = manager.value(forKey: "sessionConfiguration") as? URLSessionConfiguration else {
      return
    }
    let others = (configuration.protocolClasses ?? []).filter { $0 != MapRequests.self }
    configuration.protocolClasses = [MapRequests.self] + others
    manager.setValue(configuration, forKey: "sessionConfiguration")
    isThere = true
  }
}

/// Without this text in the app, iOS would close it at the first use of a motion sensor.
private let maySense = Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil

/// The battery from 0 to 1, in steps of 1 %. What Apple offers to apps has steps of 5 % since iOS 17, and a short hike does not even take one of them.
/// These functions belong to macOS. The iPhone has them too, but Apple does not allow them in the App Store. Nil if iOS gives no answer.
private func exactBattery() -> Double? {
  typealias Copy = @convention(c) () -> Unmanaged<CFTypeRef>?
  typealias List = @convention(c) (CFTypeRef) -> Unmanaged<CFArray>?
  typealias Describe = @convention(c) (CFTypeRef, CFTypeRef) -> Unmanaged<CFDictionary>?
  guard let kit = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_LAZY), let copy = dlsym(kit, "IOPSCopyPowerSourcesInfo"),
    let list = dlsym(kit, "IOPSCopyPowerSourcesList"), let describe = dlsym(kit, "IOPSGetPowerSourceDescription"),
    let info = unsafeBitCast(copy, to: Copy.self)()?.takeRetainedValue(),
    let sources = unsafeBitCast(list, to: List.self)(info)?.takeRetainedValue() as? [AnyObject] else {
    return nil
  }
  for source in sources {
    if let about = unsafeBitCast(describe, to: Describe.self)(info, source)?.takeUnretainedValue() as? [String: Any],
      let now = about["Current Capacity"] as? Double, let full = about["Max Capacity"] as? Double, now >= 0, full > 0 {
      return min(1, now / full)
    }
  }
  return nil
}

/// How many bytes the whole phone has sent and received over the mobile network since it was started. Every waking of that radio costs more than what the
/// app computes in an hour.
private func mobileBytes() -> Double {
  var first: UnsafeMutablePointer<ifaddrs>?
  guard getifaddrs(&first) == 0 else {
    return 0
  }
  defer { freeifaddrs(first) }
  var sum = 0.0
  var next = first
  while let item = next?.pointee {
    next = item.ifa_next
    if item.ifa_addr?.pointee.sa_family == UInt8(AF_LINK), String(cString: item.ifa_name).hasPrefix("pdp_ip"),
      let counters = item.ifa_data?.assumingMemoryBound(to: if_data.self).pointee {
      sum += Double(counters.ifi_ibytes) + Double(counters.ifi_obytes)
    }
  }
  return sum
}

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

    OnCreate {
      MapRequests.install()
    }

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

    /// While the map rests, it gets nothing new from the internet, as long as a recording runs. When it goes on, this says whether it missed something
    /// that could be loaded now. Without any network, the map tries again by itself as soon as there is one.
    AsyncFunction("restMap") { (rests: Bool, promise: Promise) in
      guard MapRequests.rest(rests) else {
        promise.resolve(false)
        return
      }
      let network = NWPathMonitor()
      network.pathUpdateHandler = { path in
        network.pathUpdateHandler = nil
        network.cancel()
        promise.resolve(path.status == .satisfied)
      }
      network.start(queue: .main)
    }

    /// For the battery log. True from about 10 seconds after the phone was locked. Always false without a passcode.
    AsyncFunction("isLocked") { () -> Bool in
      MainActor.assumeIsolated { !UIApplication.shared.isProtectedDataAvailable }
    }.runOnQueue(.main)

    /// For the battery log: what the app itself used since it was started, and what the whole phone does.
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
        "graphics": Double(power.gpu_energy.task_gpu_utilisation) / 1_000_000_000,
        "network": self.phone.serviceCurrentRadioAccessTechnology?.values.first ?? "",
        "mobile": mobileBytes(),
      ]
      #if arch(arm64)
      usage["joules"] = Double(power.task_energy) / 1_000_000_000
      #endif
      let brightness: Double? = MainActor.assumeIsolated {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.screen.brightness }.first.map { Double($0) }
      }
      usage["brightness"] = brightness
      usage["battery"] = exactBattery()
      if MapRequests.isThere {
        usage["answered"] = Double(MapRequests.change { $0.answered })
      }
      return usage
    }.runOnQueue(.main)
  }
}
