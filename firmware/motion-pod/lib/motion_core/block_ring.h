#pragma once
// Single-producer, single-consumer queue of whole SD blocks. The sampler never
// waits for the card: when the queue is full it leaves data in the IMU FIFO.
#include <atomic>

#include "log_format.h"

namespace motion {

template <uint32_t N>
class BlockRing {
 public:
  void clear() {
    head_ = 0;
    tail_ = 0;
  }
  uint32_t size() const { return head_.load() - tail_.load(); }
  uint32_t space() const { return N - size(); }
  // Producer: fill the returned block, then commit it.
  uint8_t* writable() { return space() ? blocks_[head_.load() % N] : nullptr; }
  void commit() { head_.fetch_add(1); }
  // Consumer: use the returned block, then release it.
  const uint8_t* readable() const {
    return size() ? blocks_[tail_.load() % N] : nullptr;
  }
  void release() { tail_.fetch_add(1); }

 private:
  alignas(4) uint8_t blocks_[N][kBlockSize];
  std::atomic<uint32_t> head_{0}, tail_{0};
};

}  // namespace motion
