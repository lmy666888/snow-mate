import Foundation
// Run by packages/ride-recording/tests/swift.test.ts. Writes known values with the
// code of the app; the test reads them back in TypeScript.
let folder = URL(fileURLWithPath: CommandLine.arguments[1])

func writeKnownFile() throws {
  let url = folder.appendingPathComponent("known.snowride")
  var chunks = RideChunks()
  var writer = try RideWriter(url)
  try writer.append(
    chunks.start(["origin": "synthetic", "device": "Mac", "os": "雪", "schema": "snowmate.recording"]))
  func second(_ n: Int64, wall: Int64 = 1_800_000_000_000_000, uptime: Int64 = 5_000_000_000) -> Data {
    let us = n * 1_000_000
    var data = chunks.clock(
      ClockReading(wallUs: wall + us, uptimeUs: uptime + us, continuousUs: 9_000_000_000 + us))
    if n == 0 { return data }
    let samples = (0..<100).map { i in
      Vector(uptimeUs: uptime + us - 1_000_000 + Int64(i) * 10_000, x: 0, y: 0.25, z: -1)
    }
    data.append(chunks.gps([
      Fix(
        wallUs: wall + us - 200_000, lat: 45.5, lon: -150.25, accuracy: 4, altitude: 1500,
        verticalAccuracy: 3, speed: 5, speedAccuracy: 1, course: 90, courseAccuracy: 5)
    ]))
    data.append(chunks.pressure([(uptime + us - 300_000, 85.5, 0)]))
    data.append(chunks.rotation(samples))
    data.append(chunks.acceleration(samples))
    return data
  }
  for n in 0...10 { try writer.append(second(Int64(n))) }
  writer.close()
  // The app starts again and goes on in the same file.
  writer = try RideWriter(url)
  try writer.append(chunks.start(["origin": "synthetic", "resumed": true]))
  for n in 20...30 { try writer.append(second(Int64(n))) }
  try writer.append(chunks.event("stop"))
  writer.close()
}

/// A full disk must cost neither the older data nor the shape of the file.
func fillDisk(_ volume: URL) throws {
  let url = volume.appendingPathComponent("full.snowride")
  var chunks = RideChunks()
  let writer = try RideWriter(url)
  try writer.append(chunks.start(["origin": "synthetic"]))
  var second: Int64 = 0
  let block = (0..<4000).map { Vector(uptimeUs: Int64($0) * 10_000, x: 0, y: 0, z: -1) }
  while true {
    var data = chunks.clock(
      ClockReading(wallUs: second, uptimeUs: second, continuousUs: second))
    data.append(chunks.acceleration(block))
    do { try writer.append(data) } catch let error as RideWriter.Failure {
      guard error.full else { throw error }
      break
    }
    second += 1_000_000
  }
  writer.close()
  let size = try FileManager.default.attributesOfItem(atPath: url.path)[.size] as! Int64
  guard size == writer.size else { fatalError("a partial write was left behind") }
  try FileManager.default.copyItem(at: url, to: folder.appendingPathComponent("full.snowride"))
  print("full after \(second / 1_000_000) writes")
}

/// Writes until it is killed from outside.
func writeForever() throws {
  let writer = try RideWriter(folder.appendingPathComponent("killed.snowride"))
  var chunks = RideChunks()
  try writer.append(chunks.start(["origin": "synthetic"]))
  while true {
    let now = ClockReading.now()
    var data = chunks.clock(now)
    data.append(chunks.acceleration([Vector(uptimeUs: now.uptimeUs, x: 0, y: 0, z: -1)]))
    try writer.append(data)
    usleep(500)
  }
}

switch CommandLine.arguments[2] {
case "known": try writeKnownFile()
case "full": try fillDisk(URL(fileURLWithPath: CommandLine.arguments[3]))
default: try writeForever()
}
