import Foundation

// The .snowride file, described in packages/ride-recording/src/format.ts.
// This file uses nothing from iOS, so that a Mac can test it.

/// The same moment on the three clocks of the phone, in microseconds.
struct ClockReading {
  let wallUs: Int64
  /// Stands still while the phone sleeps. Core Motion stamps samples with it.
  let uptimeUs: Int64
  let continuousUs: Int64

  static func now() -> ClockReading {
    ClockReading(
      wallUs: Int64((Date().timeIntervalSince1970 * 1e6).rounded()),
      uptimeUs: Int64(clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1000),
      continuousUs: Int64(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) / 1000))
  }
}

struct Fix {
  let wallUs: Int64
  let lat: Double
  let lon: Double
  let accuracy: Float
  let altitude: Float
  let verticalAccuracy: Float
  let speed: Float
  let speedAccuracy: Float
  let course: Float
  let courseAccuracy: Float
}

struct Vector {
  let uptimeUs: Int64
  let x: Float
  let y: Float
  let z: Float
}

struct RideChunks {
  enum Kind: UInt8 {
    case start = 1, clock, gps, pressure, acceleration, rotation, event
  }

  private var sequence: UInt32 = 0
  private static let table: [UInt32] = (0..<256).map { n in
    (0..<8).reduce(UInt32(n)) { c, _ in c & 1 == 1 ? 0xedb8_8320 ^ (c >> 1) : c >> 1 }
  }

  static func crc32(_ data: Data, seed: UInt32 = 0) -> UInt32 {
    ~data.reduce(~seed) { table[Int(($0 ^ UInt32($1)) & 255)] ^ ($0 >> 8) }
  }

  private mutating func chunk(_ kind: Kind, _ payload: Data) -> Data {
    var head = Data()
    head.append(contentsOf: [1, kind.rawValue, 0, 0])
    head.put(sequence)
    head.put(UInt32(payload.count))
    sequence += 1
    var out = Data("SNWR".utf8)
    out.append(head)
    out.put(Self.crc32(payload, seed: Self.crc32(head)))
    out.append(payload)
    return out
  }

  private mutating func json(_ kind: Kind, _ value: [String: Any]) -> Data {
    // A value JSON cannot hold must not stop the recording.
    let data =
      JSONSerialization.isValidJSONObject(value)
      ? try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) : nil
    return chunk(kind, data ?? Data("{}".utf8))
  }

  mutating func start(_ value: [String: Any]) -> Data {
    sequence = 0
    return json(.start, value)
  }

  mutating func event(_ name: String, _ detail: [String: Any] = [:]) -> Data {
    json(.event, detail.merging(["name": name]) { _, name in name })
  }

  mutating func clock(_ reading: ClockReading) -> Data {
    var data = Data()
    data.put(reading.wallUs)
    data.put(reading.uptimeUs)
    data.put(reading.continuousUs)
    return chunk(.clock, data)
  }

  mutating func gps(_ fixes: [Fix]) -> Data {
    var data = Data()
    for f in fixes {
      data.put(f.wallUs)
      data.put(f.lat.bitPattern)
      data.put(f.lon.bitPattern)
      for v in [
        f.accuracy, f.altitude, f.verticalAccuracy, f.speed, f.speedAccuracy, f.course,
        f.courseAccuracy,
      ] { data.put(v.bitPattern) }
    }
    return chunk(.gps, data)
  }

  mutating func pressure(_ samples: [(uptimeUs: Int64, kPa: Float, relativeM: Float)]) -> Data {
    var data = Data()
    for s in samples {
      data.put(s.uptimeUs)
      data.put(s.kPa.bitPattern)
      data.put(s.relativeM.bitPattern)
    }
    return chunk(.pressure, data)
  }

  mutating func acceleration(_ samples: [Vector]) -> Data { vectors(.acceleration, samples) }
  mutating func rotation(_ samples: [Vector]) -> Data { vectors(.rotation, samples) }

  private mutating func vectors(_ kind: Kind, _ samples: [Vector]) -> Data {
    // A sample out of order would not fit an unsigned distance from the first.
    let base = samples.map(\.uptimeUs).min() ?? 0
    var data = Data(capacity: 8 + samples.count * 16)
    data.put(base)
    for s in samples {
      data.put(UInt32(clamping: s.uptimeUs - base))
      data.put(s.x.bitPattern)
      data.put(s.y.bitPattern)
      data.put(s.z.bitPattern)
    }
    return chunk(kind, data)
  }
}

extension Data {
  fileprivate mutating func put<T: FixedWidthInteger>(_ value: T) {
    Swift.withUnsafeBytes(of: value.littleEndian) { append(contentsOf: $0) }
  }
}

/// Appends to one file. What was written before is never touched again.
final class RideWriter {
  struct Failure: Error, CustomStringConvertible {
    let code: Int32
    var description: String { String(cString: strerror(code)) }
    var full: Bool { code == ENOSPC || code == EDQUOT }
  }

  private let descriptor: Int32
  private(set) var size: Int64

  /// Opens the file and creates it when it is missing. The protection level lets the
  /// app write while the phone is locked, from the first unlock after a restart.
  init(_ url: URL) throws {
    let files = FileManager.default
    if !files.fileExists(atPath: url.path) {
      _ = files.createFile(
        atPath: url.path, contents: nil,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    }
    descriptor = open(url.path, O_WRONLY | O_APPEND)
    if descriptor < 0 { throw Failure(code: errno) }
    size = Int64(lseek(descriptor, 0, SEEK_END))
  }

  /// Writes everything or nothing.
  func append(_ data: Data) throws {
    var done = 0
    let failure: Int32 = data.withUnsafeBytes { bytes in
      while done < bytes.count {
        let n = write(descriptor, bytes.baseAddress! + done, bytes.count - done)
        if n > 0 { done += n } else if errno != EINTR { return errno }
      }
      return 0
    }
    if failure != 0 {
      // Take back the part that did fit, so that the next try starts clean.
      _ = ftruncate(descriptor, off_t(size))
      throw Failure(code: failure)
    }
    size += Int64(data.count)
  }

  /// Forces the data out of the drive's own cache, so that it survives a dead battery.
  func sync() {
    if fcntl(descriptor, F_FULLFSYNC) != 0 { fsync(descriptor) }
  }

  func close() {
    sync()
    _ = Darwin.close(descriptor)
  }
}
