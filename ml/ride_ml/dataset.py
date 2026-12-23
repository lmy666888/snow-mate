"""Loads snowmate.training files and matches each ride with its log.

The export already refuses unusable rides. The checks are repeated here because
these files can be edited or outlive a decision made after the export.
"""

import json
import re
from dataclasses import dataclass
from pathlib import Path

from .smb import BLOCK, Log, LogError, parse_header, parse_log

SCHEMA = "snowmate.training"
VERSION = "1.0.0"
ACTIONS = (
    "heel_sideslip",
    "heel_falling_leaf",
    "toe_sideslip",
    "toe_falling_leaf",
    "edge_change_heel_to_toe",
    "edge_change_toe_to_heel",
    "linked_turn_heel",
    "linked_turn_toe",
    "carve_heel",
    "carve_toe",
    "straight_glide",
    "fall",
    "stationary",
    "other",
)
# At rest the board's top must face up. A slope tilts it by up to about 45°.
MIN_UPRIGHT = 0.7


class DatasetError(ValueError):
    pass


@dataclass(frozen=True)
class Label:
    start_us: int
    end_us: int
    action: str
    annotator: str


@dataclass(frozen=True)
class Ride:
    id: str
    origin: str
    rider: str
    stance: str
    log: Log
    labels: tuple


def _require(condition, ride_id, message):
    if not condition:
        raise DatasetError(f"{ride_id}: {message}")


def _integer(value):
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def check_ride(ride):
    """Raises unless this exported ride may be used."""
    ride_id = ride.get("id") if isinstance(ride, dict) else None
    _require(isinstance(ride_id, str) and ride_id, "ride", "id is missing")
    try:
        consent, rider, nodes = ride["consent"], ride["rider"], ride["nodes"]
        _require(
            consent["status"] == "granted"
            and consent["recordedOn"]
            and consent["formVersion"],
            ride_id,
            "consent is not recorded",
        )
        _require(
            ride["origin"] in ("synthetic", "real_unverified"), ride_id, "origin"
        )
        _require(re.fullmatch(r"R\d{3,6}", rider["id"]), ride_id, "rider code")
        _require(ride["stance"] in ("Regular", "Goofy"), ride_id, "stance")
        _require(nodes, ride_id, "there is no sensor node")
        node = nodes[0]
        _require(
            node["placement"] == "board",
            ride_id,
            "the reference node must be on the board",
        )
        fit = ride["videoAlignment"]
        _require(
            fit is None
            or (
                fit["status"] == "offset_and_drift"
                and fit["residualsMeaningful"] is True
                and fit["warnings"] == []
            ),
            ride_id,
            "video alignment is not good enough",
        )
        _require(ride["labels"], ride_id, "there are no labels")
        last_end = {}
        for label in sorted(ride["labels"], key=lambda x: x["startUs"]):
            start, end = label["startUs"], label["endUs"]
            _require(label["action"] in ACTIONS, ride_id, "unknown action")
            _require(
                re.fullmatch(r"A\d{3,6}", label["annotator"]),
                ride_id,
                "annotator code",
            )
            _require(
                _integer(start)
                and _integer(end)
                and node["startUs"] <= start < end <= node["endUs"],
                ride_id,
                "a label is outside the recording",
            )
            _require(
                start >= last_end.get(label["annotator"], 0),
                ride_id,
                "labels of one annotator overlap",
            )
            last_end[label["annotator"]] = end
    except (KeyError, TypeError) as error:
        raise DatasetError(f"{ride_id}: missing or wrong field {error}") from error


def read_training(paths):
    rides = []
    for path in paths:
        try:
            data = json.loads(Path(path).read_text(encoding="utf-8"))
        except ValueError as error:
            raise DatasetError(f"{path}: not a JSON file") from error
        if not isinstance(data, dict) or data.get("schema") != SCHEMA:
            raise DatasetError(f"{path}: not a training export")
        if data.get("version") != VERSION:
            raise DatasetError(f"{path}: unsupported version {data.get('version')}")
        for ride in data["rides"]:
            check_ride(ride)
            rides.append(ride)
    if not rides:
        raise DatasetError("There are no rides")
    return rides


def merge_annotators(rides):
    """Joins independent annotations of one recording into one ride."""
    merged = {}
    for ride in rides:
        node = ride["nodes"][0]
        key = (node["deviceId"], node["logSessionId"])
        if key not in merged:
            merged[key] = {**ride, "labels": list(ride["labels"])}
            continue
        first = merged[key]
        for field in ("id", "origin", "rider", "stance"):
            _require(
                first[field] == ride[field],
                ride["id"],
                f"two files of this recording disagree about {field}",
            )
        both = {x["annotator"] for x in first["labels"]} & {
            x["annotator"] for x in ride["labels"]
        }
        _require(
            not both,
            ride["id"],
            f"two files contain labels by {', '.join(sorted(both))}",
        )
        first["labels"] += ride["labels"]
    return merged


def index_logs(folder):
    """Finds logs by what they contain. File names are not trusted."""
    found = {}
    for path in sorted(Path(folder).rglob("*")):
        # macOS adds "._" companions when copying from a card.
        if path.suffix.lower() != ".smb" or path.name.startswith("._"):
            continue
        with path.open("rb") as file:
            try:
                header = parse_header(file.read(BLOCK))
            except LogError as error:
                raise DatasetError(f"{path}: {error}") from error
        key = (header.device_id, header.session_id)
        if key in found and found[key].read_bytes() != path.read_bytes():
            raise DatasetError(f"{path} and {found[key]} are the same recording but differ")
        found.setdefault(key, path)
    return found


def _match(ride, node, log):
    header, ride_id = log.header, ride["id"]
    _require(log.count, ride_id, "the log has no samples")
    for name, ours, theirs in (
        ("device", header.device_id, node["deviceId"]),
        ("session", header.session_id, node["logSessionId"]),
        ("origin", header.origin, ride["origin"]),
        ("placement", header.placement, node["placement"]),
        ("rate", header.nominal_hz, node["nominalHz"]),
        ("first sample", int(log.timestamp_us[0]), node["startUs"]),
        ("last sample", int(log.timestamp_us[-1]), node["endUs"]),
    ):
        _require(ours == theirs, ride_id, f"log and labels differ in {name}")
    x, y, z = header.still_values[1]
    length = (x * x + y * y + z * z) ** 0.5
    _require(
        header.still and length and z / length >= MIN_UPRIGHT,
        ride_id,
        "the pod was not still or not mounted with Z up",
    )


def load_rides(training_paths, log_folder):
    merged = merge_annotators(read_training(training_paths))
    origins = {r["origin"] for r in merged.values()}
    if len(origins) > 1:
        raise DatasetError("Synthetic and real rides must not be mixed")
    logs, rides = index_logs(log_folder), []
    for key, ride in sorted(merged.items()):
        _require(
            key in logs, ride["id"], f"no log for device {key[0]}, session {key[1]}"
        )
        log = parse_log(logs[key].read_bytes())
        _match(ride, ride["nodes"][0], log)
        rides.append(
            Ride(
                id=ride["id"],
                origin=ride["origin"],
                rider=ride["rider"]["id"],
                stance=ride["stance"],
                log=log,
                labels=tuple(
                    Label(x["startUs"], x["endUs"], x["action"], x["annotator"])
                    for x in ride["labels"]
                ),
            )
        )
    return rides
