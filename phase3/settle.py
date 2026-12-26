"""Verify one earlier seal using the first commit and two pinned main snapshots."""
import argparse
from hashlib import sha256
from datetime import date, datetime
import json
from pathlib import Path
import re

from .model import grade, TIERS, digits
from .shadow import CN, HERE, propose, read, snapshot, timestamp, window_hash


def seal_digest(record):
    """Bind all four tickets, including losing controls, to the reviewed record."""
    payload = json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return sha256(payload.encode()).hexdigest()


def verify(record, original, current, current_sha, first_sha, first_time, now):
    """Metadata and file bytes must be looked up on GitHub, not taken from user input."""
    if not all(re.fullmatch('[a-f0-9]{40}', value) for value in (current_sha, first_sha)):
        raise ValueError("invalid proof commit")
    issue = digits(record["issue"], 5)
    base = digits(record['based_on'], 5)
    prepared = timestamp(record['prepared_at'])
    published = timestamp(first_time)
    if not (prepared <= published <= now and
            published.date().isoformat() == record['based_on_date']):
        raise ValueError("late or inconsistent first commit")
    # The first main snapshot must independently reproduce the exact existing
    # record. This check never produces a replacement ticket or edits the seal.
    reason, expected = propose(original, record['main_sha'], prepared, archive=None)
    if reason != "ready" or record != expected:
        raise ValueError("original snapshot or seal mismatch")
    draws, dates, checked = snapshot(current)
    if checked > now or checked <= published:
        raise ValueError("missing or inconsistent post-draw check")
    if draws[-1][0] < issue:
        return None
    if issue not in dates or dates.get(base) != record["based_on_date"]:
        raise ValueError("unverified or revised dates")
    day = date.fromisoformat(dates[issue])
    if not published.date() < day <= checked.date():
        raise ValueError("outcome date must follow first publication day")
    index = next((i for i, (k, _) in enumerate(draws) if k == issue), 0)
    if index == 0 or draws[index-1][0] != base or window_hash(draws[:index]) != record['window_sha256']:
        raise ValueError("history correction, missing issue or gap")
    actual = draws[index][1]
    grades = {k: TIERS[grade(s, actual)] for k, s in record['tickets'].items()}
    return dict(issue=issue, version=record['version'], first_commit=first_sha,
                seal_sha256=seal_digest(record),
                published_at=published.isoformat(), source_commit=current_sha,
                draw_date=dates[issue], actual=actual, prizes=grades)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("issue")
    parser.add_argument("original", type=Path, help="main at the SHA in the seal")
    parser.add_argument("current", type=Path, help="main after the target draw")
    parser.add_argument("current_sha")
    parser.add_argument("first_sha", help="first commit on the new seal path")
    parser.add_argument("first_time", help="verified GitHub commit time with timezone")
    args = parser.parse_args()
    name = digits(args.issue, 5) + ".json"
    if any((HERE / f / name).exists() for f in ('outcomes', 'exclusions')):
        print('{"skip":"already_recorded"}')
        return
    rec = read(HERE / 'seals' / name)
    if rec['issue'] != args.issue:
        raise ValueError("path/issue mismatch")
    result = verify(rec, args.original, args.current, args.current_sha,
                    args.first_sha, args.first_time, datetime.now(CN))
    print(json.dumps(result or {"skip":"pending"}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
