(()=>{'use strict';const $=id=>document.getElementById(id);let data=[],chosen=[],report=null,cloudRecords=[],records=[];
const sync=window.JS7Sync;
let currentOwner=sync?.userId();
function parse(s){const a=s.replace(/^\uFEFF/,'').trim().split(/\r?\n/),h=a.shift().split(',');return a.map(l=>{const v=l.split(','),o={};h.forEach((k,i)=>o[k]=v[i]||'');return{issue:o.issue,date:o.date,d:Array.from({length:7},(_,i)=>+o['d'+(i+1)]),source:o.source||'legacy'}}).filter(x=>/^\d{5}$/.test(x.issue)&&x.d.every(n=>Number.isInteger(n)&&n>=0&&n<10)).sort((a,b)=>+a.issue-+b.issue)}
const norm=a=>{let s=a.reduce((x,y)=>x+y,0);return a.map(x=>x/s)};
function freq(h,p,n,half=0){let z=h.slice(-Math.min(n,h.length)),c=Array(10).fill(1);z.forEach((r,i)=>{let age=z.length-1-i;c[r.d[p]]+=half?Math.pow(.5,age/half):1});return norm(c)}
function score(h,p,w,mode='blend'){if(mode==='30')return freq(h,p,30);if(mode==='60')return freq(h,p,60);if(mode==='120')return freq(h,p,120);if(mode==='exp')return freq(h,p,500,35);let a=[freq(h,p,15),freq(h,p,30),freq(h,p,w),freq(h,p,120),freq(h,p,500,35)],weights=[.12,.32,.28,.12,.16];return norm(a[0].map((_,d)=>a.reduce((s,x,i)=>s+x[d]*weights[i],0)))}
function generate(h,n,w){let probs=Array.from({length:7},(_,p)=>score(h,p,w)),tops=probs.map(a=>a.map((v,d)=>({d,v})).sort((x,y)=>y.v-x.v).slice(0,6));let pool=[];function walk(p,num,log){if(p===7){pool.push({num,log});return}tops[p].forEach(x=>walk(p+1,num+x.d,log+Math.log(x.v)))}walk(0,'',0);pool.sort((a,b)=>b.log-a.log);let out=[];while(out.length<n&&pool.length){let bi=0,bv=-Infinity;for(let i=0;i<pool.length;i++){let min=7;if(out.length)min=Math.min(...out.map(y=>[...y.num].reduce((s,d,j)=>s+(d!==y.num[j]),0)));let value=pool[i].log+(out.length?Math.min(min,5)*.18:0);if(value>bv){bv=value;bi=i}}out.push(pool.splice(bi,1)[0])}return{probs,out}}
function showTickets(nums,label='当前云端封存号码'){chosen=nums.slice();$('tickets').innerHTML=nums.map((num,i)=>'<div class="ticket"><small>第'+(i+1)+'注</small><b>'+num+'</b><small>'+label+'</small></div>').join('');$('coverage').textContent='各位置覆盖不同数字数：'+Array.from({length:7},(_,p)=>new Set(nums.map(x=>x[p])).size).join(' / ')}
function render(){let w=+$('window').value,n=+$('count').value,r=generate(data,n,w);showTickets(r.out.map(x=>x.num),'本机即时候选');$('explain').textContent='融合评分：近15期12%、近30期32%、所选窗口28%、近120期12%、指数衰减16%。采用平滑频率并对多注组合增加差异约束。所有权重均为经验排序参数，不是概率保证。';$('positions').innerHTML=r.probs.map((a,p)=>'<div class="pos"><b>第'+(p+1)+'位</b><p>'+a.map((v,d)=>({d,v})).sort((x,y)=>y.v-x.v).slice(0,5).map(x=>x.d+' '+(x.v*100).toFixed(1)+'%').join(' · ')+'</p></div>').join('')}
function evaluate(h,start,end,mode){let sum=0,g3=0,g4=0;for(let i=start;i<end;i++){let hit=0,prev=h.slice(0,i);for(let p=0;p<7;p++){let a=score(prev,p,60,mode),d=a.indexOf(Math.max(...a));if(d===h[i].d[p])hit++}sum+=hit;if(hit>=3)g3++;if(hit>=4)g4++}return{avg:sum/(end-start),g3,g4}}
function test(){let n=Math.min(+$('testN').value,data.length-300),start=data.length-n;if(n<100)return;let names=[['融合','blend'],['近30期','30'],['近60期','60'],['近120期','120'],['指数衰减','exp']],res=names.map(([name,m])=>({name,...evaluate(data,start,data.length,m)}));$('testInfo').textContent='测试 '+n+' 期：'+data[start].issue+' 至 '+data.at(-1).issue+'；严格逐期向前测试。';$('results').innerHTML=res.map(x=>'<tr><td>'+x.name+'</td><td>'+x.avg.toFixed(3)+'</td><td>'+x.g3+'</td><td>'+x.g4+'</td></tr>').join('');let seg=[];for(let k=0;k<5;k++){let a=start+Math.floor(n*k/5),b=start+Math.floor(n*(k+1)/5);seg.push({label:data[a].issue+'–'+data[b-1].issue,v:names.slice(0,4).map(([_,m])=>evaluate(data,a,b,m).avg.toFixed(3))})}$('segments').innerHTML=seg.map(x=>'<tr><td>'+x.label+'</td>'+x.v.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('');let rand=()=>Math.random(),R=300,tot=0,g3=0,g4=0;for(let r=0;r<R;r++)for(let i=start;i<data.length;i++){let hit=0;for(let p=0;p<7;p++)if(Math.floor(rand()*10)===data[i].d[p])hit++;tot+=hit/n;if(hit>=3)g3++;if(hit>=4)g4++}$('random').textContent='随机模拟 '+R+' 轮：平均命中位数 '+(tot/R).toFixed(3)+'；每轮平均≥3位次数 '+(g3/R).toFixed(1)+'；≥4位次数 '+(g4/R).toFixed(1)+'。理论平均命中位数为0.700。';report={n,range:[data[start].issue,data.at(-1).issue],results:res,segments:seg,random:{avg:tot/R,g3:g3/R,g4:g4/R}}}
function drawRecords(){
  const manual = (sync?.rows('final') || []).map(x=>({issue:x.issue,time:x.recorded_at,numbers:x.numbers}));
  records = [...cloudRecords,...manual].sort((a,b)=>a.issue.localeCompare(b.issue));
  const official = new Map(data.filter(x=>x.source==='official').map(x=>[x.issue,x.d.join('')]));
  let verified=0,wins=0;
  $('sealedRows').innerHTML=records.slice().reverse().map(x=>{
    const personal=!!x.numbers, nums=x.numbers||x.tickets.map(t=>t.number);
    const stamp=x.time||x.sealed_at, actual=official.get(x.issue)||(!personal && x.actual_digits)||'';
    const grades=actual && sync ? nums.map(n=>sync.grade(n,actual)) : [];
    const awards=grades.filter(g=>g && g!=='未中奖');
    if(personal && official.has(x.issue)){verified+=grades.length;wins+=awards.length}
    return '<article class="sealed-card"><div class="sealed-head"><strong>第 '+x.issue+' 期</strong><span class="sealed-state '+
      (actual?'is-done':'')+'">'+(actual?'已登记开奖':'已封存 · 待开奖')+'</span></div><div class="sealed-time">'+
      (personal?'个人手动封存':'公开自动封存')+' · '+(stamp?new Date(stamp).toLocaleString():'时间未记录')+'</div><div class="sealed-tickets">'+
      nums.map((num,i)=>'<div class="sealed-ticket"><span>第'+(i+1)+'注</span><b>'+num+'</b>'+(grades[i]?'<em>'+grades[i]+'</em>':'')+'</div>').join('')+
      '</div>'+(actual?'<div class="sealed-actual">实际开奖号码 <b>'+actual+'</b><span>'+(grades.length?'中奖 '+awards.length+' 注':'待核对')+
      '</span></div>':'<div class="sealed-wait">等待官方开奖数据更新，系统将自动核对。</div>')+'</article>';
  }).join('');
  $('personalStats').textContent='个人手动封存 '+manual.length+' 期 · 官网已核对 '+verified+' 注 · 中奖 '+wins+' 注'+
    (verified?' · 单注中奖率 '+(wins*100/verified).toFixed(2)+'%':'');
}
addEventListener('js7-records-changed',()=>{
  if(currentOwner!==sync.userId()){currentOwner=sync.userId();$('sealMsg').textContent=''}
  drawRecords();
});
function seal(){
  if(!chosen.length||!data.length)return;
  const issue=String(+data.at(-1).issue+1).padStart(5,'0');
  if(records.some(x=>x.issue===issue)){$('sealMsg').textContent='本期已有封存记录，不能覆盖。';return}
  const status=sync?.append({kind:'final',issue,recorded_at:new Date().toISOString(),numbers:chosen.slice()});
  $('sealMsg').textContent=status==='saved'?'已在本机封存第 '+issue+' 期。同步进度见页面上方。':
    status==='duplicate'?'本期已有记录，不能覆盖。':'保存失败，请检查个人记录同步。';
}
function dl(name,s,type='text/csv;charset=utf-8'){let a=document.createElement('a'),u=URL.createObjectURL(new Blob(['\uFEFF',s],{type}));a.href=u;a.download=name;a.click();URL.revokeObjectURL(u)}
function hist(){let q=$('search').value,rows=data.filter(x=>!q||x.issue.includes(q)||x.date.includes(q)||x.d.join('').includes(q)).slice().reverse().slice(0,300);$('historyCount').textContent='共 '+data.length+' 期，当前显示 '+rows.length+' 条';$('historyRows').innerHTML=rows.map(x=>'<tr><td>'+x.issue+'</td><td>'+x.date+'</td><td>'+x.d.join('')+'</td><td>'+x.source+'</td></tr>').join('')}
async function init(refresh=false){try{let r=await fetch('../history.csv?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error('历史数据读取失败');const next=parse(await r.text());if(next.length<300)throw Error('历史数据不足');
const previous=data.at(-1)?.issue, oldSeals=cloudRecords.length;data=next;try{let lr=await fetch('../prediction-ledger.json?t='+Date.now(),{cache:'no-store'});if(lr.ok){let cloud=await lr.json();cloudRecords=cloud.records||[];}}catch(e){}let m={};try{m=await(await fetch('../data-status.json?t='+Date.now(),{cache:'no-store'})).json()}catch{}$('dataInfo').textContent='历史 '+data.length+' 期 · 最新 '+data.at(-1).issue+' 期 · '+data.at(-1).date+' · 官网核验 '+(m.official_count??'--')+' 期';$('status').textContent='数据正常';let target=String(+data.at(-1).issue+1).padStart(5,'0'),sealed=cloudRecords.find(x=>x.issue===target);if(refresh&&previous===data.at(-1).issue&&oldSeals===cloudRecords.length){hist();drawRecords();return}if(sealed){$('count').value=String((sealed.tickets||[]).length||5);showTickets((sealed.tickets||[]).map(t=>t.number),'云端已封存');$('sealMsg').textContent='当前显示 '+target+' 期云端封存号码，开奖前记录不可覆盖。'}else{render()}hist();drawRecords()}catch(e){$('status').textContent='读取失败';$('dataInfo').textContent=e.message+'；请联网并从正式版网址打开。'}}
$('make').onclick=render;$('test').onclick=test;$('seal').onclick=seal;$('search').oninput=hist;$('exportHistory').onclick=()=>dl('seven-history.csv','issue,date,number,source\n'+data.map(x=>[x.issue,x.date,x.d.join(''),x.source].join(',')).join('\n'));$('exportPred').onclick=()=>dl('seven-predictions.json',JSON.stringify(records,null,2),'application/json');$('importPred').onclick=()=>$('importFile').click();
$('importFile').onchange=async e=>{
  const owner=sync?.userId();
  try{
    const file=e.target.files[0];
    if(!file)return;
    const entries=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
    if(!Array.isArray(entries)||!sync||sync.userId()!==owner)throw Error();
    const items=entries.map(x=>sync.fromLegacy('final',x)).filter(Boolean);
    if(!items.length){$('sealMsg').textContent='没有可导入的个人封存，已跳过公开记录和异常数据。';return}
    if(!confirm('导入 '+items.length+' 条个人封存？已有记录不会覆盖。登录后将自动同步。'))return;
    let added=0,errors=0;
    for(const item of items){
      const result=sync.append(item);
      if(result==='saved')added++;
      if(result==='error')errors++;
    }
    $('sealMsg').textContent='已导入 '+added+' 条，跳过 '+(entries.length-added-errors)+' 条，保存失败 '+errors+' 条。';
  }catch{$('sealMsg').textContent='请检查文件格式和当前账号。'}
  finally{e.target.value=''}
};
$('exportTest').onclick=()=>{if(!report)return alert('请先运行验证');dl('seven-final-backtest.csv','strategy,average,hits_ge3,hits_ge4\n'+report.results.map(x=>[x.name,x.avg,x.g3,x.g4].join(',')).join('\n'))};
drawRecords();
init();
addEventListener('online',()=>init(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)init(true)});
setInterval(()=>{if(!document.hidden && navigator.onLine)init(true)},300000);
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));})();
