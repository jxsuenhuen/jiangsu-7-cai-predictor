"""Predeclared C1 benchmarks. All binomial tail comparisons use integer weights."""
from decimal import Decimal, localcontext
from functools import lru_cache
import json

from .report import theory

LOOKS = (30, 100, 300, 1000)
PRIMARY = LOOKS[-1]
SCALE = 1_000_000
P0 = 54_487


def distribution(n, p=P0):
    """Exact integer numerators for k=0..n over a common denominator."""
    if not (0 < p < SCALE and n > 0):
        raise ValueError("invalid binomial parameters")
    q = SCALE - p
    mass = [q**n]
    for k in range(n):
        top = mass[-1] * (n - k) * p
        mass.append(top // ((k+1) * q))
    denom = SCALE**n
    if sum(mass) != denom:
        raise ArithmeticError("probability mass error")
    return mass, denom


def quantile(mass, denom, numerator, denominator):
    running = 0
    for k, prob in enumerate(mass):
        running += prob
        if denominator*running >= numerator*denom:
            return k
    raise ArithmeticError("invalid quantile")


@lru_cache(maxsize=1)
def planned_null():
    return distribution(PRIMARY)


def critical():
    mass, denom = planned_null()
    return quantile(mass, denom, 95, 100)+1


def main_test(wins):
    """One-sided exact p-value for the FIRST 1,000 valid issues only."""
    if not 0 <= wins <= PRIMARY:
        raise ValueError('invalid win count')
    mass, denom = planned_null()
    tail = sum(mass[wins:])
    # Text preserves a nonzero probability even below machine precision.
    with localcontext() as ctx:
        ctx.prec = 12
        prob = str(Decimal(tail) / Decimal(denom))
    return dict(n=PRIMARY, wins=wins, p_greater=prob, alpha=0.05,
                crosses_threshold=(20*tail <= denom))


def fixed_look(rows):
    if len(rows) < PRIMARY:
        return None
    from .model import grade
    cohort = rows[:PRIMARY]
    wins = sum(bool(grade(tickets['C1'], actual)) for _, actual, tickets, _ in cohort)
    return dict(first=cohort[0][0], last=cohort[-1][0], **main_test(wins))


def plan():
    if 10_000_000 - theory()["未中奖"] != 10 * P0:
        raise ArithmeticError('theory and scoring disagree')
    checkpoints = []
    for n in LOOKS:
        mass, denom = distribution(n)
        checkpoints.append(dict(n=n, expected_wins=n*P0/SCALE,
                                null_central_95=[quantile(mass, denom, t, 40) for t in (1,39)],
                                role={30:"process", 1000:"primary"}.get(n, "descriptive")))
    cutoff = critical()
    scenarios = []
    for p in (P0, 60_000, 65_000, 70_000, 75_000):
        mass, denom = distribution(PRIMARY, p)
        scenarios.append(dict(assumed_rate=p/SCALE,
                              probability_reach_cutoff=round(sum(mass[cutoff:])/denom, 9)))
    return dict(kind="design_only", null_rate=P0/SCALE, checkpoints=checkpoints,
                minimum_wins_at_primary=cutoff,
                boundary=[main_test(k) for k in (cutoff-1, cutoff)],
                hypothetical_scenarios=scenarios)


if __name__ == '__main__':
    print(json.dumps(plan(), ensure_ascii=False, indent=2))
