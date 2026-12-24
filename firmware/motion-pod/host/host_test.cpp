// Runs the firmware's hardware-independent code on a PC and writes the fixtures
// used by tools/motion-log. Usage: host_test <output directory>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <deque>
#include <set>
#include <string>
#include <vector>

#include "block_ring.h"
#include "calibration.h"
#include "fifo_timeline.h"
#include "log_format.h"
#include "sample_clock.h"

using namespace motion;

static int failures = 0;
#define CHECK(condition)                                         \
  do {                                                           \
    if (!(condition)) {                                          \
      printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #condition); \
      failures++;                                                \
    }                                                            \
  } while (0)

static void testFormat() {
  CHECK(crc32(reinterpret_cast<const uint8_t*>("123456789"), 9) == 0xCBF43926);
  CHECK(kRecordsPerBlock == 26);
  uint8_t block[kBlockSize];
  BlockWriter writer;
  writer.begin(7);
  writer.startSamples(block, 100);
  RawSample s = {{1, -2, 3}, {-4, 5, -6}, -7};
  for (size_t i = 0; i + 1 < kRecordsPerBlock; i++)
    CHECK(!writer.addSample(block, i, s));
  CHECK(writer.addSample(block, 25, s));
}

static void testClock() {
  // Many wraps of the 16-bit counter, with the IMU 0.7% slow.
  SampleClock clock(200);
  uint64_t t = 0;
  for (uint32_t i = 0; i < 100000; i++, t += 5035) {
    const SampleTime r = clock.next(static_cast<uint16_t>(t + 60000));
    if (r.sequence != i || r.timeUs != t || r.lost) {
      CHECK(!"contiguous samples stay contiguous");
      break;
    }
  }
  // Losses after a full FIFO. 13 lost samples look like normal jitter in the
  // 16-bit counter alone; 4000 is a 20 s stall. IMU and MCU disagree by 1%.
  const uint32_t losses[] = {0, 1, 12, 13, 14, 26, 500, 4000};
  for (uint32_t lost : losses) {
    SampleClock c(200);
    uint32_t n = 0;
    auto counter = [](uint32_t k) { return static_cast<uint16_t>(k * 5000ull); };
    auto mcu = [](uint32_t k) { return k * 5050ull + 777; };
    for (; n < 3000; n++) {
      c.next(counter(n));
      if (n % 10 == 9) c.align(mcu(n) + 900);
    }
    n += lost;
    const SampleTime r = c.nextAfterGap(counter(n), mcu(n) - 3000);
    CHECK(r.sequence == n);
    CHECK(r.lost == lost);
    CHECK(r.timeUs == n * 5000ull);
  }
}

// A stop-on-full FIFO in front of the firmware's own drain loop. Sample k is
// taken at IMU time k * imuUs, by an MCU that sees mcuUs between samples.
struct Rig {
  FifoTimeline timeline{200};
  uint32_t imuUs, mcuUs;
  size_t capacity = kFifoCapacity;
  uint32_t next = 0, first = 0;  // next sample; sample with sequence 0
  uint32_t resetAt = 0;          // restart after this sample, as calibration does
  uint32_t reported = 0, wrong = 0;
  int64_t errorUs = 0;  // of the newest good sample
  std::deque<uint32_t> fifo;
  std::set<uint32_t> bad;

  explicit Rig(uint32_t imu = 5000, uint32_t mcu = 5000)
      : imuUs(imu), mcuUs(mcu) {}
  void produce(uint32_t n) {
    for (; n; n--, next++)
      if (fifo.size() < capacity) fifo.push_back(next);
  }
  uint16_t drain() {
    uint32_t k = 0;
    return timeline.drain(
        static_cast<uint16_t>(fifo.size()), 1000000 + uint64_t(next) * mcuUs,
        [&](uint16_t& counter) {
          k = fifo.front();
          fifo.pop_front();
          counter = static_cast<uint16_t>(uint64_t(k) * imuUs + 12345);
          return bad.count(k) == 0;
        },
        [&](const SampleTime& t) {
          reported += t.lost;
          errorUs = int64_t(t.timeUs) - int64_t(uint64_t(k - first) * imuUs);
          if (t.sequence != k - first || errorUs) wrong++;
          if (resetAt && k == resetAt) {
            timeline.reset();
            first = k + 1;
          }
        });
  }
  void run(uint32_t samples) {
    for (uint32_t i = 0; i < samples; i += 10) {
      produce(10);
      drain();
    }
  }
  void spoil(uint32_t from, uint32_t n) {
    for (uint32_t i = 0; i < n; i++) bad.insert(from + i);
  }
  void expect(const char* what, uint32_t lost) {
    if (reported == lost && !wrong) return;
    printf("FAIL %s: lost %u, reported %u, time error %+lld us\n", what, lost,
           reported, static_cast<long long>(errorUs));
    failures++;
  }
};

static void testBadFrames() {
  char name[96];
  // IMU counter period and MCU period: equal, and 1% apart either way.
  const uint32_t clocks[][2] = {{5000, 5000}, {5000, 5050}, {5035, 4985}};
  for (auto& c : clocks) {
    for (uint32_t at : {0, 2, 9}) {
      Rig rig(c[0], c[1]);
      rig.run(2000);
      rig.spoil(rig.next + at, 1);
      rig.run(100);
      snprintf(name, sizeof name, "batch of 10, bad frame %u (%u/%u us)", at,
               c[0], c[1]);
      rig.expect(name, 1);
    }
    for (uint32_t n : {1, 12, 13, 14, 40, 200}) {
      Rig backlog(c[0], c[1]);
      backlog.run(2000);
      backlog.spoil(backlog.next + 20, n);
      backlog.produce(300);
      while (backlog.fifo.size()) backlog.drain();
      backlog.run(100);
      snprintf(name, sizeof name, "backlog of 300, %u bad from 20 (%u/%u us)",
               n, c[0], c[1]);
      backlog.expect(name, n);

      Rig batches(c[0], c[1]);
      batches.run(2000);
      batches.spoil(batches.next + 5, n);
      batches.run(400);
      snprintf(name, sizeof name, "batches of 10, %u bad in a row (%u/%u us)",
               n, c[0], c[1]);
      batches.expect(name, n);
    }
  }
}

static void testFullFifoWithBadFrames() {
  // Bad frames before, at and after the real gap. The gap follows the 512
  // frames that were waiting; offsets from 512 + lost are after it.
  struct Case {
    const char* what;
    uint32_t at, n;
  };
  const uint32_t lost = 300;
  const Case cases[] = {{"first old frame", 0, 1},
                        {"middle", 100, 1},
                        {"40 in the middle", 100, 40},
                        {"last old frame", 511, 1},
                        {"last 14 old frames", 498, 14},
                        {"first frame after the gap", 512 + lost, 1},
                        {"first 13 after the gap", 512 + lost, 13}};
  for (uint32_t mcuUs : {5000u, 5050u, 4950u})
    for (const Case& c : cases) {
      Rig rig(5000, mcuUs);
      rig.run(2000);
      rig.spoil(rig.next + c.at, c.n);
      rig.produce(512 + lost);
      while (rig.fifo.size()) rig.drain();
      rig.run(200);
      char name[96];
      snprintf(name, sizeof name, "full FIFO, bad: %s (MCU %u us)", c.what,
               mcuUs);
      rig.expect(name, lost + c.n);
    }
}

// The driver's FIFO depth setting probably gives 496 frames, not 512. Both
// have to work, and a nearly full FIFO must not report a loss.
static void testFifoSizes() {
  char name[96];
  for (uint32_t mcuUs : {5000u, 5050u, 4950u}) {
    for (uint32_t capacity : {496u, 512u})
      for (uint32_t lost : {1u, 13u, 300u, 4000u}) {
        Rig rig(5000, mcuUs);
        rig.capacity = capacity;
        rig.run(2000);
        rig.produce(capacity + lost);
        rig.drain();
        rig.run(200);
        snprintf(name, sizeof name, "FIFO of %u, %u lost (MCU %u us)", capacity,
                 lost, mcuUs);
        rig.expect(name, lost);
      }
    for (uint32_t waiting : {479u, 480u, 495u, 496u})
      for (uint32_t bad : {0u, 14u}) {
        Rig rig(5000, mcuUs);
        rig.run(2000);
        rig.spoil(rig.next + waiting - bad, bad);
        rig.produce(waiting);
        rig.drain();
        rig.run(200);
        snprintf(name, sizeof name, "%u waiting, last %u bad (MCU %u us)",
                 waiting, bad, mcuUs);
        rig.expect(name, bad);
      }
  }
}

static void testResetAtEndOfDrain() {
  for (uint32_t seconds : {10, 60}) {
    Rig rig;
    rig.resetAt = 399;  // last frame of a batch, like a rejected 2 s window
    rig.run(400);
    rig.run(seconds * 200);
    rig.produce(512 + 300);
    rig.drain();
    rig.run(200);
    char name[96];
    snprintf(name, sizeof name, "reset, %u s, then full FIFO", seconds);
    rig.expect(name, 300);
  }
  SampleClock clock(200);
  for (uint32_t i = 0; i < 400; i++)
    clock.next(static_cast<uint16_t>(i * 5000));
  clock.reset(77);
  CHECK(clock.last().sequence == 0);
  CHECK(clock.last().timeUs == 77);
  CHECK(clock.last().lost == 0);
}

static void testCalibration() {
  std::vector<RawSample> w(400);
  for (size_t i = 0; i < w.size(); i++)
    w[i] = {{0, 0, static_cast<int16_t>(2048 + i % 3)}, {5, -3, 1}, 0};
  CalibrationResult r = calibrate(w.data(), 400);
  CHECK(r.still);
  CHECK(r.gyroMean[0] == 5 && r.gyroStd[0] == 0);
  for (size_t i = 200; i < w.size(); i++) w[i].gyro[2] = 400;
  CHECK(!calibrate(w.data(), 400).still);
  for (auto& s : w) s.gyro[2] = 400;  // smooth rotation is not stillness
  CHECK(!calibrate(w.data(), 400).still);
  CHECK(!calibrate(w.data(), 0).still);
}

static void testRing() {
  static BlockRing<4> ring;
  for (int round = 0; round < 3; round++) {
    for (int i = 0; i < 4; i++) {
      ring.writable()[0] = static_cast<uint8_t>(round * 4 + i);
      ring.commit();
    }
    CHECK(ring.writable() == nullptr);
    for (int i = 0; i < 4; i++) {
      CHECK(ring.readable()[0] == round * 4 + i);
      ring.release();
    }
    CHECK(ring.readable() == nullptr);
  }
}

// ---------------------------------------------------------------- fixtures

struct Fixture {
  uint32_t samples;
  uint64_t startUs;
  uint32_t lostAt, lost;
};

// Deterministic made-up motion: 2 s still, 90 degrees about +Z, still again.
static RawSample motionAt(uint32_t i) {
  RawSample s = {};
  s.accel[0] = static_cast<int16_t>(10 + (i * 7) % 5);
  s.accel[1] = static_cast<int16_t>(-6 + (i * 3) % 5);
  s.accel[2] = static_cast<int16_t>(2048 + (i * 11) % 7 - 3);
  s.gyro[0] = static_cast<int16_t>(4 + (i * 5) % 3);
  s.gyro[1] = static_cast<int16_t>(-3 + (i * 7) % 3);
  s.gyro[2] = static_cast<int16_t>(2 + (i * 11) % 3 - 1);
  if (i >= 400 && i < 800) s.gyro[2] += 738;  // 738 / 16.384 = 45.04 dps, 2 s
  s.temperature = -4;                         // 23 degC
  return s;
}

static std::vector<uint8_t> makeLog(const Fixture& f) {
  std::vector<uint8_t> out;
  uint8_t block[kBlockSize];
  auto push = [&] { out.insert(out.end(), block, block + kBlockSize); };
  auto mcu = [](uint32_t i) { return 1000000ull + i * 4980ull; };
  BlockWriter writer;
  writer.begin(0x5E551001);
  std::vector<RawSample> window;
  for (uint32_t i = 0; i < 400; i++) window.push_back(motionAt(i));
  LogInfo info = {};
  strcpy(info.deviceId, "POD-TESTFIXTURE");
  strcpy(info.firmwareVersion, "0.1.0");
  info.source = kTestFixture;
  info.nominalHz = 200;
  info.accelFsrG = 16;
  info.gyroFsrDps = 2000;
  info.calibration = calibrate(window.data(), 400);
  writer.header(block, info);
  push();

  Totals totals = {};
  SampleClock clock(200);
  clock.reset(f.startUs);
  bool open = false;
  uint32_t last = 0;
  for (uint32_t i = 0; i < f.samples; i++) {
    if (f.lost && i >= f.lostAt && i < f.lostAt + f.lost) continue;
    const uint16_t counter = static_cast<uint16_t>(i * 5000ull);
    const SampleTime t = f.lost && i == f.lostAt + f.lost
                             ? clock.nextAfterGap(counter, mcu(i))
                             : clock.next(counter);
    CHECK(t.sequence == i);
    if (t.lost) {
      if (open) {
        writer.finishSamples(block, last, mcu(last));
        push();
        open = false;
      }
      totals.missing += t.lost;
      totals.fifoGaps++;
      writer.event(block, kFifoGap, t.sequence, mcu(i), t.lost);
      push();
    }
    if (!open) writer.startSamples(block, i);
    open = true;
    totals.samples++;
    last = i;
    if (writer.addSample(block, t.timeUs, motionAt(i))) {
      writer.finishSamples(block, i, mcu(i));
      push();
      open = false;
    }
    if (i % 10 == 9) clock.align(mcu(i));
  }
  if (open) {
    writer.finishSamples(block, last, mcu(last));
    push();
  }
  writer.end(block, mcu(last), totals);
  push();
  return out;
}

static void save(const std::string& dir, const char* name,
                 const std::vector<uint8_t>& bytes) {
  FILE* f = fopen((dir + "/" + name).c_str(), "wb");
  CHECK(f != nullptr);
  if (!f) return;
  CHECK(fwrite(bytes.data(), 1, bytes.size(), f) == bytes.size());
  fclose(f);
}

int main(int argc, char** argv) {
  testFormat();
  testClock();
  testBadFrames();
  testFullFifoWithBadFrames();
  testFifoSizes();
  testResetAtEndOfDrain();
  testCalibration();
  testRing();
  if (argc > 1) {
    const std::string dir = argv[1];
    save(dir, "normal.smb", makeLog({2400, 0, 0, 0}));
    save(dir, "dropped.smb", makeLog({1000, 0, 600, 13}));
    // The stored 32-bit time wraps 1.5 s into the recording.
    save(dir, "wrap.smb", makeLog({1000, 0x100000000ull - 1500000, 0, 0}));
    std::vector<uint8_t> log = makeLog({1000, 0, 0, 0});
    std::vector<uint8_t> cut(log.begin(), log.begin() + 30 * kBlockSize + 100);
    save(dir, "truncated.smb", cut);
    log[10 * kBlockSize + 200] ^= 0x10;
    save(dir, "crc-error.smb", log);
  }
  if (failures) return EXIT_FAILURE;
  printf("host tests passed\n");
  return EXIT_SUCCESS;
}
