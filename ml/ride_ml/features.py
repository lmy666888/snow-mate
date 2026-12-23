"""Basic features per window, in one direction for both stances.

Assumes the pod's X axis points to the nose and Z up from the top sheet, so Y
points left when facing the nose. The log cannot prove this. The toe edge is
on the right for Regular and on the left for Goofy.
"""

import numpy as np

CHANNELS = ("ax", "ay", "az", "a", "gx", "gy", "gz", "g")
STATISTICS = ("mean", "std", "range", "energy", "dominant_hz")
NAMES = tuple(f"{c}_{s}" for c in CHANNELS for s in STATISTICS)
# Goofy is mirrored left to right. Rotation is an axial vector: the component
# along the mirror's normal (Y) keeps its sign and the others change.
MIRROR_ACCELERATION = np.array([1.0, -1.0, 1.0])
MIRROR_ROTATION = np.array([-1.0, 1.0, -1.0])


def toe_side_right(acceleration, rotation, stance):
    """Motion as a Regular rider would produce it: toe edge on the right."""
    if stance == "Goofy":
        return acceleration * MIRROR_ACCELERATION, rotation * MIRROR_ROTATION
    if stance == "Regular":
        return acceleration, rotation
    raise ValueError(f"Unknown stance {stance}")


def dominant_hz(values, period_us):
    """Strongest non-zero frequency; 0 for a constant signal."""
    power = np.abs(np.fft.rfft(values - values.mean())) ** 2
    if len(power) < 2 or power[1:].max() <= 1e-12 * len(values):
        return 0.0
    return float((np.argmax(power[1:]) + 1) * 1e6 / (len(values) * period_us))


def describe(acceleration, rotation, period_us):
    channels = np.column_stack(
        [
            acceleration,
            np.linalg.norm(acceleration, axis=1),
            rotation,
            np.linalg.norm(rotation, axis=1),
        ]
    )
    return np.array(
        [
            value
            for c in channels.T
            for value in (
                c.mean(),
                c.std(),
                np.ptp(c),
                np.mean(c**2),
                dominant_hz(c, period_us),
            )
        ]
    )


def extract(ride, windows):
    acceleration, rotation = toe_side_right(
        ride.log.acceleration(), ride.log.angular_velocity(), ride.stance
    )
    period_us = 1e6 / ride.log.header.nominal_hz
    return np.array(
        [
            describe(acceleration[w.first : w.last], rotation[w.first : w.last], period_us)
            for w in windows
        ]
    ).reshape(len(windows), len(NAMES))
