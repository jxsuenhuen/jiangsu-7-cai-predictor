// node --test tests/test_js7_sync.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js7-records.js');
function local() {
  const m = new Map();
  return { get length() {return m.size}, key:i=>[...m.keys()][i],
    getItem:k=>m.get(k)??null, setItem:(k,v)=>m.set(k,v), removeItem:k=>m.delete(k) };
}
function service(){
  const rows = new Map();
  return {rows, read:async()=>new Map(rows), insert:async a=>{
    for(const r of a) if(!rows.has(R.key(r))) rows.set(R.key(r),r);
  }};
}
const entry = (n='0118618',issue='26197',kind='home')=>R.normalize({issue,kind,numbers:[n]});
const yes = ()=>true;
test('江苏体彩 7 位数 · 官网期号、首位零和同位连续奖级',()=>{
  const fs = require('node:fs'), path = require('node:path');
  const csv = fs.readFileSync(path.join(__dirname,'../history.csv'),'utf8');
  const draws = new Map(csv.trim().split(/\r?\n/).slice(1).map(line=>{
    const cells=line.split(',');
    return [cells[0],cells.slice(2,9).join('')];
  }));
  assert.equal(draws.get('26195'),'9382490');
  assert.equal(draws.get('26196'),'5967970');
  assert.equal(draws.get('26197'),'0118618');
  assert.equal(R.grade('3212494',draws.get('26195')),'四等奖');
  assert.equal(R.grade('3212474',draws.get('26195')),'五等奖');
  assert.equal(R.grade('3212474',draws.get('26196')),'未中奖');
  assert.equal(R.grade('3212474',draws.get('26200')),'五等奖');
});
test('longest consecutive run only, including leading zero and separated matches',()=>{
  for(let m=0;m<128;m++){
    const mask=m.toString(2).padStart(7,'0');
    const expected=Math.max(...mask.split('0').map(t=>t.length));
    assert.equal(R.grade('0000000',mask.replace(/[01]/g,c=>c==='0'?'1':'0')),
      ['未中奖','未中奖','五等奖','四等奖','三等奖','二等奖','一等奖','特等奖'][expected]);
  }
  assert.equal(R.grade('0118618','0118618'),'特等奖');
  assert.equal(R.grade('118618','0118618'),null);
});
test('legacy conversion excludes public records, bad dates, invalid ticket types and derived fields',()=>{
  assert.equal(R.fromLegacy('final',{issue:'26197',numbers:['1234567'],tickets:[]}),null);
  assert.equal(R.fromLegacy('draw',{issue:'26197',source:'official',date:'2026-12-22',digits:[0,1,1,8,6,1,8]}),null);
  assert.equal(R.fromLegacy('draw',{issue:'26197',source:'local',date:'2026-02-30',digits:[0,1,1,8,6,1,8]}),null);
  for (const n of ['<img />',1234567,'０００００００','1234567,1234567']) assert.equal(entry(n),null);
  const x=R.fromLegacy('home',{issue:'26197',main:'0118618',top10:[{num:'0118618'},{num:'0011111'}],hits:7,probs:[],actual:'9999999'});
  assert.deepEqual(x.numbers,['0118618','0011111']);
  assert(!('hits' in x || 'actual' in x || 'probs' in x));
});
test('guest merge requires an action, original stays and a different account receives nothing',async()=>{
  const mem=local(), api=service(), me=R.createStore(mem,'one');
  const old=JSON.stringify([{issue:'26197',main:'0118618'}]);
  mem.setItem(R.legacy.home,old);
  mem.setItem(R.legacy.final,JSON.stringify([{issue:'26197',tickets:[{number:'8888888'}]}]));
  await R.reconcile(me,api,yes);
  assert.equal(api.rows.size,0);
  const list=me.candidates();
  assert.equal(list.length,1);
  me.migrate(list);
  me.migrate(list);
  await R.reconcile(me,api,yes);
  assert.equal(api.rows.size,1);
  assert.equal(mem.getItem(R.legacy.home),old);
  assert.deepEqual(R.createStore(mem,null).records().rows,[]);
  const second=R.createStore(mem,'two');
  assert.deepEqual(second.candidates(),[]);
  assert.deepEqual(second.records().rows,[]);
  assert.deepEqual(R.createStore(local(),null).records().rows,[]);
});
test('concurrent submissions respect the first cloud copy and retain the alternative offline',async()=>{
  const api=service(), a=R.createStore(local(),'one'), b=R.createStore(local(),'one');
  a.append(entry()); b.append(entry('1212121'));
  assert.equal(a.append(entry('1111111')),false);
  await Promise.all([R.reconcile(a,api,yes),R.reconcile(b,api,yes)]);
  assert.deepEqual(a.records().rows,b.records().rows);
  assert.equal(api.rows.size,1);
  assert.deepEqual(b.records().conflicts,[{kept:entry(),alternate:entry('1212121')}]);
  const restored=R.createStore(local(),'one');
  await R.reconcile(restored,api,yes);
  assert.deepEqual(restored.records().rows,[entry()]);
});
test('network loss / missing readback leave the outbox intact across restart',async()=>{
  const mem=local(), a=R.createStore(mem,'one'), api=service();
  a.append(entry());
  await assert.rejects(R.reconcile(a,{...api,read:async()=>{throw Error('offline')}},yes));
  await assert.rejects(R.reconcile(a,{...api,insert:async()=>{}},yes),/incomplete/);
  const restarted=R.createStore(mem,'one');
  assert.equal(restarted.records().pending.length,1);
  await R.reconcile(restarted,api,yes);
  assert.equal(restarted.records().pending.length,0);
  await assert.rejects(R.reconcile(restarted,service(),yes),/incomplete/);
  assert.deepEqual(restarted.records().rows,[entry()]);
});
test('account switch cancels a queued upload or stale response',async()=>{
  const a=R.createStore(local(),'one'),api=service();
  a.append(entry());
  let active=true;
  await assert.rejects(R.reconcile(a,{...api, read:async()=>{active=false;return new Map()}},()=>active),/session/);
  assert.equal(api.rows.size,0);
  assert.equal(a.records().pending.length,1);
});
test('separate kinds, mid-sync additions, multiple batches and durable local changes',async()=>{
  const mem=local(),a=R.createStore(mem,'one'),api=service();
  for(let i=0;i<101;i++)a.append(entry('0000000',String(11000+i)));
  a.append(entry('0118618','11000','final'));
  const sizes=[];
  await R.reconcile(a,{...api,insert:async rows=>{
    sizes.push(rows.length);
    R.createStore(mem,'one').append(entry());
    await api.insert(rows);
  }},yes);
  assert.deepEqual(sizes,[100,2]);
  assert.deepEqual(a.records().pending,[entry()]);
  await R.reconcile(a,api,yes);
  assert.equal(api.rows.size,103);
});
