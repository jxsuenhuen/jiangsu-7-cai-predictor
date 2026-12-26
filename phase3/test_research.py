import json
from itertools import product
import random
import unittest
from unittest.mock import patch

from .controls import solve
from .data import frozen
from .model import grade, forecast, pairs, pool, coverage
from .replay import replay
from .report import theory, wilson, exact_p, OUTPUT


class PrizeCheck(unittest.TestCase):
    def test_all_masks(self):
        for bits in product("10", repeat=7):
            mask = "".join(bits)
            expected = next((k for k in range(7, 1, -1) if '1'*k in mask), 0)
            self.assertEqual(grade(mask, "1111111"), expected)
        counts = theory()
        self.assertEqual(sum(counts.values()), 10_000_000)
        self.assertEqual(10_000_000 - counts["未中奖"], 544_870)

    def test_examples(self):
        self.assertEqual(grade("0293010", "0118618"), 0)
        self.assertEqual(grade("9277074", "0118618"), 0)
        self.assertEqual(grade("7299628", "9744622"), 2)
        self.assertEqual(grade("3212494", "9382490"), 3)
        self.assertEqual(grade("0110033", "0114433"), 3)
        self.assertEqual(grade("0000000", "0000000"), 7)
        for x in (118618, "118618", "x118618", " 118618", "０118618"):
            with self.assertRaises(ValueError):
                grade(x, "0118618")

    def test_pair_union(self):
        # A 7/7 forecast matches six pairs, yet counts as one winning issue.
        window = ["0101010"] + ["0000000"]*999
        self.assertEqual(coverage(pairs(window), "0101010").bit_count(), 1)


class ModelCheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.draws, cls.archive = frozen()

    def test_independent_rank(self):
        for t in (1000, 1981, 4081, 4792):
            issue = self.draws[t][0]
            history = [n for _, n in self.draws[t-1000:t]]
            options = pool(issue)
            self.assertEqual(len(set(options)), 64)
            # Compare literal substrings, without reusing grade or bitsets.
            def wins(s, group):
                return sum(any(s[k:k+2] == n[k:k+2] for k in range(6)) for n in group)
            def rank(s):
                a, b = wins(s, history[600:800]), wins(s, history[800:])
                return min(a, b), a + b
            ordered = sorted(options, key=lambda s: wins(s, history[:600]), reverse=True)
            selected = max(ordered[:8], key=rank)
            self.assertEqual(forecast(issue, self.draws[:t]), (selected, options[0]))

    def test_excludes_target_and_future(self):
        issue = self.draws[1000][0]
        before = forecast(issue, self.draws[:1000])
        self.assertEqual(before, ("9087169", "8724510"))
        with self.assertRaises(ValueError):
            forecast(issue, self.draws[:999])
        with self.assertRaises(ValueError):
            forecast(issue, self.draws[:1001])
        with self.assertRaises(ValueError):
            forecast(issue, self.draws[:1002])
        altered = self.draws[:1000] + [(k, "0000000") for k, _ in self.draws[1000:]]
        with patch("phase3.replay.frozen", return_value=(altered, {})):
            k, actual, tickets, _ = next(replay())
        self.assertEqual((k,actual), (issue, "0000000"))
        self.assertEqual((tickets["C1"], tickets["pool_first"]), before)

    def test_small_exhaustive_controls(self):
        rng = random.Random(501)
        for length in (3, 4):
            table = [[rng.getrandbits(16) & rng.getrandbits(16) for _ in range(100)]
                     for _ in range(length-1)]
            candidates = ["".join(x) for x in product("0123456789", repeat=length)]
            for prev in ((), (candidates[0], candidates[1], candidates[-1])):
                def count(s):
                    if any(sum(a == b for a,b in zip(s,old)) > 2 for old in prev):
                        return -1
                    bits = 0
                    for i in range(length-1):
                        bits |= table[i][int(s[i:i+2])]
                    return bits.bit_count()
                top = max(candidates, key=count)
                self.assertEqual(solve(table, prev), (top, count(top)))

    def test_report(self):
        self.assertEqual(exact_p(56, 56), 1)
        self.assertEqual(exact_p(0, 0), 1)
        self.assertEqual(exact_p(0, 5), 0.0625)
        self.assertEqual(wilson(219, 3793), [0.05075278, 0.06561801])
        result = json.loads(OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(result["replay_sha256"],
                         "399ed2c41091e6359f72659c7e02b8e00ff8f6848dc8f18fa072828091c15c2a")
        for section in result['sections'].values():
            n = section["n"]
            for name, model in section["methods"].items():
                self.assertEqual(sum(model["tiers"].values()), n)
                self.assertEqual(n-model["tiers"]["未中奖"], model["wins"])
                if name != 'C1':
                    p = section["paired"][name]
                    self.assertEqual(p["both"] + p["only_other"], model["wins"])
                    self.assertEqual(p["both"] + p["only_C1"], section["methods"]["C1"]["wins"])
                    self.assertEqual(p["neither"] + p["only_other"] + p["both"] + p["only_C1"], n)
        recent = result["sections"]["recent900"]["methods"]
        self.assertEqual(recent["B"]["equal_at_lag_1_to_16"][3], 743)
        self.assertEqual(recent["C1"]["distinct"], 900)
