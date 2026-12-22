"""Time-ordered, one-ticket experiment. Input row t uses results strictly before t."""
import random

import numpy as np
import lightgbm as lgb
import xgboost as xgb
from scipy.stats import binomtest, chisquare

VERSION = "JS7-01"
TEST, LOOKBACK, BLOCK, TRAIN = 1000, 100, 50, 1800
MODELS = ("xgb", "lgb", "transition")
KEYS = ("main", *MODELS, "reference", "random")
HISTORY = 500


def make_inputs(y):
    """y is (n,7). Append a feature row for n, the first unknown result."""
    n = len(y)
    pos = np.arange(7)
    one = np.eye(10, dtype=np.float32)[y]
    prefix = np.concatenate([np.zeros((1, 7, 10), np.float32), one.cumsum(axis=0)])
    t = np.arange(HISTORY, n + 1)
    own = [one[t - lag] for lag in (1, 2, 3, 4, 8)]
    own.extend(prefix[t] - prefix[t - win] for win in (15, 45, 120))
    gaps = np.zeros((len(t), 7, 10), np.float32)
    transition = np.zeros_like(gaps)
    last = np.full((7, 10), -HISTORY, int)
    counts = np.zeros((7, 10, 10), np.int32)
    for j in range(n):
        if j:
            counts[pos, y[j-1], y[j]] += 1
        if j >= HISTORY:
            counts[pos, y[j-HISTORY], y[j-HISTORY+1]] -= 1
        last[pos, y[j]] = j
        if j+1 >= HISTORY:
            k = j+1-HISTORY
            gaps[k] = np.minimum(j-last, 120)
            transition[k] = counts[pos, y[j]]
    # A position also sees the previous draw's across-position counts.
    prev = one[t-1].sum(axis=1)
    features = np.concatenate(own + [gaps, transition, np.broadcast_to(prev[:, None, :], gaps.shape)], axis=2)
    return features, transition.argmax(axis=2)


def predict_block(x, y, start, end):
    """Train 14 independent classifiers. Only labels before start enter training."""
    if start < HISTORY+TRAIN or end <= start or end > len(y)+1:
        raise ValueError("Invalid forecast block")
    i, j = start-HISTORY, end-HISTORY
    out = np.empty((end-start, 2, 7), int)
    for p in range(7):
        train_x = np.ascontiguousarray(x[i-TRAIN:i, p])
        train_y = y[start-TRAIN:start, p].copy()
        test_x = np.ascontiguousarray(x[i:j, p])
        booster = xgb.train(dict(objective="multi:softprob", num_class=10, max_depth=3,
            min_child_weight=10, eta=.08, reg_lambda=4., tree_method="hist", max_bin=32,
            seed=72+p, nthread=1), xgb.DMatrix(train_x, label=train_y, nthread=1),
            num_boost_round=12)
        out[:, 0, p] = booster.inplace_predict(test_x).argmax(axis=1)
        light = lgb.train(dict(objective="multiclass", num_class=10, num_leaves=7, max_bin=32,
            min_data_in_leaf=50, learning_rate=.065, lambda_l2=3., seed=72+p,
            num_threads=1, deterministic=True, force_col_wise=True, verbosity=-1),
            lgb.Dataset(train_x, label=train_y), num_boost_round=14)
        out[:, 1, p] = light.predict(test_x, num_threads=1).argmax(axis=1)
    return out


def reference(y, t):
    """First ticket of the existing blended-frequency benchmark."""
    freq = np.zeros((7, 10))
    for w, weight in ((15,.12), (30,.32), (60,.28), (120,.12), (500,.16)):
        a = np.arange(w-1, -1, -1)
        values = .5**(a/35) if w == 500 else np.ones(w)
        c = np.ones((7, 10))
        np.add.at(c, (np.arange(7), y[t-w:t]), values[:,None])
        freq += weight * c / c.sum(axis=1, keepdims=True)
    return freq.argmax(axis=1)


def digits(a):
    return ''.join(str(int(v)) for v in a)


def pick(candidates, prior_correct, issue, ref):
    """Per-position winner of the preceding 100 out-of-training predictions."""
    if len(prior_correct) != LOOKBACK:
        raise ValueError("Need a complete prequential comparison window")
    wins = np.sum(prior_correct, axis=0)
    winner = wins.argmax(axis=0)
    selected = candidates[winner, np.arange(7)]
    r = random.Random(VERSION + '/' + issue)
    draws = [selected, *candidates, ref, [r.randrange(10) for _ in range(7)]]
    return dict(zip(KEYS, map(digits, draws))), digits(winner)


def accuracy(candidates, observed):
    return np.asarray([[int(v) for v in candidates[key]] for key in MODELS]) == np.array(list(map(int, observed)))


def diagnostics(y):
    """Exploratory checks only. Correct across all 7*(1+16) tests."""
    freq, cycles = [], []
    m = 7*17
    for p in range(7):
        col = y[:,p]
        counts = np.bincount(col, minlength=10)
        freq.append(dict(position=p+1, counts=counts.tolist(),
                         adjusted=min(1., float(chisquare(counts).pvalue)*m)))
        for lag in range(1,17):
            k = int(np.count_nonzero(col[lag:] == col[:-lag]))
            n = len(col)-lag
            cycles.append(dict(position=p+1, lag=lag, repeats=k, total=n,
                          adjusted=min(1., float(binomtest(k,n,.1).pvalue)*m)))
    return dict(n=len(y), tests=m, frequency=freq, cycles=cycles)


def backtest(rows):
    y = np.array([list(map(int, r['number'])) for r in rows])
    x, transitions = make_inputs(y)
    first = len(y)-TEST-LOOKBACK
    prior, samples = [], []
    for start in range(first, len(y), BLOCK):
        print("Training through", rows[start-1]['issue'], flush=True)
        end = min(start+BLOCK, len(y))
        preds = predict_block(x, y, start, end)
        for t in range(start, end):
            candidates = np.vstack([preds[t-start], transitions[t-HISTORY]])
            if len(prior) >= LOOKBACK:
                r = rows[t]
                nums, source = pick(candidates, prior[-LOOKBACK:], r['issue'], reference(y,t))
                samples.append([r['issue'], r['number'], *nums.values(), source])
            prior.append(candidates == y[t])
    return dict(version=VERSION, through=rows[-1]['issue'], count=len(y), keys=list(KEYS),
                fields=['issue','actual',*KEYS,'source'], samples=samples,
                diagnostic=diagnostics(y), training=TRAIN, window=LOOKBACK, block=BLOCK)


def forecast(rows, archive, ledger, issue):
    """Predict only the unseen next row. Never synthesize missed blind trials."""
    y = np.array([list(map(int, r['number'])) for r in rows])
    x, transitions = make_inputs(y)
    n = len(y)
    anchor = next(i for i, r in enumerate(rows) if r['issue'] == archive['through'])+1
    start = anchor + ((n-anchor)//BLOCK)*BLOCK
    preds = predict_block(x, y, start, n+1)[-1]
    candidates = np.vstack([preds, transitions[-1]])
    prior = []
    for sample in archive['samples'][-LOOKBACK:]:
        r = dict(zip(archive['fields'], sample))
        prior.append(accuracy(r, r['actual']))
    for rec in ledger['records']:
        if rec.get('actual') and rec['status']=='scored':
            prior.append(accuracy(rec['tickets'], rec['actual']))
    nums, source = pick(candidates, prior[-LOOKBACK:], issue, reference(y,n))
    return dict(tickets=nums, source=source, trained_through=rows[start-1]['issue'])
