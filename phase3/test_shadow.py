"""All forward-path tests after the snapshot use artificial in-memory draws."""
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from .data import ROOT, BASE
from .shadow import CN, propose


class FutureGuards(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.output = Path(self.tmp.name)
        self.now = datetime(2035, 2, 1, 17, 30, tzinfo=CN)
        self.day = self.now.date().isoformat()
        self.base, self.issue = "35016", "35017"
        self.history = [(f"{y:02d}{i:03d}", f"{y*1000+i:07d}")
                        for y in range(30, 36) for i in range(1, 201)
                        if (y,i) <= (35,16)]
        self.dates = {self.base: self.day}
        self.snapshot = (self.history, self.dates, self.now-timedelta(minutes=1))
        common = dict(issue=self.issue, sealed_at=(self.now - timedelta(minutes=2)).isoformat())
        self.ai = dict(as_of=self.base, latest=self.history[-1][1],
                       records=[dict(**common, based_on=self.base, status='pending',
                                     tickets=dict(main="0123456"))])
        self.prod = dict(records=[dict(**common, based_on_issue=self.base, status='sealed',
                                      based_on_date=self.day, tickets=[dict(number="0000000")])])

    def attempt(self, now=None):
        with patch("phase3.shadow.snapshot", return_value=self.snapshot), \
                patch("phase3.shadow.read", side_effect=[self.ai, self.prod]):
            return propose(ROOT, BASE, now or self.now, self.output)

    def test_old_pending_issue_cannot_be_retrofitted(self):
        self.assertEqual(propose(ROOT, BASE, self.now, self.output), ("waiting_for_26199", None))

    def test_create_only_and_preserve_leading_zero(self):
        reason, record = self.attempt()
        self.assertEqual(reason, "ready")
        self.assertEqual(record['tickets']['main'], "0123456")
        self.assertEqual(record['tickets']['reference'], "0000000")
        self.assertEqual(self.attempt()[1], record)
        f = self.output / "seals" / (self.issue + ".json")
        f.parent.mkdir()
        f.write_text('old record')
        self.assertEqual(self.attempt(), ("already_recorded", None))
        self.assertEqual(f.read_text(), "old record")

    def test_time_and_untrusted_date(self):
        self.assertEqual(self.attempt(self.now+timedelta(hours=7)), ("outside_window", None))
        self.assertEqual(self.attempt(self.now-timedelta(hours=1)), ("outside_window", None))
        self.dates.clear()
        self.assertEqual(self.attempt(), ("unverified_draw_date", None))

    def test_late_or_mismatched(self):
        self.prod["records"][0]["actual_digits"] = "1234567"
        self.assertEqual(self.attempt(), ("outcome_already_known", None))
        self.prod["records"][0]["issue"] = "35018"
        self.assertEqual(self.attempt(), ("waiting_for_matching_issue", None))
        self.ai["records"][0]["issue"] = "35018"
        self.assertEqual(self.attempt(), ("verify_boundary_or_gap", None))
        self.prod["records"].clear()
        self.assertEqual(self.attempt(), ("waiting_for_matching_issue", None))

    def test_bad_metadata(self):
        self.ai["records"][0]["sealed_at"] = (self.now+timedelta(minutes=1)).isoformat()
        self.assertEqual(self.attempt(), ("bad_upstream_time", None))
        self.ai['latest'] = '1111111'
        self.assertEqual(self.attempt(), ("upstream_not_ready", None))

    def settle(self, record, *, publish_delta=3, changed=False, pending=False):
        from .settle import verify
        after = self.now + timedelta(days=1)
        newer = list(self.history)
        if changed:
            newer[-10] = (newer[-10][0], '9999999')
        if not pending:
            newer.append((self.issue, '0118618'))
        observed = (newer, {**self.dates, self.issue: after.date().isoformat()}, after)
        first = (self.now+timedelta(minutes=publish_delta)).isoformat()
        with patch('phase3.settle.snapshot', return_value=observed), \
                patch('phase3.shadow.snapshot', return_value=self.snapshot), \
                patch('phase3.shadow.read', side_effect=[self.ai, self.prod]):
            return verify(record, ROOT, ROOT, 'a'*40, 'b'*40, first, after)

    def test_known_outcome_must_follow_valid_seal(self):
        record = self.attempt()[1]
        self.assertIsNone(self.settle(record, pending=True))
        settled = self.settle(record)
        self.assertEqual(settled["actual"], "0118618")
        self.assertEqual(settled["prizes"]["main"], "五等奖")
        self.assertEqual(settled["prizes"]["reference"], "未中奖")
        self.assertNotIn("actual", record)

    def test_late_commit_rescore_or_rewrite_rejected(self):
        record = self.attempt()[1]
        with self.assertRaisesRegex(ValueError, "first commit"):
            self.settle(record, publish_delta=450)
        with self.assertRaisesRegex(ValueError, "first commit"):
            self.settle(record, publish_delta=-1)
        with self.assertRaisesRegex(ValueError, "history correction"):
            self.settle(record, changed=True)
        record["tickets"]["C1"] = "0118618"
        with self.assertRaisesRegex(ValueError, "seal mismatch"):
            self.settle(record)
