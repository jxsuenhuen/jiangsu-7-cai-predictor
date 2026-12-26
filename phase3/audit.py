"""Stage 4. Test the ranking against uniform selection within each issue."""
import json
from math import log
from pathlib import Path

from auto_prediction import position_scores
from .data import frozen
from .model import WINDOW, VERSION, choose, grade, pairs, pool

OUT = Path(__file__).with_name("audit.json")


def production_first(past):
    # Production maximizes a sum of seven logs with no first-ticket penalty.
    # Argmax per position is equivalent except for ties after floating-point
    # addition. Track the maximal score and resolve final ties lexically.
    levels = []
    for j in range(7):
        w = position_scores(past, j, 60)
        top = sorted(range(10), key=lambda d: (-w[d], d))[:6]
        levels.append([(str(d), log(w[d])) for d in top])

    def upper(total, start):
        for level in levels[start:]:
            total += level[0][1]
        return total

    target = upper(0., 0)
    prefix, total = "", 0.
    for pos, level in enumerate(levels):
        for digit, value in sorted(level):
            if upper(total + value, pos + 1) == target:
                prefix += digit
                total += value
                break
        else:
            raise ArithmeticError('cannot reproduce full-pool maximum')
    return prefix


def records():
    draws, archive = frozen()
    hist = [dict(digits=list(map(int,n))) for _,n in draws]
    for t in range(WINDOW, len(draws)):
        issue = draws[t][0]
        current = pairs([n for _,n in draws[t-WINDOW:t]])
        choice, unranked = choose(issue, current)
        options = pool(issue)
        if choice not in options or unranked != options[0]:
            raise ValueError("candidate drift")
        first = production_first(hist[t-500:t]) if issue in archive else None
        # Do not inspect the target until the research and control picks exist.
        actual = draws[t][1]
        hits = sum(bool(grade(s,actual)) for s in options)
        item = dict(issue=issue, c1=int(bool(grade(choice,actual))), pool_hits=hits)
        if first:
            ref = archive[issue]["reference"]
            item.update(reference=int(bool(grade(ref,actual))),
                        formula=int(bool(grade(first,actual))), same=first == ref)
        yield item


def summary(rows):
    # At each issue a uniform pick from the 64 alternatives has hit probability
    # pool_hits / 64 conditional on that issue. There is still only ONE trial.
    n = len(rows)
    c1 = sum(r['c1'] for r in rows)
    expected = sum(r['pool_hits'] for r in rows)/64
    out = dict(start=rows[0]["issue"], end=rows[-1]["issue"], n=n,
               wins=c1, within_pool_expected_wins=expected,
               within_pool_rate=round(expected/n,8),
               difference_pp=round(100*(c1-expected)/n, 6))
    if all("formula" in r for r in rows):
        out.update(archive_first_wins=sum(r["reference"] for r in rows),
                   production_formula_wins=sum(r["formula"] for r in rows),
                   mismatch_issues=[r["issue"] for r in rows if not r["same"]])
    return out


def build():
    rows = list(records())
    sections = {"all": rows, "earlier": rows[:-900], "common1000": rows[-1000:],
                "recent900": rows[-900:], "block1": rows[-900:-600],
                "block2": rows[-600:-300], "block3": rows[-300:]}
    return {"model": VERSION, "historical_only": True,
            "sections": {k: summary(s) for k,s in sections.items()}}


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), indent=2)+'\n', encoding="utf-8")
