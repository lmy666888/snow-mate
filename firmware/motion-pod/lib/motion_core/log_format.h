#pragma once
// Motion log format v1. Little-endian, fixed 512-byte blocks, one per SD sector.
// Specification: docs/hardware-lab/MOTION_LOG_FORMAT.md
// No Arduino dependency: the host tests build this file unchanged.
#include <stddef.h>
#include <stdint.h>

namespace motion {

constexpr uint32_t kMagic = 0x31424D53;  // "SMB1"
constexpr uint8_t kFormatVersion = 1;
constexpr size_t kBlockSize = 512;
constexpr size_t kPayloadOffset = 40;
constexpr size_t kCrcOffset = 508;
constexpr size_t kRecordSize = 18;
constexpr size_t kRecordsPerBlock = (kCrcOffset - kPayloadOffset) / kRecordSize;

enum BlockType : uint8_t { kHeader = 0, kSamples = 1, kEvent = 2, kEnd = 3 };
enum EventCode : uint16_t {
  kFifoGap = 1,         // value: samples lost
  kInvalidFrame = 2,    // value: frames dropped
  kSdWriteError = 3,    // value: failed write attempts so far
  kSdRecovered = 4,     // value: failed write attempts so far
  kImuReadError = 5,    // value: failed reads so far
  kInterruptMissed = 6  // value: missed interrupts so far
};
enum StopReason : uint8_t { kButton = 0, kImuFailure = 1 };
enum DataSource : uint8_t { kSensor = 0, kTestFixture = 1 };

struct RawSample {
  int16_t accel[3];
  int16_t gyro[3];
  int8_t temperature;  // degC = 25 + raw / 2
};

struct CalibrationResult {
  bool still;
  uint16_t samples;
  float gyroMean[3], accelMean[3], gyroStd[3], accelStd[3];  // raw LSB
};

struct LogInfo {
  char deviceId[24];
  char firmwareVersion[24];
  uint8_t placement;
  uint8_t source;
  uint16_t nominalHz, accelFsrG, gyroFsrDps;
  CalibrationResult calibration;
};

struct Totals {
  uint32_t samples, missing, fifoGaps, sdErrors, imuErrors, interruptsMissed;
  uint32_t maxSdWriteUs;
  uint16_t maxQueuedBlocks;
  uint8_t reason;
};

uint32_t crc32(const uint8_t* data, size_t length);

// Writes one block at a time into caller-owned memory.
class BlockWriter {
 public:
  void begin(uint32_t sessionId) {
    session_ = sessionId;
    index_ = 0;
  }
  void header(uint8_t* block, const LogInfo& info);
  void startSamples(uint8_t* block, uint32_t firstSequence);
  // Returns true when the block is full.
  bool addSample(uint8_t* block, uint64_t timestampUs, const RawSample& sample);
  // Pairs the newest sample known to the MCU with the MCU's crystal clock.
  void finishSamples(uint8_t* block, uint32_t anchorSequence,
                     uint64_t anchorMcuUs);
  void event(uint8_t* block, EventCode code, uint32_t sequence, uint64_t mcuUs,
             uint32_t value);
  void end(uint8_t* block, uint64_t mcuUs, const Totals& totals);

 private:
  void start(uint8_t* block, BlockType type);
  void seal(uint8_t* block);
  uint32_t session_ = 0;
  uint32_t index_ = 0;
};

}  // namespace motion
