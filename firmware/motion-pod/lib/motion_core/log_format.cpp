#include "log_format.h"

#include <string.h>

namespace motion {
namespace {
void put16(uint8_t* p, uint16_t v) {
  p[0] = v & 0xFF;
  p[1] = v >> 8;
}
void put32(uint8_t* p, uint32_t v) {
  put16(p, v & 0xFFFF);
  put16(p + 2, v >> 16);
}
void put64(uint8_t* p, uint64_t v) {
  put32(p, static_cast<uint32_t>(v));
  put32(p + 4, static_cast<uint32_t>(v >> 32));
}
void putFloat(uint8_t* p, float v) {
  uint32_t bits;
  memcpy(&bits, &v, sizeof bits);
  put32(p, bits);
}
uint16_t get16(const uint8_t* p) { return p[0] | (p[1] << 8); }
}  // namespace

uint32_t crc32(const uint8_t* data, size_t length) {
  uint32_t crc = 0xFFFFFFFF;
  for (size_t i = 0; i < length; i++) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit++)
      crc = (crc >> 1) ^ (0xEDB88320 & (0u - (crc & 1)));
  }
  return ~crc;
}

void BlockWriter::start(uint8_t* b, BlockType type) {
  memset(b, 0, kBlockSize);
  put32(b, kMagic);
  b[4] = kFormatVersion;
  b[5] = type;
  put32(b + 8, session_);
}
void BlockWriter::seal(uint8_t* b) {
  put32(b + 12, index_++);
  put32(b + kCrcOffset, crc32(b, kCrcOffset));
}

void BlockWriter::header(uint8_t* b, const LogInfo& info) {
  start(b, kHeader);
  uint8_t* p = b + kPayloadOffset;
  p[0] = info.placement;
  p[1] = info.source;
  put16(p + 2, info.nominalHz);
  put16(p + 4, info.accelFsrG);
  put16(p + 6, info.gyroFsrDps);
  p[8] = info.calibration.still ? 1 : 0;
  put16(p + 10, info.calibration.samples);
  const float* groups[] = {info.calibration.gyroMean,
                           info.calibration.accelMean, info.calibration.gyroStd,
                           info.calibration.accelStd};
  for (int g = 0; g < 4; g++)
    for (int axis = 0; axis < 3; axis++)
      putFloat(p + 12 + (g * 3 + axis) * 4, groups[g][axis]);
  // One byte is always left as a terminator.
  strncpy(reinterpret_cast<char*>(p + 60), info.deviceId, 23);
  strncpy(reinterpret_cast<char*>(p + 84), info.firmwareVersion, 23);
  seal(b);
}

void BlockWriter::startSamples(uint8_t* b, uint32_t firstSequence) {
  start(b, kSamples);
  put32(b + 16, firstSequence);
}
bool BlockWriter::addSample(uint8_t* b, uint64_t timestampUs,
                            const RawSample& s) {
  const uint16_t count = get16(b + 6);
  uint8_t* p = b + kPayloadOffset + count * kRecordSize;
  put32(p, static_cast<uint32_t>(timestampUs));  // wraps every 71.6 minutes
  for (int i = 0; i < 3; i++) {
    put16(p + 4 + i * 2, static_cast<uint16_t>(s.accel[i]));
    put16(p + 10 + i * 2, static_cast<uint16_t>(s.gyro[i]));
  }
  p[16] = static_cast<uint8_t>(s.temperature);
  put16(b + 6, count + 1);
  return count + 1u >= kRecordsPerBlock;
}
void BlockWriter::finishSamples(uint8_t* b, uint32_t anchorSequence,
                                uint64_t anchorMcuUs) {
  put32(b + 20, anchorSequence);
  put64(b + 24, anchorMcuUs);
  seal(b);
}

void BlockWriter::event(uint8_t* b, EventCode code, uint32_t sequence,
                        uint64_t mcuUs, uint32_t value) {
  start(b, kEvent);
  put32(b + 16, sequence);
  put64(b + 24, mcuUs);
  put16(b + kPayloadOffset, code);
  put32(b + kPayloadOffset + 4, value);
  seal(b);
}

void BlockWriter::end(uint8_t* b, uint64_t mcuUs, const Totals& t) {
  start(b, kEnd);
  put64(b + 24, mcuUs);
  uint8_t* p = b + kPayloadOffset;
  const uint32_t values[] = {t.samples,   t.missing,          t.fifoGaps,
                             t.sdErrors,  t.imuErrors,        t.interruptsMissed,
                             t.maxSdWriteUs};
  for (int i = 0; i < 7; i++) put32(p + i * 4, values[i]);
  put16(p + 28, t.maxQueuedBlocks);
  p[30] = t.reason;
  seal(b);
}

}  // namespace motion
