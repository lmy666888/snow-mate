#pragma once
// Turns the IMU's 16-bit microsecond counter into a sequence number and a
// 64-bit time. The counter wraps every 65.5 ms, so after a FIFO overflow the
// MCU clock decides how many whole wraps passed; the counter gives the rest.
#include <stdint.h>

namespace motion {

struct SampleTime {
  uint32_t sequence;
  uint64_t timeUs;
  uint32_t lost;  // samples missing directly before this one
};

class SampleClock {
 public:
  explicit SampleClock(uint32_t nominalHz) : period_(1e6 / nominalHz) {}
  void reset(uint64_t startUs = 0) {
    started_ = aligned_ = false;
    start_ = startUs;
    last_ = {0, startUs, 0};
  }
  // Sample directly after the previous one in an unbroken FIFO stream.
  SampleTime next(uint16_t counter) {
    return advance(counter, static_cast<uint16_t>(counter - counter_));
  }
  // Sample after `skipped` unreadable ones in an unbroken FIFO stream. Their
  // number says how long the counter was not seen; the MCU time does not,
  // because older samples may still be waiting in the FIFO.
  SampleTime nextAfterSkipped(uint16_t counter, uint32_t skipped) {
    const uint64_t delta = static_cast<uint16_t>(counter - counter_);
    return advance(counter, unwrap(delta, (skipped + 1) * measuredPeriod()));
  }
  // First sample after the FIFO may have been full. mcuUs: MCU time at which
  // the FIFO had room again. Must be accurate to half a wrap (32 ms).
  SampleTime nextAfterGap(uint16_t counter, uint64_t mcuUs) {
    uint64_t delta = static_cast<uint16_t>(counter - counter_);
    if (started_ && aligned_) {
      // Signed: after a full FIFO the last sample is newer than the alignment.
      const double expected =
          static_cast<double>(static_cast<int64_t>(alignedUs_ - last_.timeUs)) +
          static_cast<double>(static_cast<int64_t>(mcuUs - alignedMcuUs_)) *
              rate();
      delta = unwrap(delta, expected);
    }
    return advance(counter, delta);
  }
  // Call after a drain that emptied a FIFO that was not full.
  void align(uint64_t mcuUs) {
    if (!started_) return;  // reset since the last sample: nothing to pair
    if (!aligned_) {
      firstUs_ = last_.timeUs;
      firstMcuUs_ = mcuUs;
    }
    aligned_ = true;
    alignedUs_ = last_.timeUs;
    alignedMcuUs_ = mcuUs;
  }
  bool started() const { return started_; }
  const SampleTime& last() const { return last_; }

 private:
  // Adds the whole counter wraps that bring delta closest to expected.
  static uint64_t unwrap(uint64_t delta, double expected) {
    const double wraps = (expected - static_cast<double>(delta)) / 65536.0;
    return wraps > 0.5 ? delta + static_cast<uint64_t>(wraps + 0.5) * 65536u
                       : delta;
  }
  SampleTime advance(uint16_t counter, uint64_t delta) {
    if (!started_) {
      started_ = true;
      last_ = {0, start_, 0};
    } else {
      uint32_t steps = static_cast<uint32_t>(delta / measuredPeriod() + 0.5);
      if (steps < 1) steps = 1;
      last_ = {last_.sequence + steps, last_.timeUs + delta, steps - 1};
    }
    counter_ = counter;
    return last_;
  }
  // The IMU's own rate can differ from nominal; long gaps need the real one.
  double measuredPeriod() const {
    return last_.sequence < 200
               ? period_
               : static_cast<double>(last_.timeUs - start_) / last_.sequence;
  }
  // IMU microseconds per MCU microsecond, once 5 s have been observed.
  double rate() const {
    const uint64_t span = alignedMcuUs_ - firstMcuUs_;
    return span < 5000000 ? 1.0
                          : static_cast<double>(alignedUs_ - firstUs_) / span;
  }
  double period_;
  bool started_ = false, aligned_ = false;
  uint16_t counter_ = 0;
  uint64_t start_ = 0, firstUs_ = 0, firstMcuUs_ = 0;
  uint64_t alignedUs_ = 0, alignedMcuUs_ = 0;
  SampleTime last_ = {0, 0, 0};
};

}  // namespace motion
