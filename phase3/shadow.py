"""Read-only CLI for one pre-draw record. The calling job publishes on a new path."""
import argparse
import csv
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import re

from .data import history
from .model import VERSION, forecast, digits, WINDOW

CN = timezone(timedelta(hours=8))
HERE = Path(__file__).resolve().parent
MODEL_HASH = "a77cd0ff60522bdda2840e49d9a9b269176232dab4625189ad912b727dd27300"


def timestamp(value):
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("missing timezone")
    return parsed.astimezone(CN)


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def snapshot(root):
    draws = history(root, through=None)
    status = read(root / "data-status.json")
    with (root / "history.csv").open(encoding='utf-8-sig', newline='') as f:
        dates = {r['issue']: r['date'] for r in csv.DictReader(f)
                 if r['source'] == 'official' and r['date_source'] == 'official'}
    if (len(draws) < WINDOW or len(draws) != status['official_count'] or
            draws[-1][0] != status['official_last'] or draws[0][0] != status['official_first']):
        raise ValueError("history and data-status disagree")
    return draws, dates, timestamp(status['checked_at'])


def window_hash(draws):
    text = ''.join(f'{k},{n}\n' for k, n in draws[-WINDOW:])
    return sha256(text.encode()).hexdigest()


def latest_pending(book, base_key, base, status):
    rows = [r for r in book['records'] if r[base_key] == base]
    if len(rows) != 1 or rows[0]['status'] != status:
        return None
    item = rows[0]
    if sum(r['issue'] == item['issue'] for r in book['records']) != 1:
        raise ValueError("duplicate issue in live ledger")
    return item


def propose(root, main_sha, now, archive=HERE):
    """Return ('ready', immutable record) or a reason with no forecast."""
    if not re.fullmatch('[0-9a-f]{40}', main_sha):
        raise ValueError("need exact main commit SHA")
    if now.tzinfo is None:
        raise ValueError("need timezone-aware clock")
    now = now.astimezone(CN)
    draws, dates, checked = snapshot(root)
    base, actual = draws[-1]
    if base < '26199':
        return "waiting_for_26199", None
    if base not in dates:
        return "unverified_draw_date", None
    day = date.fromisoformat(dates[base])
    # Conservative bound: only seal on the calendar day of the prior result.
    if day != now.date() or checked.date() != day or checked > now:
        return "outside_window", None
    ai = read(root / "ai-lab" / "ledger.json")
    live = read(root / "prediction-ledger.json")
    if ai['as_of'] != base or ai['latest'] != actual:
        return "upstream_not_ready", None
    a = latest_pending(ai, "based_on", base, "pending")
    p = latest_pending(live, "based_on_issue", base, "sealed")
    if not a or not p or a["issue"] != p["issue"]:
        return "waiting_for_matching_issue", None
    issue = digits(a['issue'], 5)
    if (base[:2] != issue[:2] or int(issue) != int(base)+1 or
            p['based_on_date'] != day.isoformat()):
        return "verify_boundary_or_gap", None
    if a.get("actual") is not None or p.get("actual_digits") is not None:
        return "outcome_already_known", None
    if archive is not None and any((archive / folder / f"{issue}.json").exists()
           for folder in ("seals", "outcomes", "exclusions")):
        return "already_recorded", None
    for row in (a, p):
        stamp = timestamp(row['sealed_at'])
        if stamp.date() != day or stamp > now:
            return "bad_upstream_time", None
    if sha256((HERE/'model.py').read_text(encoding='utf-8').encode()).hexdigest() != MODEL_HASH:
        raise ValueError("C1 code drift")
    c1, control = forecast(issue, draws)
    tickets = dict(C1=c1, pool_first=control, main=digits(a["tickets"]["main"]),
                   reference=digits(p["tickets"][0]["number"]))
    return "ready", dict(version=VERSION, issue=issue, based_on=base,
                         based_on_date=day.isoformat(), main_sha=main_sha,
                         window_sha256=window_hash(draws), model_sha256=MODEL_HASH,
                         prepared_at=now.isoformat(), tickets=tickets)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, help="fresh, single-commit main snapshot")
    parser.add_argument('main_sha')
    args = parser.parse_args()
    reason, record = propose(args.root, args.main_sha, datetime.now(CN))
    print(json.dumps(record or {"skip": reason}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
