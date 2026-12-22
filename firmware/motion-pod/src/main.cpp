// Snowmate motion pod: bench prototype, USB power only.
// IMU FIFO -> RAM queue -> microSD. See docs/hardware-lab/BENCH_GUIDE.md.
#include <Adafruit_TinyUSB.h>
#include <Arduino.h>
#include <ICM45686.h>
#include <SPI.h>
#include <SdFat.h>

#include <atomic>

#include "block_ring.h"
#include "calibration.h"
#include "log_format.h"
#include "sample_clock.h"

using namespace motion;

namespace {

constexpr char kFirmwareVersion[] = "0.1.0";
constexpr uint8_t kPinImuCs = D1, kPinImuInt = D2, kPinSdCs = D3,
                  kPinButton = D6;  // D6 is also Serial1 TX: never start Serial1
constexpr uint16_t kHz = 200, kAccelFsrG = 16, kGyroFsrDps = 2000;
constexpr uint32_t kPeriodUs = 1000000 / kHz;
constexpr uint32_t kSpiHz = 8000000;  // maximum of this core's SPI peripheral
constexpr uint8_t kWatermark = 10;    // 50 ms
constexpr uint16_t kCalibrationSamples = 2 * kHz;
// 8 KB / 16-byte frames = 512. Treat slightly less as full: that is harmless.
constexpr uint16_t kFifoCapacity = 512, kFifoNearlyFull = 500;
// Header of a 16-byte frame, bits 7-3: accel, gyro and timestamp present
// (DS-000577 section 6.2). A loose wire reads as 0x00 or 0xFF instead.
constexpr uint8_t kFrameHeaderMask = 0xF8, kFrameHeader = 0x68;
constexpr uint32_t kQueueBlocks = 160;  // about 20 s
constexpr uint32_t kSyncIntervalMs = 500;
constexpr uint32_t kImuSilenceMs = 2000;

enum class State : uint8_t {
  kIdle,
  kCalibrating,
  kRecording,
  kClosing,
  kImuFault,
  kSdFault
};

std::atomic<State> state{State::kIdle};
std::atomic<bool> stopRequested{false}, imuSilent{false};
std::atomic<uint32_t> sdErrors{0}, sdRecoveries{0}, maxSdWriteUs{0};
std::atomic<uint32_t> received{0}, missing{0};

SemaphoreHandle_t busMutex;   // the IMU and the card share one SPI bus
SemaphoreHandle_t imuSignal;  // given by the INT1 interrupt
BlockRing<kQueueBlocks> ring;

class BusLock {
 public:
  BusLock() { xSemaphoreTake(busMutex, portMAX_DELAY); }
  ~BusLock() { xSemaphoreGive(busMutex); }
};

// Tick count of the 32.768 kHz crystal: 1 ms resolution, wraps after 48 days.
uint64_t mcuUs() {
  return static_cast<uint64_t>(xTaskGetTickCount()) * 1000000 /
         configTICK_RATE_HZ;
}

// Hardware random number: tells recordings apart, not a security feature.
uint32_t randomId() {
  uint32_t value = 0;
  NRF_RNG->TASKS_START = 1;
  for (int i = 0; i < 4; i++) {
    NRF_RNG->EVENTS_VALRDY = 0;
    while (!NRF_RNG->EVENTS_VALRDY) {
    }
    value = (value << 8) | (NRF_RNG->VALUE & 0xFF);
  }
  NRF_RNG->TASKS_STOP = 1;
  return value;
}

void onImuInterrupt() {
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(imuSignal, &woken);
  portYIELD_FROM_ISR(woken);
}

// Register access stays inside TDK's driver; this only reaches its C API.
class Imu : public ICM456xx {
 public:
  using ICM456xx::ICM456xx;
  bool start() {
    int rc = begin();
    if (rc) return false;
    rc |= inv_imu_adv_set_timestamp_resolution(&icm_driver,
                                               TMST_WOM_CONFIG_TMST_RESOL_1_US);
    // 16-byte frames, 8 KB, stop-on-full: old data is never overwritten.
    rc |= enableFifoInterrupt(kPinImuInt, onImuInterrupt, kWatermark);
    // The driver attaches with mode HIGH, which this core ignores.
    if (!attachInterrupt(kPinImuInt, onImuInterrupt, RISING)) return false;
    rc |= startAccel(kHz, kAccelFsrG);
    rc |= startGyro(kHz, kGyroFsrDps);
    return rc == 0;
  }
  bool frameCount(uint16_t& count) {
    return inv_imu_get_frame_count(&icm_driver, &count) == 0;
  }
};
Imu imu(SPI, kPinImuCs, kSpiHz);

// ---------------------------------------------------------------- sampler

BlockWriter writer;
SampleClock sampleClock(kHz);
RawSample window[kCalibrationSamples];
uint64_t windowTimes[kCalibrationSamples];
uint16_t windowCount;
uint8_t* open;  // sample block being filled, owned by the sampler
Totals totals;
uint32_t reportedSdErrors, reportedSdRecoveries, reportedImuErrors,
    reportedInterrupts;
uint32_t anchorSequence;
uint64_t anchorMcu;
bool gapPending;
uint64_t gapMcuUs;

void beginWindow() {
  windowCount = 0;
  gapPending = false;
  sampleClock.reset();
}

void commitSamples() {
  if (!open) return;
  writer.finishSamples(open, anchorSequence, anchorMcu);
  ring.commit();
  open = nullptr;
}

void logEvent(EventCode code, uint32_t value) {
  commitSamples();
  uint8_t* block = ring.writable();
  if (!block) return;  // totals still carry the count
  writer.event(block, code, sampleClock.last().sequence, mcuUs(), value);
  ring.commit();
}

void logSample(uint32_t sequence, uint64_t timeUs, const RawSample& sample) {
  if (!open) {
    open = ring.writable();
    if (!open) return;  // unreachable: drain() reserves space first
    writer.startSamples(open, sequence);
  }
  totals.samples++;
  if (writer.addSample(open, timeUs, sample)) commitSamples();
}

void beginRecording(const CalibrationResult& calibration) {
  LogInfo info = {};
  snprintf(info.deviceId, sizeof info.deviceId, "POD-%08lX%08lX",
           static_cast<unsigned long>(NRF_FICR->DEVICEID[1]),
           static_cast<unsigned long>(NRF_FICR->DEVICEID[0]));
  strncpy(info.firmwareVersion, kFirmwareVersion,
          sizeof info.firmwareVersion - 1);
  info.placement = POD_PLACEMENT;
  info.source = kSensor;
  info.nominalHz = kHz;
  info.accelFsrG = kAccelFsrG;
  info.gyroFsrDps = kGyroFsrDps;
  info.calibration = calibration;
  writer.header(ring.writable(), info);
  ring.commit();
  // The still window is part of the log, so the PC can recompute the bias.
  for (uint16_t i = 0; i < windowCount; i++)
    logSample(i, windowTimes[i], window[i]);
  state = State::kRecording;
}

void handleFrame(const inv_imu_fifo_data_t& frame) {
  SampleTime t = gapPending
                     ? sampleClock.nextAfterGap(frame.byte_16.timestamp, gapMcuUs)
                     : sampleClock.next(frame.byte_16.timestamp);
  gapPending = false;
  RawSample s;
  bool valid = true;
  for (int i = 0; i < 3; i++) {
    s.accel[i] = frame.byte_16.accel_data[i];
    s.gyro[i] = frame.byte_16.gyro_data[i];
    valid &= s.accel[i] != INVALID_VALUE_FIFO && s.gyro[i] != INVALID_VALUE_FIFO;
  }
  s.temperature = static_cast<int8_t>(frame.byte_16.temp_data);

  if (state == State::kCalibrating) {
    // Restart on any gap or on the invalid frames right after power-up.
    if (!valid || t.lost) {
      beginWindow();
      return;
    }
    window[windowCount] = s;
    windowTimes[windowCount++] = t.timeUs;
    if (windowCount == kCalibrationSamples) {
      const CalibrationResult result = calibrate(window, windowCount);
      if (result.still)
        beginRecording(result);
      else
        beginWindow();
    }
    return;
  }
  if (state != State::kRecording) return;
  if (t.lost) {
    totals.missing += t.lost;
    totals.fifoGaps++;
    logEvent(kFifoGap, t.lost);
  }
  if (valid) {
    logSample(t.sequence, t.timeUs, s);
  } else {
    totals.missing++;
    logEvent(kInvalidFrame, 1);
  }
  received = totals.samples;
  missing = totals.missing;
}

// Returns the number of frames read.
uint16_t drain() {
  BusLock lock;
  uint16_t count = 0;
  if (!imu.frameCount(count) || count > kFifoCapacity) {
    totals.imuErrors++;
    return 0;
  }
  const uint64_t now = mcuUs();
  // Read everything or nothing, so that a gap can only follow a full FIFO.
  // Without room the samples wait in the IMU; if that fills up, the loss is
  // measured afterwards.
  if (state == State::kRecording &&
      ring.space() < count / kRecordsPerBlock + 8)
    return count;
  for (uint16_t i = 0; i < count; i++) {
    inv_imu_fifo_data_t frame;
    if (imu.getDataFromFifo(frame) ||
        (frame.header.Byte & kFrameHeaderMask) != kFrameHeader) {
      totals.imuErrors++;
      gapPending = true;
      gapMcuUs = mcuUs();
      return i;
    }
    handleFrame(frame);
  }
  if (count >= kFifoNearlyFull) {
    gapPending = true;
    gapMcuUs = now;
  } else if (count) {
    sampleClock.align(now);
    anchorSequence = sampleClock.last().sequence;
    anchorMcu = now;
  }
  return count;
}

void reportCounters() {
  const uint32_t errors = sdErrors, recoveries = sdRecoveries;
  if (errors != reportedSdErrors) logEvent(kSdWriteError, errors);
  if (recoveries != reportedSdRecoveries) logEvent(kSdRecovered, errors);
  if (totals.imuErrors != reportedImuErrors)
    logEvent(kImuReadError, totals.imuErrors);
  if (totals.interruptsMissed != reportedInterrupts)
    logEvent(kInterruptMissed, totals.interruptsMissed);
  reportedSdErrors = errors;
  reportedSdRecoveries = recoveries;
  reportedImuErrors = totals.imuErrors;
  reportedInterrupts = totals.interruptsMissed;
}

void finishRecording(StopReason reason) {
  commitSamples();
  totals.sdErrors = sdErrors;
  totals.maxSdWriteUs = maxSdWriteUs;
  totals.reason = reason;
  if (uint8_t* block = ring.writable()) {
    writer.end(block, mcuUs(), totals);
    ring.commit();
  }
}

void samplerTask(void*) {
  uint32_t lastData = millis(), lastReport = 0;
  State previous = State::kIdle;
  for (;;) {
    const bool signalled =
        xSemaphoreTake(imuSignal, pdMS_TO_TICKS(100)) == pdTRUE;
    if (state == State::kCalibrating && previous != State::kCalibrating) {
      totals = {};
      reportedSdErrors = reportedSdRecoveries = 0;
      reportedImuErrors = reportedInterrupts = 0;
      open = nullptr;
      writer.begin(randomId());
      imuSilent = false;
      drain();  // discard samples from before the button press
      beginWindow();
      lastData = millis();
    }
    if (state == State::kImuFault) {
      previous = state;
      continue;
    }
    const uint16_t count = drain();
    if (count) lastData = millis();
    if (!signalled && count >= kWatermark && ring.space() > 8)
      totals.interruptsMissed++;

    if (state == State::kRecording && millis() - lastReport >= 1000) {
      // Leave room for samples; totals keep the counts either way.
      if (ring.space() > 16) reportCounters();
      totals.maxQueuedBlocks =
          max<uint32_t>(totals.maxQueuedBlocks, ring.size());
      lastReport = millis();
    }
    const bool silent = millis() - lastData > kImuSilenceMs;
    if ((state == State::kRecording || state == State::kCalibrating) &&
        (stopRequested || silent)) {
      if (state == State::kRecording)
        finishRecording(silent ? kImuFailure : kButton);
      imuSilent = silent;
      state = State::kClosing;
    }
    previous = state;
  }
}

// ----------------------------------------------------------------- writer

SdFs sd;
FsFile file;
uint32_t blocksWritten;

bool openLog() {
  BusLock lock;
  if (!sd.begin(SdSpiConfig(kPinSdCs, SHARED_SPI, kSpiHz, &SPI))) return false;
  char name[16];
  for (uint32_t i = 1; i < 100000; i++) {
    snprintf(name, sizeof name, "LOG%05lu.SMB", static_cast<unsigned long>(i));
    if (sd.exists(name)) continue;
    blocksWritten = 0;
    return file.open(name, O_RDWR | O_CREAT | O_EXCL);
  }
  return false;
}

// Rewrites the same position after a failure, so a retry cannot shift blocks.
bool writeBlock(const uint8_t* block) {
  constexpr int kAttempts = 5;
  for (int attempt = 0; attempt < kAttempts; attempt++) {
    {
      BusLock lock;
      const uint32_t started = micros();
      file.clearWriteError();
      const bool ok =
          file.seekSet(static_cast<uint64_t>(blocksWritten) * kBlockSize) &&
          file.write(block, kBlockSize) == kBlockSize;
      const uint32_t took = micros() - started;
      if (took > maxSdWriteUs) maxSdWriteUs = took;
      if (ok) {
        blocksWritten++;
        if (attempt) sdRecoveries++;
        return true;
      }
    }
    sdErrors++;
    delay(50);
  }
  return false;
}

void writerTask(void*) {
  uint32_t lastSync = 0;
  for (;;) {
    const State now = state;
    if (now != State::kRecording && now != State::kClosing) {
      delay(20);
      continue;
    }
    if (const uint8_t* block = ring.readable()) {
      if (!writeBlock(block)) {
        // What was synced stays readable. Stop instead of pretending to log.
        BusLock lock;
        file.close();
        state = State::kSdFault;
        continue;
      }
      ring.release();
    } else {
      delay(5);
    }
    const bool finished = now == State::kClosing && !ring.size();
    if (finished || millis() - lastSync >= kSyncIntervalMs) {
      BusLock lock;
      if (!file.sync()) sdErrors++;
      lastSync = millis();
    }
    if (finished) {
      BusLock lock;
      const bool empty = blocksWritten == 0;
      if (empty) file.remove();
      const bool closed = empty || file.close();
      state = !closed     ? State::kSdFault
              : imuSilent ? State::kImuFault
                          : State::kIdle;
    }
  }
}

// ---------------------------------------------------------------- control

bool startImu() {
  BusLock lock;
  return imu.start();
}

// The on-board LEDs light when the pin is LOW.
void led(bool red, bool green, bool blue) {
  digitalWrite(LED_RED, red ? LOW : HIGH);
  digitalWrite(LED_GREEN, green ? LOW : HIGH);
  digitalWrite(LED_BLUE, blue ? LOW : HIGH);
}

void showState() {
  const uint32_t t = millis();
  switch (state.load()) {
    case State::kIdle:
      led(false, t % 2000 < 100, false);
      break;
    case State::kCalibrating:
      led(false, false, t % 250 < 125);
      break;
    case State::kRecording:
      led(sdErrors > 0 || missing > 0, false, t % 1000 < 500);
      break;
    case State::kClosing:
      led(false, true, true);
      break;
    case State::kImuFault:
      led(true, false, false);
      break;
    case State::kSdFault:
      led(t % 500 < 250, false, false);
      break;
  }
}

void onButton() {
  switch (state.load()) {
    case State::kCalibrating:
    case State::kRecording:
      stopRequested = true;
      return;
    case State::kClosing:
      return;
    case State::kImuFault:
      if (startImu()) state = State::kIdle;
      return;
    case State::kIdle:
    case State::kSdFault:
      ring.clear();
      stopRequested = false;
      sdErrors = sdRecoveries = maxSdWriteUs = received = missing = 0;
      state = openLog() ? State::kCalibrating : State::kSdFault;
      return;
  }
}

void pollButton() {
  static bool stable = true, last = true;
  static uint32_t changed = 0;
  const bool level = digitalRead(kPinButton);
  if (level != last) {
    last = level;
    changed = millis();
  }
  if (level != stable && millis() - changed >= 30) {
    stable = level;
    if (!stable) onButton();
  }
}

void printStatus() {
  static uint32_t last = 0;
  if (!Serial || millis() - last < 1000) return;
  last = millis();
  static const char* const names[] = {"idle",    "hold still", "recording",
                                      "closing", "IMU FAULT",  "SD FAULT"};
  Serial.printf("%s received=%lu missing=%lu sdErrors=%lu queue=%lu maxWrite=%luus\n",
                names[static_cast<int>(state.load())],
                static_cast<unsigned long>(received.load()),
                static_cast<unsigned long>(missing.load()),
                static_cast<unsigned long>(sdErrors.load()),
                static_cast<unsigned long>(ring.size()),
                static_cast<unsigned long>(maxSdWriteUs.load()));
}

}  // namespace

void setup() {
  // Deselect both devices before the first SPI clock.
  pinMode(kPinImuCs, OUTPUT);
  digitalWrite(kPinImuCs, HIGH);
  pinMode(kPinSdCs, OUTPUT);
  digitalWrite(kPinSdCs, HIGH);
  pinMode(kPinButton, INPUT_PULLUP);
  Serial.begin(115200);
  SPI.begin();
  busMutex = xSemaphoreCreateMutex();
  imuSignal = xSemaphoreCreateBinary();
  if (!startImu()) state = State::kImuFault;
  xTaskCreate(samplerTask, "sampler", 1024, nullptr, TASK_PRIO_HIGH, nullptr);
  xTaskCreate(writerTask, "writer", 1024, nullptr, TASK_PRIO_LOW, nullptr);
}

void loop() {
  pollButton();
  showState();
  printStatus();
  delay(10);
}
