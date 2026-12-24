#pragma once
// Reads one FIFO batch and gives every good frame its sequence and time.
// Shared by the firmware and the host tests.
#include <stdint.h>

#include "sample_clock.h"

namespace motion {

// 8 KB / 16-byte frames. TDK's driver sets a depth that is probably 496 frames,
// so "full" starts below that. Counting a FIFO as full too early is harmless.
constexpr uint16_t kFifoCapacity = 512, kFifoNearlyFull = 480;

class FifoTimeline {
 public:
  explicit FifoTimeline(uint32_t nominalHz)
      : clock_(nominalHz), periodUs_(1000000 / nominalHz) {}
  // Restarts at sequence 0. May be called from handle().
  void reset(uint64_t startUs = 0) {
    gapPending_ = false;
    skipped_ = 0;
    clock_.reset(startUs);
  }
  // count: frames in the FIFO at MCU time nowUs, all of which are read.
  // read(counter) returns false for a bad frame; handle(time) gets good ones.
  // Returns the number of good frames.
  //
  // Bad frames never end the batch early. After a full FIFO, samples were lost
  // behind the frames that were waiting, so that gap may only be applied once
  // all of them have been read.
  template <class Read, class Handle>
  uint16_t drain(uint16_t count, uint64_t nowUs, Read read, Handle handle) {
    uint16_t good = 0;
    for (uint16_t i = 0; i < count; i++) {
      uint16_t counter = 0;
      if (!read(counter)) {
        skipped_++;
        continue;
      }
      // With a gap pending, skipped frames came after it.
      const SampleTime t =
          gapPending_
              ? clock_.nextAfterGap(
                    counter, gapMcuUs_ + uint64_t(skipped_) * periodUs_)
              : skipped_ ? clock_.nextAfterSkipped(counter, skipped_)
                         : clock_.next(counter);
      gapPending_ = false;
      skipped_ = 0;
      good++;
      handle(t);
    }
    if (count >= kFifoNearlyFull) {
      // The MCU time also covers frames skipped before the gap.
      gapPending_ = true;
      gapMcuUs_ = nowUs;
      skipped_ = 0;
    } else if (good && !skipped_ && clock_.started()) {
      // Only if the newest frame was good does its time belong to nowUs.
      clock_.align(nowUs);
      anchorSequence_ = clock_.last().sequence;
      anchorMcuUs_ = nowUs;
    }
    return good;
  }
  const SampleTime& last() const { return clock_.last(); }
  uint32_t anchorSequence() const { return anchorSequence_; }
  uint64_t anchorMcuUs() const { return anchorMcuUs_; }

 private:
  SampleClock clock_;
  uint32_t periodUs_;
  uint32_t skipped_ = 0;  // bad frames since the last good one
  bool gapPending_ = false;
  uint64_t gapMcuUs_ = 0;
  uint32_t anchorSequence_ = 0;
  uint64_t anchorMcuUs_ = 0;
};

}  // namespace motion
