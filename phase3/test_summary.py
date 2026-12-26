"""Synthetic fixtures exercise the report without writing any research records."""
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from .benchmarks import critical, distribution, fixed_look, main_test, plan
from .data import ROOT
from .model import grade, TIERS, VERSION
from .settle import seal_digest
from .shadow import CN, HERE, MODEL_HASH, window_hash
from .summary import build, primary_result


class Thresholds(unittest.TestCase):
    def test_design_and_boundary(self):
        self.assertEqual(json.loads((HERE/'benchmarks.json').read_text()), plan())
        self.assertEqual(distribution(2, 500000)[0], [250000000000,500000000000,250000000000])
        self.assertEqual(critical(), 68)
        self.assertFalse(main_test(67)['crosses_threshold'])
        self.assertTrue(main_test(68)['crosses_threshold'])
        self.assertAlmostEqual(float(main_test(67)['p_greater']), .0504517462464033, places=12)
        self.assertAlmostEqual(float(main_test(68)['p_greater']), .0382840216128923, places=12)

    def test_first_thousand_only(self):
        def row(i):
            return (str(i), '0000000', {'C1':'0000000' if i < 67 else '1111111'}, i)
        cohort = [row(i) for i in range(1000)]
        self.assertIsNone(fixed_look(cohort[:-1]))
        first = fixed_look(cohort)
        self.assertEqual(first['wins'], 67)
        self.assertEqual(fixed_look(cohort + [row(0)]*10), first)
        self.assertIsNone(primary_result(cohort, ["024"]))
        self.assertEqual(primary_result(cohort, ["9999"]), first)


class ForwardSummary(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.enterContext(patch('phase3.summary.AFTER', '35016'))
        self.before = [(f'{y:02d}{i:03d}', f'{y*1000+i:07d}')
                       for y in range(30,36) for i in range(1,201) if (y,i) <= (35,16)]
        self.draws = self.before + [('35017','0118618'), ('35018','1111111'), ('35019','0118618')]
        self.day = date(2035,2,1)
        self.dates = {k:(self.day+timedelta(days=j)).isoformat()
                      for j,(k,_) in enumerate(self.draws[-4:])}
        self.now = datetime(2035,2,6,tzinfo=CN)

    def put(self, folder, row):
        file = self.root / folder / (row['issue'] + '.json')
        file.parent.mkdir(exist_ok=True)
        file.write_text(json.dumps(row), encoding='utf-8')
        return file

    def record(self, k, score=True):
        i = dict((j,i) for i,(j,_) in enumerate(self.draws))[k]
        base = self.draws[i-1][0]
        actual = self.draws[i][1]
        tickets = dict(C1='0123456', pool_first='0118618', main='0293010', reference='0110033')
        day = self.dates[base]
        seal = dict(issue=k, version=VERSION, based_on=base, based_on_date=day,
                    prepared_at=day+'T16:00:00+08:00', main_sha='a'*40, model_sha256=MODEL_HASH,
                    window_sha256=window_hash(self.draws[:i]), tickets=tickets)
        self.put('seals',seal)
        result = dict(issue=k, version=VERSION, actual=actual, draw_date=self.dates[k],
                      seal_sha256=seal_digest(seal), first_commit='b'*40, source_commit='c'*40,
                      published_at=day+'T16:05:00+08:00',
                      prizes={m:TIERS[grade(s,actual)] for m,s in tickets.items()})
        if score:
            self.put('outcomes',result)
        return seal,result

    def report(self, n=3):
        data = self.draws[:len(self.before)+n], self.dates, self.now
        with patch('phase3.summary.snapshot', return_value=data):
            return build(ROOT, 'd'*40, self.root, now=self.now)

    def test_no_data_pending_then_waiting_verification(self):
        empty = self.report(0)
        self.assertEqual(empty['status'], '暂无结果')
        self.assertIsNone(empty['cumulative'])
        self.assertIsNone(empty['primary'])
        self.record('35017', score=False)
        self.assertEqual(self.report(0)['pending'], ['35017'])
        after = self.report(2)
        self.assertEqual(after['awaiting_verification'], ['35017'])
        self.assertEqual(after['missing_seals'], ['35018'])
        self.assertEqual(after['valid'], 0)

    def test_exclusions_pairing_and_true_lags(self):
        self.record('35017')
        self.put('exclusions', dict(issue='35018', version=VERSION, reason='late'))
        self.record('35019')
        report = self.report()
        self.assertEqual(report['official_draws_in_scope'], 3)
        self.assertEqual(report['valid'], 2)
        self.assertEqual(report['excluded'], {'35018':'late'})
        info = report['cumulative']
        self.assertEqual(info['methods']['C1']['tiers']['五等奖'],2)
        self.assertEqual(info['methods']['main']['wins'],0)
        self.assertEqual(info['methods']['pool_first']['tiers']['特等奖'],2)
        self.assertEqual(info['paired']['main']['only_C1'], 2)
        self.assertEqual(info['paired']['reference']['both'], 2)
        self.assertEqual(info['methods']['C1']['repeats_by_draw_lag'], {'2':dict(equal=1,n=1)})
        self.assertEqual(report['blocks_100'][0]['n'], 2)
        self.assertEqual(report['next_checkpoint'], 30)
        self.assertIsNone(report['primary'])

    def test_actual_miss_and_win_both_in_denominator(self):
        self.record('35017')
        self.record('35018')
        info = self.report(2)['cumulative']
        self.assertEqual(info['methods']['C1']['rate'], .5)
        self.assertEqual(info['methods']['C1']['tiers']['未中奖'], 1)

    def test_unsealed_outcome_and_exclusion_conflict(self):
        self.record('35017')
        (self.root/'seals/35017.json').unlink()
        with self.assertRaisesRegex(ValueError, 'without seal'):
            self.report()
        self.record('35017')
        self.put('exclusions', dict(issue='35017', version=VERSION, reason='late'))
        with self.assertRaisesRegex(ValueError, 'both scored'):
            self.report()

    def test_tampering_or_timestamps_block_publication(self):
        seal, result = self.record('35017')
        seal['tickets']['main'] = '0293011'  # same grade, altered ticket
        self.put('seals', seal)
        with self.assertRaisesRegex(ValueError,'seal changed'):
            self.report()
        seal, result = self.record('35017')
        result['published_at'] = self.dates['35017']+'T00:01:00+08:00'
        self.put('outcomes',result)
        with self.assertRaisesRegex(ValueError,'late publication'):
            self.report()
        _, result = self.record('35017')
        result['prizes']['main'] = '五等奖'
        self.put('outcomes',result)
        with self.assertRaisesRegex(ValueError,'prizes disagree'):
            self.report()

    def test_revised_draw_or_history(self):
        self.record('35017')
        self.draws[-3] = ('35017','0000000')
        with self.assertRaisesRegex(ValueError, 'draw corrected'):
            self.report()
        self.draws[-8] = (self.draws[-8][0], '0000000')
        with self.assertRaisesRegex(ValueError, 'history changed'):
            self.report()

    def test_duplicate_json_keys_old_issues_and_wrong_version(self):
        f = self.put('exclusions',dict(issue='35017', version='old', reason='bad date'))
        with self.assertRaisesRegex(ValueError,'wrong cohort'):
            self.report()
        f.write_text('{"issue":"35017","issue":"35017"}')
        with self.assertRaisesRegex(ValueError,'duplicate JSON key'):
            self.report()
        f.unlink()
        self.put('exclusions',dict(issue='35016', version=VERSION, reason='late'))
        with self.assertRaisesRegex(ValueError,'wrong cohort'):
            self.report()

    def test_whole_flow_using_two_separate_synthetic_snapshots(self):
        import csv
        from .shadow import propose
        from .settle import verify

        def write_snapshot(folder, n, time):
            data = self.draws[:len(self.before)+n]
            folder.mkdir()
            with (folder/'history.csv').open('w', newline='') as file:
                writer = csv.writer(file)
                writer.writerow(['issue','date',*(f'd{i}' for i in range(1,8)),'source','date_source'])
                for k,s in data:
                    writer.writerow([k,self.dates.get(k,''),*s,'official',
                                     'official' if k in self.dates else 'legacy'])
            meta = dict(official_first=data[0][0], official_last=data[-1][0],
                        official_count=len(data), checked_at=time)
            (folder/'data-status.json').write_text(json.dumps(meta))

        original = self.root / 'old'
        current = self.root / 'new'
        write_snapshot(original,0,'2035-02-01T15:00:00+08:00')
        write_snapshot(current,1,'2035-02-02T15:00:00+08:00')
        (original/'ai-lab').mkdir()
        common = dict(issue='35017', sealed_at='2035-02-01T15:01:00+08:00')
        ai = dict(as_of='35016', latest=self.before[-1][1],
                  records=[dict(**common, status='pending', based_on='35016',
                                tickets=dict(main='0293010'))])
        prod = dict(records=[dict(**common, status='sealed', based_on_issue='35016',
                                  based_on_date='2035-02-01', tickets=[dict(number='0123456')])])
        (original/'ai-lab'/'ledger.json').write_text(json.dumps(ai))
        (original/'prediction-ledger.json').write_text(json.dumps(prod))
        now = datetime(2035,2,1,15,2,tzinfo=CN)
        why, rec = propose(original, 'a'*40, now, self.root)
        self.assertEqual(why,'ready')
        self.put('seals',rec)
        self.assertEqual(propose(original, 'a'*40, now, self.root), ('already_recorded',None))
        result = verify(rec, original, current, 'b'*40, 'c'*40, '2035-02-01T15:03:00+08:00', self.now)
        self.put('outcomes',result)
        report = build(current, 'b'*40, self.root, self.now)
        self.assertEqual(report['valid'],1)
        self.assertEqual(report['cumulative']['methods']['main']['wins'],0)
        self.assertEqual(report['cumulative']['methods']['reference']['tiers']['五等奖'],1)
        self.assertEqual(report['status'],'已有核验结果')
