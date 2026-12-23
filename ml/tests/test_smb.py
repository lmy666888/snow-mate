import hashlib
import json
import struct
import unittest
import zlib
from pathlib import Path

from ride_ml.smb import BLOCK, LogError, parse_log

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tools/motion-log/tests/fixtures"
GOLDEN = json.loads((Path(__file__).parent / "golden/logs.json").read_text())


def digest(array, dtype):
    return hashlib.sha256(array.astype(dtype).tobytes()).hexdigest()


def seal(block):
    return block[:508] + struct.pack("<I", zlib.crc32(block[:508]))


def as_typescript(log):
    h = log.header
    gyro_mean, accel_mean, gyro_std, accel_std = map(list, h.still_values)
    return {
        "header": {
            "sessionId": h.session_id,
            "deviceId": h.device_id,
            "firmwareVersion": h.firmware_version,
            "placement": h.placement,
            "origin": h.origin,
            "nominalHz": h.nominal_hz,
            "accelFsrG": h.accel_fsr_g,
            "gyroFsrDps": h.gyro_fsr_dps,
            "calibration": {
                "still": h.still,
                "samples": h.still_samples,
                "gyroMean": gyro_mean,
                "accelMean": accel_mean,
                "gyroStd": gyro_std,
                "accelStd": accel_std,
            },
        },
        "count": log.count,
        "anchors": log.anchors,
        "events": log.events,
        "totals": log.totals,
        "damage": {
            "corruptBlocks": log.corrupt_blocks,
            "trailingBytes": log.trailing_bytes,
            "missingBlocks": log.missing_blocks,
        },
        "sha256": {
            "sequence": digest(log.sequence, "<u4"),
            "timestampUs": digest(log.timestamp_us, "<f8"),
            "raw": digest(log.raw, "<i2"),
            "temperature": digest(log.temperature, "i1"),
            "acceleration": digest(log.acceleration(), "<f8"),
            "angularVelocity": digest(log.angular_velocity(), "<f8"),
        },
    }


class SmbTest(unittest.TestCase):
    def test_every_fixture_reads_exactly_as_in_typescript(self):
        names = sorted(p.name for p in FIXTURES.glob("*.smb"))
        self.assertEqual(names, sorted(GOLDEN))
        for name in names:
            with self.subTest(name):
                log = parse_log((FIXTURES / name).read_bytes())
                self.assertEqual(as_typescript(log), GOLDEN[name])

    def test_the_fixtures_cover_damage_loss_and_wrap(self):
        logs = {n: parse_log((FIXTURES / n).read_bytes()) for n in GOLDEN}
        self.assertTrue(logs["crc-error.smb"].corrupt_blocks)
        self.assertIsNone(logs["truncated.smb"].totals)
        self.assertGreater((logs["dropped.smb"].sequence[1:] - logs["dropped.smb"].sequence[:-1]).max(), 1)
        self.assertGreater(logs["wrap.smb"].timestamp_us[-1], 2**32)

    def test_unreadable_files_are_refused(self):
        good = (FIXTURES / "normal.smb").read_bytes()
        header = good[:BLOCK]
        cases = {
            b"": "shorter",
            b"\0" * BLOCK: "damaged",
            header[:100] + b"\xff" + header[101:]: "damaged",
            seal(header[:4] + b"\x02" + header[5:]): "version 2",
            seal(header[:40] + b"\x09" + header[41:]): "placement",
            good[BLOCK : 2 * BLOCK]: "not a header",
        }
        for data, reason in cases.items():
            with self.subTest(reason), self.assertRaisesRegex(LogError, reason):
                parse_log(data)

    def test_a_repeated_block_is_not_read_twice(self):
        good = (FIXTURES / "normal.smb").read_bytes()
        log = parse_log(good[: 3 * BLOCK] + good[2 * BLOCK :])
        self.assertEqual(log.corrupt_blocks, [3])
        self.assertEqual(log.count, GOLDEN["normal.smb"]["count"])


if __name__ == "__main__":
    unittest.main()
