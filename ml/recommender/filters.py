"""Step 1. A pair that fails any of these is never scored. Same rules as discovery_deck in SQL."""

from .riders import LEVELS


def eligible(a, b, purpose="buddy"):
    return (
        a.id != b.id
        and b.id not in a.blocked
        and a.id not in b.blocked
        and a.age >= 18
        and b.age >= 18
        and purpose in a.purposes
        and purpose in b.purposes
        and _region(a, b)
        and _region(b, a)
        and abs(LEVELS.index(a.level) - LEVELS.index(b.level)) <= min(a.max_level_gap, b.max_level_gap)
    )


def _region(seeker, other):
    if seeker.search_regions:
        return other.region in seeker.search_regions
    return other.country == seeker.country
