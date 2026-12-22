"""Freeze a reference run once, then append only a genuine next-issue trial."""
from copy import deepcopy
from datetime import date, datetime, timedelta
import re
import sys

from .state import ARCHIVE, LEDGER, CN, source, read, write


def issue_after(row):
    # The year boundary is provisional. Only an exact published issue is graded.
    day = date.fromisoformat(row['date'])
    next_day = day + timedelta(days=1)
    while next_day.weekday() not in (1, 3, 4, 6):
        next_day += timedelta(days=1)
    if next_day.year > day.year:
        return f"{next_day.year % 100:02d}001"
    return f"{int(row['issue']) + 1:05d}"


def in_window(row, now):
    if not row['trusted']:
        return False
    base = date.fromisoformat(row['date'])
    local = now.astimezone(CN)
    # Conservative cutoff. Do not use an estimated draw time for late backfills.
    return (base == local.date() or
            (local.date() == base + timedelta(days=1) and local.hour < 10))


def advance(rows, archive, ledger, predict, clock=lambda: datetime.now(CN)):
    if ledger['version'] != archive['version']:
        raise ValueError("Model version does not match archive")
    current = rows[-1]
    if current['issue'] < ledger['as_of']:
        raise ValueError("History went backwards")
    if current['issue'] == ledger['as_of']:
        return ledger
    out = deepcopy(ledger)
    by_issue = {r['issue']:r for r in rows}
    now = clock()
    seen = set()
    for rec in out['records']:
        key = rec['issue']
        if key in seen:
            raise ValueError("Duplicate trial")
        seen.add(key)
        if rec['status'] == 'scored':
            if key not in by_issue or rec['actual'] != by_issue[key]['number']:
                raise ValueError("Published draw was corrected, review before resuming")
            continue
        if rec['status'] != 'pending' or key > current['issue']:
            continue
        observed = by_issue.get(key)
        seal = datetime.fromisoformat(rec['sealed_at'])
        base = by_issue.get(rec['based_on'])
        if (not observed or not observed['trusted'] or not base or
            not in_window(base, seal) or rec['based_on'] >= key or
            observed['date'] <= base['date'] or seal.astimezone(CN).date().isoformat() > observed['date']
            or (seal.astimezone(CN).date().isoformat() == observed['date'] and seal.astimezone(CN).hour >= 10)):
            rec['status'] = 'excluded'
            continue
        num = observed['number']
        rec.update(status='scored', actual=num, checked_at=now.isoformat(timespec='seconds'),
                   hits={k:sum(a==b for a,b in zip(s,num)) for k,s in rec['tickets'].items()})
    out['as_of'] = current['issue']
    out['latest'] = current['number']
    out['state'] = 'paused'
    if in_window(current, now):
        target = issue_after(current)
        if target not in seen:
            trial = predict(rows, archive, out, target)
            tickets = trial['tickets']
            if (set(tickets) != set(archive['keys']) or
                    not all(re.fullmatch('[0-9]{7}', v) for v in tickets.values()) or
                    not re.fullmatch('[012]{7}', trial['source']) or
                    trial['trained_through'] > current['issue']):
                raise ValueError("Invalid experiment output")
            seal = clock()
            if in_window(current, seal):
                out['records'].append(dict(issue=target, based_on=current['issue'],
                    sealed_at=seal.isoformat(timespec='seconds'), status='pending', **trial))
                out['state'] = 'sealed'
    return out


def main():
    rows = source()
    if sys.argv[1:] == ['init']:
        if ARCHIVE.exists() or LEDGER.exists():
            raise SystemExit("Refusing to replace an existing experiment")
        from .model import backtest
        write(ARCHIVE, backtest(rows))
    elif sys.argv[1:]:
        raise SystemExit("Use python -m lab_tools.run [init]")
    archive = read(ARCHIVE)
    ledger = read(LEDGER) if LEDGER.exists() else dict(version=archive['version'],as_of='',records=[])
    if ledger['as_of'] == rows[-1]['issue']:
        print('No new verified draw. Existing seal unchanged.')
        return
    from .model import VERSION, forecast
    if archive['version'] != VERSION:
        raise ValueError("Cannot change the model during an active trial")
    updated = advance(rows, archive, ledger, forecast)
    write(LEDGER, updated)
    print('Research only', updated['as_of'], updated['state'])

if __name__ == '__main__':
    main()
