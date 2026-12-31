import csv, json, math, argparse
from pathlib import Path
from datetime import datetime, timezone

ROOT=Path(__file__).resolve().parent
HISTORY=ROOT/'history.csv'
LEDGER=ROOT/'prediction-ledger.json'

def load_history():
    with HISTORY.open(encoding='utf-8-sig',newline='') as f:
        rows=list(csv.DictReader(f))
    out=[]
    for r in rows:
        try:
            digits=[int(r[f'd{i}']) for i in range(1,8)]
            if len(r['issue'])==5 and all(0<=x<=9 for x in digits):
                out.append({'issue':r['issue'],'date':r.get('date',''),'digits':digits,'source':r.get('source','legacy')})
        except Exception: pass
    return sorted(out,key=lambda x:int(x['issue']))

def norm(a):
    s=sum(a)
    return [x/s for x in a]

def freq(hist,pos,n,half=0):
    part=hist[-min(n,len(hist)):]
    c=[1.0]*10
    for j,row in enumerate(part):
        age=len(part)-1-j
        c[row['digits'][pos]] += (0.5**(age/half)) if half else 1.0
    return norm(c)

def position_scores(hist,pos,window=60):
    arrays=[freq(hist,pos,15),freq(hist,pos,30),freq(hist,pos,window),freq(hist,pos,120),freq(hist,pos,500,35)]
    weights=[.12,.32,.28,.12,.16]
    return norm([sum(a[d]*weights[i] for i,a in enumerate(arrays)) for d in range(10)])

def make_tickets(hist,count=5,window=60):
    top=[]
    for p in range(7):
        scores=position_scores(hist,p,window)
        top.append([(d,scores[d]) for d in sorted(range(10),key=lambda d:(-scores[d],d))[:6]])
    pool=[]
    def visit(p,number,logscore):
        if p==7:
            pool.append((number,logscore)); return
        for d,prob in top[p]:
            visit(p+1,number+str(d),logscore+math.log(max(prob,1e-15)))
    visit(0,'',0.0)
    pool.sort(key=lambda x:(-x[1],x[0]))
    selected=[]
    while pool and len(selected)<count:
        best_i=0; best_value=-1e99
        for i,(num,score) in enumerate(pool):
            min_dist=min((sum(a!=b for a,b in zip(num,old[0])) for old in selected),default=7)
            value=score+(min(min_dist,5)*.18 if selected else 0)
            if value>best_value: best_i,best_value=i,value
        selected.append(pool.pop(best_i))
    return [{'number':n,'ranking_score':round(s,8)} for n,s in selected]

def read_ledger():
    if LEDGER.exists():
        try: return json.loads(LEDGER.read_text(encoding='utf-8'))
        except Exception: pass
    return {'schema_version':1,'updated_at':None,'records':[]}

def write_ledger(obj):
    obj['updated_at']=datetime.now(timezone.utc).isoformat()
    tmp=LEDGER.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    tmp.replace(LEDGER)

def next_draw_date(date_text):
    """Return the next Jiangsu 7-number draw date."""
    date = datetime.strptime(date_text, '%Y-%m-%d').date()
    # Jiangsu 7-number draws are on Sunday, Tuesday, Thursday and Friday.
    draw_days = {0, 2, 4, 5}  # Python weekday: Monday=0
    for offset in range(1, 8):
        candidate = date.fromordinal(date.toordinal() + offset)
        if candidate.weekday() in draw_days:
            return candidate
    raise RuntimeError('Unable to determine next draw date')

def next_issue(latest):
    next_date = next_draw_date(latest['date'])
    issue_year = 2000 + int(str(latest['issue'])[:2])
    if next_date.year != issue_year:
        return f"{next_date.year % 100:02d}001"
    return f"{int(latest['issue'])+1:05d}"

def seal():
    hist=load_history()
    if len(hist)<500: raise SystemExit('Not enough verified history to seal predictions')
    ledger=read_ledger()
    latest=hist[-1]
    target=next_issue(latest)
    existing={r['issue'] for r in ledger['records']}
    if target not in existing:
        ledger['records'].append({
            'issue':target,'sealed_at':datetime.now(timezone.utc).isoformat(),
            'based_on_issue':latest['issue'],'based_on_date':latest['date'],
            'model':'final-blended-frequency-v1','window':60,'status':'sealed',
            'tickets':make_tickets(hist,5,60),'actual_digits':None,'checked_at':None
        })
    write_ledger(ledger)
    print(json.dumps({'action':'seal','latest_issue':latest['issue'],'target_issue':target,'new_record':target not in existing},ensure_ascii=False))

def reconcile():
    hist=load_history(); by_issue={r['issue']:r for r in hist}
    ledger=read_ledger(); changed=0
    for rec in ledger['records']:
        actual=by_issue.get(rec['issue'])
        if actual and rec.get('status')!='registered':
            rec['actual_digits']=''.join(map(str,actual['digits']))
            rec['actual_date']=actual['date']
            rec['source']=actual['source']
            rec['checked_at']=datetime.now(timezone.utc).isoformat()
            for ticket in rec.get('tickets',[]):
                ticket['hits']=sum(int(a)==b for a,b in zip(ticket['number'],actual['digits']))
            rec['best_hits']=max((t.get('hits',0) for t in rec.get('tickets',[])),default=0)
            rec['status']='registered'
            changed+=1
    write_ledger(ledger)
    print(json.dumps({'action':'reconcile','registered':changed,'total_records':len(ledger['records'])},ensure_ascii=False))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['seal','reconcile'])
    a=p.parse_args()
    seal() if a.action=='seal' else reconcile()
