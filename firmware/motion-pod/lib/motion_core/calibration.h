#pragma once
// Mean and spread of a stationary window, in raw LSB. The result is stored in
// the header; logged samples are never corrected.
#include <math.h>

#include "log_format.h"

namespace motion {

// Provisional limits for +/-16 g (2048 LSB/g) and +/-2000 dps (16.4 LSB/dps).
// They only separate "resting" from "being handled"; not tuned on hardware.
constexpr float kMaxStillGyroStd = 16.4f;     // 1 dps
constexpr float kMaxStillGyroMean = 49.2f;    // 3 dps
constexpr float kMaxStillAccelStd = 61.4f;    // 0.03 g

inline CalibrationResult calibrate(const RawSample* samples, uint16_t count) {
  CalibrationResult r = {};
  r.samples = count;
  if (!count) return r;
  r.still = true;
  for (int axis = 0; axis < 3; axis++) {
    double sumG = 0, sumA = 0, varG = 0, varA = 0;
    for (uint16_t i = 0; i < count; i++) {
      sumG += samples[i].gyro[axis];
      sumA += samples[i].accel[axis];
    }
    const double meanG = sumG / count, meanA = sumA / count;
    for (uint16_t i = 0; i < count; i++) {
      varG += (samples[i].gyro[axis] - meanG) * (samples[i].gyro[axis] - meanG);
      varA +=
          (samples[i].accel[axis] - meanA) * (samples[i].accel[axis] - meanA);
    }
    r.gyroMean[axis] = static_cast<float>(meanG);
    r.accelMean[axis] = static_cast<float>(meanA);
    r.gyroStd[axis] = static_cast<float>(sqrt(varG / count));
    r.accelStd[axis] = static_cast<float>(sqrt(varA / count));
    if (r.gyroStd[axis] > kMaxStillGyroStd ||
        fabsf(r.gyroMean[axis]) > kMaxStillGyroMean ||
        r.accelStd[axis] > kMaxStillAccelStd)
      r.still = false;
  }
  return r;
}

}  // namespace motion
