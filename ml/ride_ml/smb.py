"""Reader for motion log format v1 (docs/hardware-lab/MOTION_LOG_FORMAT.md).

Written from the specification, separately from tools/motion-log. The tests
require both to read every fixture identically. Damaged or missing data is
reported, never filled in.
"""

import math
import struct
import zlib
from dataclasses import dataclass

import numpy as np

BLOCK = 512
MAGIC = 0x31424D53
VERSION = 1
PAYLOAD = 40
CRC = 508
RECORD = np.dtype(
    [("low", "<u4"), ("raw", "<i2", (6,)), ("temperature", "i1"), ("zero", "u1")]
)
MAX_RECORDS = (CRC - PAYLOAD) // RECORD.itemsize
STANDARD_GRAVITY = 9.80665
PLACEMENTS = ("board", "front_boot", "waist", "goggle")
EVENTS = {
    1: "fifo_gap",
    2: "invalid_frame",
    3: "sd_write_error",
    4: "sd_recovered",
    5: "imu_read_error",
    6: "interrupt_missed",
}


class LogError(ValueError):
    pass


@dataclass(frozen=True)
class Header:
    session_id: str
    device_id: str
    firmware_version: str
    placement: str
    origin: str
    nominal_hz: int
    accel_fsr_g: int
    gyro_fsr_dps: int
    still: bool
    still_samples: int
    # Raw LSB: gyro mean, acceleration mean, gyro std, acceleration std.
    still_values: tuple


@dataclass(frozen=True)
class Log:
    header: Header
    sequence: np.ndarray
    timestamp_us: np.ndarray
    raw: np.ndarray
    temperature: np.ndarray
    anchors: list
    events: list
    totals: dict | None
    corrupt_blocks: list
    trailing_bytes: int
    missing_blocks: int

    @property
    def count(self):
        return len(self.sequence)

    def acceleration(self):
        """m/s², in the sensor's axes."""
        scale = (self.header.accel_fsr_g * STANDARD_GRAVITY) / 32768
        return self.raw[:, :3].astype(np.float64) * scale

    def angular_velocity(self):
        """rad/s, in the sensor's axes."""
        scale = ((self.header.gyro_fsr_dps / 32768) * math.pi) / 180
        return self.raw[:, 3:].astype(np.float64) * scale


def _u32(block, offset):
    return struct.unpack_from("<I", block, offset)[0]


def _intact(block):
    return _u32(block, 0) == MAGIC and _u32(block, CRC) == zlib.crc32(block[:CRC])


def _text(data):
    return data.split(b"\0", 1)[0].decode("utf-8", errors="replace")


def parse_header(block):
    if len(block) < BLOCK:
        raise LogError("Not a motion log: shorter than one block")
    if not _intact(block):
        raise LogError("Not a motion log, or its header is damaged")
    if block[4] != VERSION:
        raise LogError(f"Unsupported motion log version {block[4]}")
    if block[5] != 0:
        raise LogError("The first block is not a header")
    placement, source, hz, accel, gyro, still, _, samples = struct.unpack_from(
        "<BBHHHBBH", block, PAYLOAD
    )
    device = _text(block[PAYLOAD + 60 : PAYLOAD + 84])
    if placement >= len(PLACEMENTS):
        raise LogError("Header: unknown placement")
    if source > 1:
        raise LogError("Header: unknown data source")
    if not (device and hz and accel and gyro):
        raise LogError("Header: missing device or sensor settings")
    values = struct.unpack_from("<12f", block, PAYLOAD + 12)
    return Header(
        session_id=f"{_u32(block, 8):08x}",
        device_id=device,
        firmware_version=_text(block[PAYLOAD + 84 : PAYLOAD + 108]),
        placement=PLACEMENTS[placement],
        origin="synthetic" if source else "real_unverified",
        nominal_hz=hz,
        accel_fsr_g=accel,
        gyro_fsr_dps=gyro,
        still=still == 1,
        still_samples=samples,
        still_values=tuple(values[i : i + 3] for i in range(0, 12, 3)),
    )


def _totals(block):
    v = struct.unpack_from("<7IHB", block, PAYLOAD)
    return {
        "samples": v[0],
        "missing": v[1],
        "fifoGaps": v[2],
        "sdErrors": v[3],
        "imuErrors": v[4],
        "interruptsMissed": v[5],
        "maxSdWriteUs": v[6],
        "maxQueuedBlocks": v[7],
        "reason": {0: "button", 1: "imu_failure"}.get(v[8], "unknown"),
    }


def parse_log(data):
    header = parse_header(data[:BLOCK])
    session, last_index, seen = _u32(data, 8), _u32(data, 12), 1
    blocks = len(data) // BLOCK
    sequences, records = [], []
    anchors, events, corrupt = [], [], []
    totals, last_sequence, last_anchor = None, -1, -1
    for i in range(1, blocks):
        block = data[i * BLOCK : (i + 1) * BLOCK]
        # Block numbers must advance, so stale or repeated blocks are rejected.
        if (
            not _intact(block)
            or block[4] != VERSION
            or _u32(block, 8) != session
            or _u32(block, 12) <= last_index
            or totals
        ):
            corrupt.append(i)
            continue
        kind, first, anchor = block[5], _u32(block, 16), _u32(block, 20)
        (n,) = struct.unpack_from("<H", block, 6)
        (mcu_us,) = struct.unpack_from("<Q", block, 24)
        if kind == 1 and 1 <= n <= MAX_RECORDS and first > last_sequence:
            sequences.append(np.arange(first, first + n, dtype=np.int64))
            records.append(np.frombuffer(block, RECORD, n, PAYLOAD))
            last_sequence = first + n - 1
            if anchor > last_anchor:
                anchors.append({"sequence": anchor, "mcuUs": mcu_us})
                last_anchor = anchor
        elif kind == 2:
            code, _, value = struct.unpack_from("<HHI", block, PAYLOAD)
            events.append(
                {
                    "name": EVENTS.get(code, "unknown"),
                    "code": code,
                    "sequence": first,
                    "mcuUs": mcu_us,
                    "value": value,
                }
            )
        elif kind == 3:
            totals = _totals(block)
        else:
            corrupt.append(i)
            continue
        last_index = _u32(block, 12)
        seen += 1
    rows = np.concatenate(records) if records else np.empty(0, RECORD)
    low = rows["low"].astype(np.int64)
    # Stored times are the low 32 bits; a gap is always shorter than one wrap.
    steps = np.diff(low, prepend=low[:1]) % 2**32
    start = low[0] if len(low) else 0
    return Log(
        header=header,
        sequence=np.concatenate(sequences) if sequences else np.empty(0, np.int64),
        timestamp_us=start + np.cumsum(steps),
        raw=rows["raw"].astype(np.int16),
        temperature=rows["temperature"].astype(np.int8),
        anchors=anchors,
        events=events,
        totals=totals,
        corrupt_blocks=corrupt,
        trailing_bytes=len(data) - blocks * BLOCK,
        missing_blocks=last_index + 1 - seen,
    )
