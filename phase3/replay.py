"""Chronological replay. Only the scorer gets the outcome for the target."""
from .controls import solve
from .data import frozen
from .model import WINDOW, pairs, choose


def replay(include_c=True):
    draws, archive = frozen()
    recent_b = []
    for t in range(WINDOW, len(draws)):
        issue = draws[t][0]
        past = [n for _, n in draws[t-WINDOW:t]]
        table = pairs(past)
        a, na = solve(table)
        b, nb = solve(table, recent_b)
        recent_b = [*recent_b, b][-3:]
        tickets = {"A": a, "B": b}
        if include_c:
            tickets["C1"], tickets["pool_first"] = choose(issue, table)
        tickets.update(archive.get(issue, {}))
        yield issue, draws[t][1], tickets, (na, nb)
