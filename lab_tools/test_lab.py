from datetime import datetime
import unittest
from .state import source, read, ARCHIVE, LEDGER, CN
from .run import advance, issue_after


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.archive = read(ARCHIVE)
        self.ledger = read(LEDGER)
        self.rows = source()

    def test_snapshot(self):
        a = self.archive
        rows = {r['issue']:r['number'] for r in self.rows}
        self.assertEqual(len(a['samples']),1000)
        self.assertEqual(sorted(set(r[0] for r in a['samples'])), [r[0] for r in a['samples']])
        self.assertEqual(a['samples'][-1][0], a['through'])
        for sample in a['samples']:
            self.assertEqual(rows[sample[0]],sample[1])
            self.verify(dict(zip(a['fields'],sample)), sample[-1])
        records = self.ledger['records']
        self.assertEqual(len(set(r['issue'] for r in records)),len(records))
        for rec in records:
            self.assertGreater(rec['issue'],rec['based_on'])
            self.assertLessEqual(rec['trained_through'],rec['based_on'])
            self.verify(rec['tickets'],rec['source'])
            if rec['status']=='scored':
                self.assertEqual(rows[rec['issue']],rec['actual'])
                for model, ticket in rec['tickets'].items():
                    self.assertEqual(rec['hits'][model], sum(x==y for x,y in zip(ticket,rec['actual'])))
        self.assertLessEqual(sum(r['status']=='pending' for r in records),1)

    def verify(self,tickets,chosen):
        keys = self.archive['keys']
        for name in keys:
            self.assertRegex(tickets[name],r'^[0-9]{7}$')
        self.assertRegex(chosen,r'^[012]{7}$')
        self.assertEqual(tickets['main'],''.join(tickets[keys[int(m)+1]][p] for p,m in enumerate(chosen)))

    def test_seal_future_score_and_idempotence(self):
        a = self.archive
        empty = dict(version=a['version'],as_of='',records=[])
        def fake(rows,archive,ledger,target):
            return dict(trained_through=rows[-1]['issue'],source='0000000',
                        tickets={k:'0123456' for k in a['keys']})
        rows = [dict(issue='26001',date='2026-01-01',trusted=True,number='7777777')]
        def now(d):
            return lambda: datetime(2026,1,d,21,tzinfo=CN)
        first = advance(rows,a,empty,fake,now(1))
        self.assertEqual(first['records'][0]['issue'],'26002')
        self.assertNotIn('actual',first['records'][0])
        self.assertEqual(advance(rows,a,first,None,now(2)),first)
        self.assertEqual(empty['records'],[])
        rows.append(dict(issue='26002',date='2026-01-02',trusted=True,number='0100000'))
        second = advance(rows,a,first,fake,now(2))
        self.assertEqual(second['records'][0]['tickets'],first['records'][0]['tickets'])
        self.assertEqual(second['records'][0]['hits']['main'],2)
        self.assertEqual(second['records'][1]['issue'],'26003')
        self.assertEqual(advance(rows,a,second,None,now(2)),second)
        self.assertEqual(advance(rows,a,empty,None,now(5))['records'],[])
        # A missed draw cannot be added as a retroactive prediction.
        rows.append(dict(issue='26004',date='2026-01-06',trusted=True,number='1234567'))
        third = advance(rows,a,second,fake,now(6))
        self.assertEqual([r['status'] for r in third['records']],['scored','excluded','pending'])
        self.assertEqual(third['records'][-1]['issue'],'26005')
        with self.assertRaises(ValueError):
            advance(rows[:2],a,third,None,now(6))
        self.assertEqual(issue_after(dict(issue='26201',date='2026-12-31')), '27001')

    def test_model_has_no_lookahead(self):
        import numpy as np
        from .model import make_inputs, forecast
        data = np.array([list(map(int,r['number'])) for r in self.rows[-520:]])
        x, t = make_inputs(data)
        data[510:] = (data[510:]+1)%10
        x2, t2 = make_inputs(data)
        self.assertTrue(np.array_equal(x[:11],x2[:11]))
        self.assertTrue(np.array_equal(t[:11],t2[:11]))
        trial = self.ledger['records'][0]
        before = [r for r in self.rows if r['issue'] <= trial['based_on']]
        fresh = forecast(before,self.archive,dict(records=[]),trial['issue'])
        self.assertEqual(fresh['tickets'],trial['tickets'])


if __name__=='__main__':
    unittest.main()
