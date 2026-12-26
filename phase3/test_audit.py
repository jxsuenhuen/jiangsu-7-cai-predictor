import json
import unittest

from auto_prediction import make_tickets
from .audit import OUT, production_first, summary
from .data import frozen
from .report import OUTPUT


class AuditChecks(unittest.TestCase):
    def test_archive_and_weighting(self):
        stats = json.loads(OUT.read_text())["sections"]
        report = json.loads(OUTPUT.read_text())["sections"]
        for k in ["all", "earlier", "common1000", "recent900"]:
            self.assertEqual(stats[k]["wins"], report[k]["methods"]["C1"]["wins"])
            self.assertEqual(stats[k]["n"], report[k]["n"])
        for k in ["common1000", "recent900"]:
            self.assertEqual(stats[k]["mismatch_issues"], [])
            self.assertEqual(stats[k]["production_formula_wins"],
                             report[k]["methods"]["reference"]["wins"])
        two = summary([dict(issue="10000", c1=1, pool_hits=64),
                       dict(issue="10001", c1=0, pool_hits=0)])
        self.assertEqual(two['n'], 2)
        self.assertEqual(two['within_pool_rate'], .5)

    def test_actual_generator(self):
        draws, _ = frozen()
        for t in (3793, 3893, 4293, 4792):
            past = [dict(digits=list(map(int, n))) for _, n in draws[t-500:t]]
            self.assertEqual(production_first(past), make_tickets(past, 1)[0]["number"])
