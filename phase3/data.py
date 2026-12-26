"""Read the frozen baseline inputs, never silently replace or repair them."""
import csv
import json
from hashlib import sha256
from pathlib import Path

from .model import digits

ROOT = Path(__file__).resolve().parents[1]
END = '26196'
BASE = 'c6faf582f618eebdcab3b860ad46accb9ddf2ec7'


def history(root=ROOT, through=END):
    with (root / 'history.csv').open(encoding='utf-8-sig', newline='') as f:
        rows = [r for r in csv.DictReader(f) if r['source'] == 'official'
                and (through is None or r['issue'] <= through)]
    draws = [(digits(r['issue'], 5), digits(''.join(r[f'd{j}'] for j in range(1, 8))))
             for r in rows]
    for (a, _), (b, _) in zip(draws, draws[1:]):
        if not (a < b and ((a[:2] == b[:2] and int(a)+1 == int(b)) or
                           (int(a[:2])+1 == int(b[:2]) and b[2:] == '001'))):
            raise ValueError(f"gap, duplicate or bad order {a} {b}")
    return draws


def frozen():
    draws = history()
    book_text = (ROOT / 'ai-lab' / 'backtest.json').read_text(encoding='utf-8')
    body = ''.join(f'{i},{n}\n' for i, n in draws)
    if sha256(body.encode()).hexdigest() != '38614b95bf49be29f243d7466dd20d70b3e1caaf26ce5f6c98ad17e89b9822ae':
        raise ValueError('changed historical numbers')
    if sha256(book_text.encode()).hexdigest() != '88096e19ce947323fbe4183e3966219820f91dfc4e619bfa8c974536662b5f10':
        raise ValueError('changed archive')
    book = json.loads(book_text)
    if len(draws) != 4793 or draws[-1][0] != END or book['through'] != END:
        raise ValueError("check the original snapshot")
    rows = [dict(zip(book['fields'], row, strict=True)) for row in book['samples']]
    if [(r['issue'], r['actual']) for r in rows] != draws[-1000:]:
        raise ValueError("archive and draw records disagree")
    return draws, {r['issue']: {k: digits(r[k]) for k in ('reference', 'main', 'random')}
                   for r in rows}
