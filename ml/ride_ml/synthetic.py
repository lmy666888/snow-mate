"""Invented rides that exercise the pipeline. Not a model of snowboarding.

Every file is marked synthetic. Each action gets an arbitrary, easily separated
signal, so scores on this data say nothing about real riding.
"""

import argparse
import json
import struct
import zlib
from pathlib import Path

import numpy as np

from .dataset import ACTIONS, SCHEMA, VERSION
from .features import MIRROR_ACCELERATION, MIRROR_ROTATION
from .smb import MAX_RECORDS, RECORD, STANDARD_GRAVITY

HZ, ACCEL_G, GYRO_DPS = 200, 16, 2000


def _seal(block):
    return bytes(block[:508]) + struct.pack("<I", zlib.crc32(bytes(block[:508])))


def encode_log(device, session, acceleration, rotation, lost=(), still_z=1.0):
    """A v1 log marked as synthetic. `lost` holds sample numbers to leave out."""
    header = bytearray(512)
    struct.pack_into("<IBBHII", header, 0, 0x31424D53, 1, 0, 0, session, 0)
    struct.pack_into("<BBHHHBBH", header, 40, 0, 1, HZ, ACCEL_G, GYRO_DPS, 1, 0, 400)
    struct.pack_into("<3f", header, 64, 0, 0, still_z * 32768 / ACCEL_G)
    header[100 : 100 + len(device)] = device.encode()
    header[124:133] = b"synthetic"
    blocks = [_seal(header)]
    records = np.zeros(len(acceleration), RECORD)
    records["low"] = np.arange(len(acceleration)) * (1_000_000 // HZ)
    records["raw"] = np.clip(
        np.round(
            np.hstack(
                [
                    acceleration * 32768 / (ACCEL_G * STANDARD_GRAVITY),
                    np.degrees(rotation) * 32768 / GYRO_DPS,
                ]
            )
        ),
        -32768,
        32767,
    )
    keep = np.setdiff1d(np.arange(len(records)), np.asarray(list(lost), int))
    for run in np.split(keep, np.flatnonzero(np.diff(keep) != 1) + 1):
        for i in range(0, len(run), MAX_RECORDS):
            part = run[i : i + MAX_RECORDS]
            block = bytearray(512)
            struct.pack_into(
                "<IBBHIIIIQ",
                block,
                0,
                0x31424D53,
                1,
                1,
                len(part),
                session,
                len(blocks),
                int(part[0]),
                int(part[-1]),
                int(part[-1]) * 5000,
            )
            data = records[part].tobytes()
            block[40 : 40 + len(data)] = data
            blocks.append(_seal(block))
    return b"".join(blocks)


def training_ride(number, rider, stance, labels, end_us, device="POD-SYNTH"):
    return {
        "id": f"{device}-{number:08x}",
        "origin": "synthetic",
        "rider": {"id": rider, "level": "intermediate"},
        "stance": stance,
        "conditions": {"snow": None, "slope": None},
        "equipment": {"board": None, "boardLengthCm": None, "boots": None},
        "consent": {
            "status": "granted",
            "recordedOn": "2026-12-22",
            "formVersion": "synthetic",
        },
        "nodes": [
            {
                "deviceId": device,
                "logSessionId": f"{number:08x}",
                "logFile": f"SYN{number:05d}.SMB",
                "placement": "board",
                "nominalHz": HZ,
                "startUs": 0,
                "endUs": end_us,
                "sync": [],
            }
        ],
        "videoAlignment": None,
        "labels": [
            {
                "id": f"L{i + 1}",
                "startUs": start,
                "endUs": end,
                "action": action,
                "quality": None,
                "annotator": annotator,
            }
            for i, (start, end, action, annotator) in enumerate(labels)
        ],
    }


def make_ride(number, rider, stance, actions, rng, seconds=4):
    """Consecutive actions with a pattern chosen by the action's position."""
    n, style = seconds * HZ, 1 + 0.15 * rng.standard_normal()
    t = np.arange(n) / HZ
    acceleration, rotation, labels = [], [], []
    for k, action in enumerate(actions):
        code = ACTIONS.index(action)
        side = -1 if "heel" in action else 1
        wave = np.sin(2 * np.pi * (1 + code % 5) * t + rng.uniform(0, 6))
        a = np.column_stack(
            [0.2 * code + wave, side * (1 + 0.3 * code) * style + 0 * t, STANDARD_GRAVITY + wave]
        )
        g = np.column_stack([side * wave * style, 0.1 * code * wave, side * 0.5 + 0 * t])
        acceleration.append(a + rng.normal(0, 0.4, a.shape))
        rotation.append(g + rng.normal(0, 0.1, g.shape))
        labels.append((k * seconds * 10**6, (k + 1) * seconds * 10**6, action, "A001"))
    acceleration, rotation = np.vstack(acceleration), np.vstack(rotation)
    if stance == "Goofy":
        acceleration, rotation = (
            acceleration * MIRROR_ACCELERATION,
            rotation * MIRROR_ROTATION,
        )
    end = (len(acceleration) - 1) * 5000
    labels[-1] = (labels[-1][0], end, *labels[-1][2:])
    lost = range(700, 720)
    return (
        encode_log("POD-SYNTH", number, acceleration, rotation, lost),
        training_ride(number, rider, stance, labels, end),
    )


def write_dataset(folder, riders=6, rides=2, seed=1, actions=ACTIONS):
    folder, rng, number = Path(folder), np.random.default_rng(seed), 0
    folder.mkdir(parents=True, exist_ok=True)
    exported = []
    for r in range(riders):
        for _ in range(rides):
            number += 1
            log, ride = make_ride(
                number,
                f"R{r + 1:03d}",
                "Goofy" if r % 2 else "Regular",
                [str(a) for a in rng.permutation(actions)],
                rng,
            )
            (folder / f"SYN{number:05d}.SMB").write_bytes(log)
            exported.append(ride)
    path = folder / "synthetic.training.json"
    path.write_text(
        json.dumps({"schema": SCHEMA, "version": VERSION, "rides": exported})
    )
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="data/synthetic")
    parser.add_argument("--riders", type=int, default=6)
    args = parser.parse_args()
    print(write_dataset(args.out, args.riders))
