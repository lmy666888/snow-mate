"""The only rider facts a model may see, and a generator of made-up riders."""

from dataclasses import dataclass, field

import numpy as np

LEVELS = ("Beginner", "Intermediate", "Advanced", "Expert")
STANCES = ("Regular", "Goofy")
STYLES = ("All mountain", "Freestyle", "Freeride", "Groomers")
LANGUAGES = ("en", "zh", "fr", "es")
TIMES = ("morning", "afternoon", "evening")
RESORTS = {
    "US": ("Stowe Mountain", "Sugarbush", "Breckenridge"),
    "CA": ("Whistler Blackcomb", "Mont Tremblant", "Blue Mountain"),
    "CN": ("Chongli", "Yabuli", "Xiling Snow Mountain"),
}
REGIONS = {"US": ("US-VT", "US-NH", "US-CO"), "CA": ("CA-BC", "CA-QC", "CA-ON"), "CN": ("CN-HE", "CN-HL", "CN-SC")}


@dataclass
class Rider:
    """Declared riding facts. Race, religion, health and looks must never be added or inferred."""

    id: int
    age: int
    region: str
    level: str = "Beginner"
    stance: str = "Regular"
    styles: frozenset = frozenset()
    resorts: frozenset = frozenset()
    days: frozenset = frozenset()
    languages: frozenset = frozenset()
    times: frozenset = frozenset()
    purposes: frozenset = frozenset({"buddy"})
    search_regions: frozenset = frozenset()  # empty: the whole home country
    max_level_gap: int = 3
    blocked: set = field(default_factory=set)
    is_new: bool = False

    @property
    def country(self):
        return self.region[:2]


def synthetic(count, rng):
    """Invented riders. The proportions are arbitrary and describe no real population."""

    def some(values, low, high):
        size = int(rng.integers(low, high + 1))
        return frozenset(rng.choice(np.array(values, dtype=object), size, replace=False))

    riders = []
    for i in range(count):
        country = ("US", "CA", "CN")[i % 3]
        native = {"US": "en", "CA": "en", "CN": "zh"}[country]
        riders.append(
            Rider(
                id=i,
                age=int(rng.integers(16, 50)),
                region=str(rng.choice(REGIONS[country])),
                level=str(rng.choice(LEVELS, p=(0.35, 0.35, 0.2, 0.1))),
                stance=str(rng.choice(STANCES, p=(0.7, 0.3))),
                styles=some(STYLES, 1, 2),
                resorts=some(RESORTS[country], 1, 2),
                days=some(range(14), 0, 6),
                languages=frozenset({native}) | some(LANGUAGES, 0, 1),
                times=some(TIMES, 1, 2),
                purposes=frozenset({"buddy"}) if rng.random() < 0.95 else frozenset(),
                max_level_gap=int(rng.choice((1, 2, 3), p=(0.2, 0.3, 0.5))),
                is_new=bool(rng.random() < 0.15),
            )
        )
    for rider in riders:
        if rng.random() < 0.1:
            rider.blocked.add(int(rng.integers(count)))
    return riders
