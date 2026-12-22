"""Shared safe input and clock handling. No model imports for the no-op path."""
import csv
import json
import re
from datetime import timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'ai-lab'
ARCHIVE = SITE / 'backtest.json'
LEDGER = SITE / 'ledger.json'
CN = timezone(timedelta(hours=8))

def source(root=ROOT):
    with (root/'history.csv').open(encoding="utf-8-sig", newline="") as stream:
        rows = [dict(issue=r['issue'], date=r['date'], trusted=r['date_source']=='official',
                     number=''.join(r['d'+str(i)] for i in range(1,8)))
                for r in csv.DictReader(stream) if r['source']=='official']
    status = json.loads((root/'data-status.json').read_text())
    if (len(rows)<3500 or status['official_count']!=len(rows)
            or status['official_last']!=rows[-1]['issue']):
        raise ValueError("Stale or incomplete source")
    prev = ''
    for row in rows:
        if (not re.fullmatch('[0-9]{5}', row['issue']) or row['issue']<=prev
                or not re.fullmatch('[0-9]{7}', row['number'])):
            raise ValueError("Invalid draw or issue sequence")
        prev = row['issue']
    return rows

def write(path, obj):
    tmp = path.with_suffix('.new')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',',':'), allow_nan=False)+'\n')
    tmp.replace(path)

def read(path):
    return json.loads(path.read_text(encoding='utf-8'))

if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['needs-update']:
        rows = source()
        print('yes' if read(LEDGER)['as_of'] != rows[-1]['issue'] else 'no')
