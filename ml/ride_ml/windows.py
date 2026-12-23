"""Cuts rides into labelled windows. A window never spans lost samples."""

from collections import Counter
from dataclasses import dataclass

import numpy as np

COVERAGE = 0.8


@dataclass(frozen=True)
class Window:
    ride: str
    rider: str
    action: str
    start_us: int
    first: int  # sample rows [first, last)
    last: int


@dataclass
class WindowCounts:
    used: int = 0
    unlabelled: int = 0
    disagreement: int = 0
    judged_by_several: int = 0
    agreed: int = 0

    @property
    def agreement(self):
        """Share of windows judged by several people on which all agree."""
        return self.agreed / self.judged_by_several if self.judged_by_several else None


def segments(log):
    """Rows [first, last) without lost samples."""
    if not log.count:
        return []
    period = 1e6 / log.header.nominal_hz
    breaks = (np.diff(log.sequence) != 1) | (np.diff(log.timestamp_us) > 1.5 * period)
    edges = [0, *(np.flatnonzero(breaks) + 1).tolist(), log.count]
    return list(zip(edges[:-1], edges[1:]))


def judge(labels, start_us, end_us):
    """(action or None, disagreement, people who judged this window, agreed).

    One label must cover most of the window. A window is a disagreement when
    another person gave a noticeable part of it a different action.
    """
    length = end_us - start_us
    covered, votes, parts = Counter(), {}, {}
    for label in labels:
        overlap = min(label.end_us, end_us) - max(label.start_us, start_us)
        if overlap <= 0:
            continue
        covered[label.annotator] += overlap
        parts.setdefault(label.annotator, Counter())[label.action] += overlap
        if overlap >= COVERAGE * length:
            votes[label.annotator] = label.action
    judges = [a for a, us in covered.items() if us >= COVERAGE * length]
    agreed = (
        len(judges) > 1
        and all(a in votes for a in judges)
        and len({votes[a] for a in judges}) == 1
    )
    if not votes:
        return None, False, len(judges), agreed
    action = next(iter(votes.values()))
    limit = (1 - COVERAGE) * length
    for person_parts in parts.values():
        for other, us in person_parts.items():
            if other != action and us > limit + 1e-6:
                return None, True, len(judges), False
    return action, False, len(judges), agreed


def cut(ride, window_s=1.0, step_s=0.5, counts=None):
    if not (window_s > 0 and step_s > 0):
        raise ValueError("Window and step must be positive")
    counts = WindowCounts() if counts is None else counts
    length, step = round(window_s * 1e6), round(step_s * 1e6)
    period = 1e6 / ride.log.header.nominal_hz
    times, windows = ride.log.timestamp_us, []
    for first, last in segments(ride.log):
        start, end = int(times[first]), times[last - 1] + period
        while start + length <= end + period / 2:
            a, b = first + np.searchsorted(times[first:last], [start, start + length])
            action, conflict, judges, agreed = judge(ride.labels, start, start + length)
            counts.judged_by_several += judges > 1
            counts.agreed += agreed
            if action:
                counts.used += 1
                windows.append(
                    Window(ride.id, ride.rider, action, start, int(a), int(b))
                )
            elif conflict:
                counts.disagreement += 1
            else:
                counts.unlabelled += 1
            start += step
    return windows, counts
