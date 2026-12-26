"""Generate a deterministic, offline, aggregate audit. Run from the repo root."""
from collections import Counter
from hashlib import sha256
from itertools import product
import json
from math import comb, sqrt
from pathlib import Path

from .data import BASE
from .model import grade, TIERS, VERSION
from .replay import replay

OUTPUT = Path(__file__).with_name("results.json")


def theory():
    counts = Counter()
    for bits in product("01", repeat=7):
        mask = "".join(bits)
        longest = max(map(len, mask.split("0")))
        counts[longest if longest >= 2 else 0] += 9**mask.count("0")
    return {TIERS[k]: counts[k] for k in TIERS}


def wilson(wins, n):
    z = 1.959963984540054
    p = wins/n
    mid = p + z*z/(2*n)
    half = z * sqrt((p*(1-p) + z*z/(4*n))/n)
    return [round(x/(1+z*z/n), 8) for x in (mid-half, mid+half)]


def exact_p(left, right):
    # Two-sided exact McNemar test, conditional on discordant pairs.
    n = left + right
    tail = sum(comb(n, j) for j in range(min(left, right) + 1))
    return min(1., (2*tail) / (1 << n))


def metrics(rows, key):
    tickets = [row[2][key] for row in rows]
    scored = [grade(ticket, row[1]) for row, ticket in zip(rows, tickets)]
    n = len(rows)
    counts = Counter(scored)
    wins = n - counts[0]
    repeats = [sum(a == b for a, b in zip(tickets, tickets[lag:])) for lag in range(1, 17)]
    return {
        "wins": wins, "rate": round(wins/n, 8), "wilson95": wilson(wins,n),
        "tiers": {TIERS[k]: counts[k] for k in TIERS},
        "distinct": len(set(tickets)), "equal_at_lag_1_to_16": repeats,
    }


def compare(rows, key):
    both = left = right = neither = 0
    for _, actual, tickets, _ in rows:
        a = bool(grade(tickets["C1"], actual))
        b = bool(grade(tickets[key], actual))
        both += a and b
        left += a and not b
        right += b and not a
        neither += not a and not b
    return dict(only_C1=left, only_other=right, both=both, neither=neither,
                difference_pp=round(100*(left-right)/len(rows), 5),
                exact_two_sided=round(exact_p(left,right), 8))


def section(rows):
    keys = rows[0][2].keys()
    return dict(start=rows[0][0], end=rows[-1][0], n=len(rows),
                methods={k: metrics(rows,k) for k in keys},
                paired={k: compare(rows,k) for k in keys if k != "C1"})


def build(rows):
    if len(rows) != 3793 or rows[-900][0] != '22100' or rows[-1][0] != '26196':
        raise ValueError("unexpected evaluation span")
    # Record a checksum for every scored output, not just headline results.
    raw = json.dumps(rows, sort_keys=True, separators=(',', ':')).encode()
    recent = rows[-900:]
    windows = {"all": rows, "earlier": rows[:-900], "common1000": rows[-1000:],
               "recent900": recent}
    return {
        "model": VERSION, "snapshot": BASE, "historical_only": True,
        "replay_sha256": sha256(raw).hexdigest(),
        "theory_per_10_million": theory(),
        "sections": {name: section(rr) for name, rr in windows.items()},
        "recent_blocks": [
            {"start": block[0][0], "end": block[-1][0], "n": len(block),
             "wins": {k: metrics(block, k)["wins"] for k in block[0][2]}}
            for block in (recent[:300], recent[300:600], recent[600:])],
    }


if __name__ == "__main__":
    result = build(list(replay()))
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(result['replay_sha256'])
