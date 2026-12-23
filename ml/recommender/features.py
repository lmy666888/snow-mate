"""How rider A's declared facts relate to rider B's. Directional: (a, b) is not (b, a)."""

from .riders import LEVELS

NAMES = ("level", "stance", "styles", "resorts", "days", "languages", "times", "history")
MIN_LIKES = 5


def _share(a, b, limit=None):
    if not a:
        return 0.5
    return min(1.0, len(a & b) / min(len(a), limit or len(a)))


def history(liked, b):
    """Similarity of B to the riders A liked. Neutral below MIN_LIKES or without personalization."""
    if len(liked) < MIN_LIKES:
        return 0.5
    level = sum(x.level == b.level for x in liked) / len(liked)
    style = sum(bool(x.styles & b.styles) for x in liked) / len(liked)
    return 0.5 * level + 0.5 * style


def directional(a, b, affinity=0.5):
    return (
        1 - abs(LEVELS.index(a.level) - LEVELS.index(b.level)) / 3,
        1.0 if a.stance == b.stance else 0.5,
        _share(a.styles, b.styles),
        _share(a.resorts, b.resorts, 2),
        min(1.0, len(a.days & b.days) / 3),
        0.5 if not a.languages else float(bool(a.languages & b.languages)),
        _share(a.times, b.times),
        affinity,
    )
