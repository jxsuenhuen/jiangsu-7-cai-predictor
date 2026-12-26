"""Read-only cumulative report for verified C1 seals. Never fills a missing pick."""
import argparse
from datetime import date, datetime
import json
from pathlib import Path
import re

from .benchmarks import LOOKS, P0, PRIMARY, SCALE, fixed_look
from .model import TIERS, VERSION, WINDOW, digits, grade
from .report import compare, metrics
from .settle import seal_digest
from .shadow import CN, HERE, MODEL_HASH, snapshot, timestamp, window_hash

METHODS = ('C1', 'reference', 'main', 'pool_first')
AFTER = '26199'  # already pending when the research protocol was registered


def require(ok, problem):
    if not ok:
        raise ValueError(problem)


def unique_fields(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f'duplicate JSON key {key}')
        result[key] = value
    return result


def catalog(archive, folder):
    data = {}
    for path in sorted((archive / folder).glob('*.json')):
        issue = digits(path.stem, 5)
        row = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_fields)
        require(issue > AFTER and row['issue'] == issue and row['version'] == VERSION,
                f'wrong cohort, issue or version: {path.name}')
        data[issue] = row
    return data


def commit(value):
    require(isinstance(value, str) and re.fullmatch('[0-9a-f]{40}', value),
            'invalid source commit')


def checked_row(seal, outcome, draws, dates, index, checked):
    """Repeat local consistency checks. GitHub publication proof is checked at settlement."""
    i = index.get(seal['issue'])
    require(i is not None and i >= WINDOW, 'missing target or history')
    issue, actual = draws[i]
    base = draws[i-1][0]
    require(base == seal['based_on'] and base[:2] == issue[:2] and int(issue) == int(base)+1,
            'unexpected base or gap')
    require(seal['model_sha256'] == MODEL_HASH and
            seal['window_sha256'] == window_hash(draws[i-WINDOW:i]), 'model or history changed')
    require(outcome['seal_sha256'] == seal_digest(seal), 'seal changed')
    for value in (seal['main_sha'], outcome['first_commit'], outcome['source_commit']):
        commit(value)
    prepared = timestamp(seal['prepared_at'])
    published = timestamp(outcome['published_at'])
    day = date.fromisoformat(outcome['draw_date'])
    require(prepared <= published and prepared.date() == published.date() and
            dates.get(base) == seal['based_on_date'] == published.date().isoformat() and
            dates.get(issue) == day.isoformat() and published.date() < day <= checked.date(),
            'untrusted date or late publication')
    require(outcome['actual'] == actual, 'draw corrected')
    tickets = seal['tickets']
    require(set(tickets) == set(METHODS), 'missing or extra ticket')
    prizes = {k: TIERS[grade(tickets[k], actual)] for k in METHODS}
    require(outcome['prizes'] == prizes, 'recorded prizes disagree')
    return issue, actual, tickets, index[issue]


def stats(rows):
    if not rows:
        return None
    result = {}
    for key in METHODS:
        info = metrics(rows, key)
        # A missed issue must not turn lag 2 into lag 1.
        info.pop("equal_at_lag_1_to_16")
        by_position = {pos: tickets[key] for _, _, tickets, pos in rows}
        repeats = {}
        for lag in range(1, 17):
            pairs = [(s, by_position[i-lag]) for i,s in by_position.items()
                     if i-lag in by_position]
            if pairs:
                repeats[str(lag)] = dict(equal=sum(x == y for x,y in pairs), n=len(pairs))
        result[key] = dict(**info, n=len(rows), repeats_by_draw_lag=repeats,
                           vs_theory_pp=round(100*(info['wins']/len(rows)-P0/SCALE), 6))
    paired = {}
    for key in METHODS[1:]:
        counts = compare(rows, key)
        counts.pop('exact_two_sided')  # controls describe differences, no extra tests
        paired[key] = dict(n=len(rows), **counts)
    return dict(first=rows[0][0], last=rows[-1][0], methods=result, paired=paired)


def primary_result(rows, unresolved):
    if len(rows) < PRIMARY or any(k <= rows[PRIMARY-1][0] for k in unresolved):
        return None
    return fixed_look(rows)


def build(root, main_sha, archive=HERE, now=None):
    commit(main_sha)
    draws, dates, checked = snapshot(root)
    require(checked <= (now or datetime.now(CN)), 'future snapshot')
    index = {k:i for i,(k,_) in enumerate(draws)}
    seals, outcomes, excluded = [catalog(archive, k) for k in ('seals','outcomes','exclusions')]
    require(not outcomes.keys() - seals.keys(), 'outcome without seal')
    require(not outcomes.keys() & excluded.keys(), 'both scored and excluded')
    require(not outcomes.keys() - index.keys(), 'stale source or unknown draw')
    reasons = {}
    for k, row in excluded.items():
        require(k in index or k in seals, 'cannot exclude an unknown future issue')
        require(isinstance(row['reason'], str) and row['reason'].strip(), 'exclusion without reason')
        reasons[k] = row['reason']
    observed = {k for k in index if k > AFTER}
    known = set(seals) | set(excluded)
    missing = sorted(observed - known)
    ungraded = sorted((observed & seals.keys()) - outcomes.keys() - excluded.keys())
    pending = sorted(seals.keys() - observed - excluded.keys())
    for issue in pending:
        require(set(seals[issue]['tickets']) == set(METHODS), 'incomplete pending record')
        for number in seals[issue]['tickets'].values():
            digits(number)
        require(seals[issue]['based_on'] == draws[-1][0] and issue[:2] == draws[-1][0][:2]
                and int(issue) == int(draws[-1][0])+1, 'pending on stale or unknown issue')
    rows = [checked_row(seals[k], outcomes[k], draws, dates, index, checked)
            for k in sorted(outcomes)]
    n = len(rows)
    require(n+len(missing)+len(ungraded)+len(observed & excluded.keys()) == len(observed),
            'unreconciled denominator')
    # Never allow an outstanding earlier result to shift the 1,000-issue cohort.
    blocked = bool(ungraded or missing)
    primary = primary_result(rows, ungraded + missing)
    blocks = []
    for i in range(0, n, 100):
        block = rows[i:i+100]
        blocks.append(dict(first=block[0][0], last=block[-1][0], n=len(block),
                           wins={k:sum(bool(grade(t[k], a)) for _,a,t,_ in block)
                                 for k in METHODS}))
    return dict(model=VERSION, main_sha=main_sha, latest_verified=draws[-1][0],
                after_issue=AFTER, theoretical_rate=P0/SCALE,
                official_draws_in_scope=len(observed), valid=n, pending=pending,
                missing_seals=missing, awaiting_verification=ungraded, excluded=reasons,
                status="待核查" if blocked else ("暂无结果" if not rows else "已有核验结果"),
                cumulative=stats(rows), blocks_100=blocks,
                next_checkpoint=next((k for k in LOOKS if k>n), None), primary=primary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, help='freshly verified main snapshot')
    parser.add_argument('main_sha')
    args = parser.parse_args()
    print(json.dumps(build(args.root, args.main_sha), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
