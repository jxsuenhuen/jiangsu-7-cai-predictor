"""JS7 C1. A forecast is a deterministic function of issue ID and earlier draws."""
from random import Random
import re

WINDOW = 1000
VERSION = "JS7-P3-C1"
TIERS = {0: "未中奖", 2: "五等奖", 3: "四等奖", 4: "三等奖",
         5: "二等奖", 6: "一等奖", 7: "特等奖"}


def digits(text, n=7):
    if not isinstance(text, str) or not re.fullmatch(r"[0-9]{%d}" % n, text):
        raise ValueError(f"expected {n} digits as text, got {text!r}")
    return text


def grade(ticket, actual):
    """Longest same-place run, with 0 for no prize. Never sum separate runs."""
    run = best = 0
    for x, y in zip(digits(ticket), digits(actual)):
        run = run + 1 if x == y else 0
        best = max(best, run)
    return best if best >= 2 else 0


def pairs(window):
    """Each bit identifies one of the 1000 earlier draws."""
    if len(window) != WINDOW:
        raise ValueError("expected exactly 1000 past draws")
    table = [[0] * 100 for _ in range(6)]
    for i, num in enumerate(window):
        digits(num)
        bit = 1 << i
        for j, values in enumerate(table):
            values[int(num[j:j + 2])] |= bit
    return table


def coverage(table, ticket):
    bits = 0
    for j, values in enumerate(table):
        bits |= values[int(ticket[j:j + 2])]
    return bits


def pool(issue):
    """One fixed seed per issue. Preserve order for deterministic ties."""
    rng = Random(VERSION + ":" + digits(issue, 5))
    choices = {}
    while len(choices) < 64:
        choices[f"{rng.randrange(10_000_000):07d}"] = None
    return tuple(choices)


FIRST = (1 << 600) - 1
BLOCK = (1 << 200) - 1


def choose(issue, table):
    """Optimize only pre-draw coverage. Also return the unranked first ticket."""
    choices = pool(issue)
    hits = {s: coverage(table, s) for s in choices}

    def older(s):
        return (hits[s] & FIRST).bit_count()

    def recent(s):
        mid = ((hits[s] >> 600) & BLOCK).bit_count()
        late = (hits[s] >> 800).bit_count()
        return min(mid, late), mid + late, older(s)

    shortlist = sorted(choices, key=older, reverse=True)[:8]
    return max(shortlist, key=recent), choices[0]


def forecast(issue, prior):
    """prior consists of chronological (issue, seven-digit string) pairs."""
    digits(issue, 5)
    prev = prior[-WINDOW:]
    if len(prev) != WINDOW:
        raise ValueError("not enough history")
    ids = [digits(k, 5) for k, _ in prev] + [issue]
    if any(a >= b for a, b in zip(ids, ids[1:])):
        raise ValueError("duplicate, out-of-order, target or future draw")
    return choose(issue, pairs([n for _, n in prev]))
