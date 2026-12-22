(function laboratory(){
'use strict';
const $ = id => document.getElementById(id);
const names = {
  main:'实验主注', xgb:'XGBoost', lgb:'LightGBM', transition:'同位转移',
  reference:'正式版首注', random:'随机单注'
};
const keys=Object.keys(names), pool=keys.slice(1,4);
const base='https://raw.githubusercontent.com/jxsuenhuen/jiangsu-7-cai-predictor/main/ai-lab/';
const localKey='js7.lab.v1.last-confirmed';
const icons={
  lock:'M6 10h12v10H6zM9 10V7a3 3 0 0 1 6 0v3M12 14v2',
  book:'M6 3h12v18H6zM9 7h6M9 11h4M9 15h5',
  arrow:'M5 12h14m-6-6 6 6-6 6',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'
};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
const valid=(s,re)=>typeof s==='string' && re.test(s);
const issue=x=>valid(x,/^\d{5}$/);
const num=x=>valid(x,/^\d{7}$/);
const source=x=>valid(x,/^[012]{7}$/);
const hit=(one,actual)=>[...one].reduce((n,d,i)=>n+(d===actual[i]),0);
const pct=(n,N)=>N?`${(n*100/N).toFixed(1)}%`:'—';
const mean=(n,N)=>N?(n/N).toFixed(3):'—';
const dateTime=stamp=>new Date(new Date(stamp).getTime()+8*3600000).toISOString().slice(0,19).replace('T',' ');
let archive, ledger, testRows=[], tab='', windowSize=1000, choice='main', page=1, logPage=1, busy=false, toastTimer;
function checkLedger(o) {
  if (o?.version!=='JS7-01'||!issue(o.as_of)||!num(o.latest)||!Array.isArray(o.records)) return false;
  let last='',pending=0;
  for(const r of o.records){
    if (!issue(r.issue)||r.issue<=last||!issue(r.based_on)||r.based_on>=r.issue||!source(r.source)||
        !issue(r.trained_through)||r.trained_through>r.based_on||!keys.every(k=>num(r.tickets?.[k]))||
        !Number.isFinite(Date.parse(r.sealed_at))||!['pending','scored','excluded'].includes(r.status)) return false;
    if ([...r.source].map((m,i)=>r.tickets[pool[m]][i]).join('')!==r.tickets.main) return false;
    if (r.status==='scored' && (!num(r.actual)||r.issue>o.as_of||!keys.every(k=>r.hits?.[k]===hit(r.tickets[k],r.actual))))return false;
    if (r.status==='pending' && (++pending>1||r.issue<=o.as_of||r.based_on!==o.as_of))return false;
    last=r.issue;
  }
  return true;
}
function parseArchive(a){
  if(a?.version!=='JS7-01'||a.keys.join()!==keys.join()||!issue(a.through)||a.samples.length!==1000||
    !Number.isInteger(a.count)||a.diagnostic?.frequency?.length!==7||a.diagnostic?.cycles?.length!==112)throw Error('Bad archive');
  let past='';
  return a.samples.map(line=>{
    const [id,actual,...rest]=line;
    if(!issue(id)||id<=past||!num(actual)||!source(rest[6])||!keys.every((_,i)=>num(rest[i])))throw Error('Bad sample');
    past=id;
    const tickets=Object.fromEntries(keys.map((k,i)=>[k,rest[i]]));
    return {issue:id,actual,tickets,source:rest[6],status:'scored'};
  });
}
async function get(path,ms=7500){
  const timer=new AbortController(), id=setTimeout(()=>timer.abort(),ms);
  try{
    const r=await fetch(path,{cache:'no-store',signal:timer.signal,referrerPolicy:'no-referrer'});
    if(!r.ok)throw Error('Unavailable');
    return {data:await r.json(),cached:r.headers.has('X-Lab-Snapshot')};
  }finally{clearTimeout(id)}
}
function notice(msg){
  $('notice').textContent=msg;
  $('notice').hidden=!msg;
}
function toast(msg){
  clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,2300);
}
async function sync(manual=false){
  if(busy)return;
  busy=true;$('sync').disabled=true;
  try{
    const [a,b,official]=await Promise.all([
      archive?null:get('./backtest.json'),get('./ledger.json').catch(()=>null),
      get('../data-status.json',4200).then(x=>x.data?.official_last).catch(()=>null)
    ]);
    if(a){testRows=parseArchive(a.data);archive=a.data}
    let newest=checkLedger(b?.data)?b.data:null;
    let cached=!!b?.cached||!!a?.cached||!newest;
    try{
      const saved=JSON.parse(localStorage.getItem(localKey));
      if(checkLedger(saved)&&(!newest||saved.as_of>newest.as_of)){newest=saved;cached=true}
    }catch{}
    if(navigator.onLine && (!newest||(issue(official)&&official>newest.as_of))){
      const remote=await get(base+'ledger.json',4000).catch(()=>null);
      if(checkLedger(remote?.data)&&(!newest||remote.data.as_of>=newest.as_of)){
        newest=remote.data;cached=false;
      }
    }
    if(!newest)throw Error('No records');
    const changed=JSON.stringify(ledger)!==JSON.stringify(newest);
    ledger=newest;
    try{localStorage.setItem(localKey,JSON.stringify(ledger))}catch{}
    const behind=issue(official)&&official>newest.as_of;
    const message=!navigator.onLine||cached ? `正在查看本机快照，记录截至第 ${newest.as_of} 期。联网后请重新同步。` :
      behind?`开奖源已到第 ${official} 期，实验记录仍在同步。以下为上次发布的快照。`:
      !issue(official)?'暂时无法核对开奖源的最新期号，以下为最近发布的实验记录。':'';
    notice(message);
    if(changed||!tab)render();
    if(manual)toast(message?'已读取可用记录':'已同步最新实验记录');
  }catch{
    notice('暂时无法读取最新记录，请联网后点右上角同步。');
    if(!ledger)$('view').innerHTML='<div class="box empty">等待加载实验数据</div>';
  }finally{busy=false;$('sync').disabled=false}
}
function score(records,model){
  const hits=records.map(r=>hit(r.tickets[model],r.actual)),n=hits.length;
  const total=hits.reduce((s,v)=>s+v,0);
  return {avg:mean(total,n),total,n,high:pct(hits.filter(v=>v>=3).length,n),
          zero:pct(hits.filter(v=>v===0).length,n)};
}
function series(num,actual){
  return `<span class="series" aria-label="${num}">${[...num].map((v,i)=>`<b class="${actual?.[i]===v?'match':''}">${v}</b>`).join('')}</span>`;
}
function tag(k){return `<i class="dot ${k}" aria-hidden="true"></i>${names[k]}`}
function badge(r){
  return r.status==='scored'?`<span class="pill green">命中 ${hit(r.tickets.main,r.actual)} 位</span>`:
    `<span class="pill">${r.status==='pending'?'已封存 · 待开奖':'未计分'}</span>`;
}
function hero(r){
  if(!r)return `<div class="hero"><h2>本期暂未封存</h2><p>本次没有符合时间要求的新预测，跳过该期，不作事后补录。</p></div>`;
  const t=r.tickets.main;
  return `<section class="hero">
    <div class="row"><div class="kicker">第 ${r.issue} 期</div>${badge(r)}</div>
    <div class="eyebrow">实验主注</div>
    <div class="digits" aria-label="主注 ${t}">${[...t].map((d,i)=>`<span>${d}<i class="${pool[r.source[i]]}"></i></span>`).join('')}</div>
    <div class="stamp">${icon('lock')}<span>封存于 ${dateTime(r.sealed_at)} · 北京时间</span></div>
    <div class="recent"><span>第 ${ledger.as_of} 期开奖</span><strong>${ledger.latest}</strong></div>
  </section>`;
}
function modelList(r){
  return `<section class="box models"><h2>主注如何组成</h2>
    <p class="hint">每一位都选用近 100 次在该位置命中最多的模型。彩色底纹标出入选数字。</p>
    <div class="gridrow hd"><span>候选模型</span><span>模型输出</span><span>入选</span></div>
    ${pool.map((k,m)=>`<div class="gridrow"><span>${tag(k)}</span><span class="series">${[...r.tickets[k]].map((v,i)=>`<b class="${+r.source[i]===m?'pick '+k:''}">${v}</b>`).join('')}</span>
      <span>${[...r.source].filter(x=>+x===m).length} 位</span></div>`).join('')}
    <div class="sectionlabel">同期对照 · 不参与主注</div>
    ${keys.slice(4).map(k=>`<div class="gridrow"><span>${tag(k)}</span>${series(r.tickets[k])}<span>对照</span></div>`).join('')}
  </section>`;
}
function liveStats(records){
  const x=score(records,'main');
  return `<section class="box livestats">
    <div class="row"><h2>盲测表现</h2><span class="minor">已核对 ${x.n} 期</span></div>
    <div class="stats">${stat('主注均命中',x.avg)}${stat('正式版首注',score(records,'reference').avg)}${stat('随机单注',score(records,'random').avg)}</div>
    <p class="hint">${!x.n?'首期等待开奖，核对后显示真实成绩。':'每期仅计算预先封存的一注，单位为位。'}</p>
    ${x.n?`<details class="small"><summary>查看各模型盲测成绩</summary>${keys.map(k=>`<div class="row"><span>${tag(k)}</span><b>${score(records,k).avg} 位</b></div>`).join('')}</details>`:''}
    <a class="inline" href="#history">查看 1,000 期历史回测 ${icon('arrow')}</a>
  </section>`;
}
function details(r, model='main',history=false){
  const a=r.status==='scored'?r.actual:null;
  return `<details class="entry">
    <summary><span>${r.issue} 期</span>${series(r.tickets[model],a)}
    ${history?`<span class="minor">中 ${hit(r.tickets[model],a)} 位</span>`:badge(r)}</summary>
    <div class="inside">
    ${a?`<div class="gridrow"><span>实际开奖</span>${series(a)}<span></span></div>`:''}
    ${keys.map(k=>`<div class="gridrow"><span>${tag(k)}</span>${series(r.tickets[k],a)}<span>${a?hit(r.tickets[k],a)+' 位':'—'}</span></div>`).join('')}
    ${!history?`<p class="minor">封存于 ${dateTime(r.sealed_at)}（北京时间）<br>数据截至 ${r.based_on} 期 · 训练截至 ${r.trained_through} 期</p>`:''}
    </div></details>`;
}
function stat(label,value,cls=''){
  return `<div class="${cls}"><span>${label}</span><strong>${value}</strong></div>`;
}
function pager(which,ix,n){
  return n<=1?'':`<div class="pager"><button data-${which}="${ix-1}" ${ix===1?'disabled':''}>上一页</button>
    <span>${ix} / ${n}</span><button data-${which}="${ix+1}" ${ix===n?'disabled':''}>下一页</button></div>`;
}
function logList(){
  const rows=ledger.records.slice().reverse();
  return `<div class="row"><h2>封存记录</h2><button class="textBtn" data-export="live">${icon('download')} 导出</button></div>
  ${rows.slice((logPage-1)*8,logPage*8).map(r=>details(r)).join('')||'<p>尚无记录</p>'}
  ${pager('log',logPage,Math.ceil(rows.length/8))}`;
}
function live(){
  const pending=ledger.records.find(r=>r.status==='pending');
  return `<div class="columns"><div class="left">${hero(pending)}${pending?modelList(pending):''}</div>
  <div class="right">${liveStats(ledger.records.filter(r=>r.status==='scored'))}
    <section class="box" id="log">${logList()}</section>
    <div class="footnote">${icon('book')}<p>每期只评一注，开奖后自动核对。实验记录与正式版分开保存。<br><a href="#method">查看实验规则</a></p></div>
  </div></div>`;
}
function trend(rows) {
  const n=rows.length/10;
  const points=Array.from({length:10},(_,i)=>{
    const group=rows.slice(i*n,(i+1)*n);
    return {lo:group[0].issue,hi:group.at(-1).issue,v:+score(group,choice).avg};
  });
  const top=Math.max(1.2,Math.ceil(Math.max(...points.map(t=>t.v))*5)/5);
  const x=i=>33+i*33.5, y=v=>137-117*v/top;
  const path=points.map((p,i)=>`${i?'L':'M'}${x(i)},${y(p.v)}`).join('');
  return `<section class="box chart">
    <div class="row"><h2>${names[choice]}趋势</h2><span class="minor">每 ${n} 期一组</span></div>
    <p class="hint">折线为每组平均命中位数，虚线为随机理论均值。</p>
    <svg class="plot" viewBox="0 0 350 162" role="img" aria-label="从早到晚分组均值 ${points.map(p=>p.v.toFixed(2)).join('、')}">
      <defs><linearGradient id="tint" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#4383e7" stop-opacity=".22"/><stop offset="1" stop-color="#4383e7" stop-opacity="0"/></linearGradient></defs>
      ${[0,.7,top].map(v=>`<text x="1" y="${y(v)+3}">${v.toFixed(1)}</text><path d="M30 ${y(v)}H342" class="${v===.7?'baseline':'rule'}"/>`).join('')}
      <path d="${path}V137H33Z" fill="url(#tint)"/><path d="${path}" class="trace"/>
      ${points.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.v)}" r="3.4"><title>${p.lo} 至 ${p.hi} 期，${p.v.toFixed(3)} 位</title></circle>`).join('')}
      <text x="30" y="157">${points[0].lo} 期</text><text x="341" y="157" text-anchor="end">${points[9].hi} 期</text>
    </svg>
    <details class="small"><summary>查看分组数值</summary>${points.map(p=>`<div class="row"><span>${p.lo} 至 ${p.hi} 期</span><b>${p.v.toFixed(3)} 位</b></div>`).join('')}</details>
  </section>`;
}
function historyEntries(){
  const list=testRows.slice(-windowSize).reverse();
  return `<div class="row"><h2>逐期核对</h2><button class="textBtn" data-export="history">${icon('download')} 导出</button></div>
  <p class="hint">当前为${names[choice]}。点开任一期可核对所有模型，绿色为同位命中。</p>
  ${list.slice((page-1)*10,page*10).map(r=>details(r,choice,true)).join('')}
  ${pager('page',page,Math.ceil(list.length/10))}`;
}
function history(){
  const list=testRows.slice(-windowSize),main=score(list,choice),gap=main.total/list.length-.7;
  return `<div class="toolbar"><div><h2>历史回测</h2><p class="hint">${list[0].issue} 至 ${list.at(-1).issue} 期 · 与开奖前盲测分开统计</p></div>
    <div role="group" aria-label="回测期数" class="range">${[100,200,500,1000].map(n=>`<button data-range="${n}" aria-pressed="${n===windowSize}">${n} 期</button>`).join('')}</div>
  </div>
  <div class="columns">
    <div class="left">
      <section class="box">
        <div class="row"><h2>单注表现</h2><span class="minor">点选模型查看明细</span></div>
        <div class="stats">${stat('平均命中',main.avg,'accent')}${stat('随机理论值','0.700')}${stat('与理论值之差',(gap>0?'+':'')+gap.toFixed(3))}</div>
        <div class="compare hd"><span>每期一注</span><span>均命中</span><span>至少 3 位</span><span>中 0 位</span></div>
        ${keys.map(k=>{
          const s=score(list,k);
          return `<button class="compare" data-choice="${k}" aria-pressed="${k===choice}"><span>${tag(k)}</span><span>${s.avg}</span><span>${s.high}</span><span>${s.zero}</span></button>`;
        }).join('')}
        <p class="hint">${windowSize===1000?'在这 1,000 期中，实验主注没有超过正式版首注和随机理论均值。':'短期波动不能证明存在预测优势。'}</p>
      </section>${trend(list)}
    </div>
    <div class="right"><section id="hist" class="box">${historyEntries()}</section></div>
  </div>`;
}
function method(){
  const d=archive.diagnostic, signals=[...d.frequency,...d.cycles].filter(x=>+x.adjusted<.05);
  const tags=pool.map((k,i)=>`<div class="ruleline"><strong>${tag(k)}</strong><p>${[
    '七个位置分别训练，使用近期频次、遗漏、前几期数字和条件转移等特征。',
    '使用同一组特征独立训练，按位置给出最可能的数字。两组树模型共 14 个分类器。',
    '观察此前 500 期，从各位置上次出现的数字出发，统计之后各数字的出现次数。'
  ][i]}</p></div>`).join('');
  return `<div class="columns"><div class="left">
    <section class="box prose"><h2>一注如何确定</h2><p>每位比较三个候选模型此前 100 次同位置预测的命中数，取命中数最多的模型给出的数字。平局时按下列顺序选取。</p>${tags}
    <h3>两个对照组</h3><p>正式版首注按原有频率公式重算。随机单注由实验版本及期号确定，刷新页面不会重新抽取。</p></section>
    <section class="box prose"><h2>盲测与回测</h2>
    <h3>开奖前封存</h3><p>以项目中标为官方来源的最新记录为依据。主注、各模型和对照号码一起写入独立记录，按完整期号核对，漏掉的期次不补做。若错过上期开奖日及次日上午 10 点前的封存窗口，则暂停该期。</p>
    <h3>按时间顺序回测</h3><p>固定历史样本截至第 ${archive.through} 期。每组开始前用此前 1,800 期训练，每 50 期重训一次，逐期更新输入。先做 100 期预热，再评分 1,000 期。上线后延续相同规则，模型间竞争只使用已核对的记录。</p>
    <p>命中一位要求数字与位置都相同。若各位独立等概率，单注平均命中 0.7 位。历史回测不能当作未来的命中承诺。</p></section></div>
    <div class="right">
    <section class="box prose"><h2>频率与周期检查</h2>
    <p>使用 ${Number(d.n).toLocaleString('en-US')} 期官方来源号码，逐位检查数字频率和间隔 1 至 16 期的重复情况。</p>
    <div class="stats">${stat('检查项目',119)}${stat('检出异常',signals.length)}${stat('校正后阈值','0.05')}</div>
    <p>${signals.length?'存在待复核的统计异常，不能据此断定可以预测。':'校正多次比较后，没有发现显著偏差或周期信号。这不等于证明所有规律都不存在。'}</p>
    <label for="position">查看位置</label>
    <select id="position">${Array.from({length:7},(_,i)=>`<option value="${i}">第 ${i+1} 位</option>`).join('')}</select>
    <div id="diagnostics">${diagnostics(0)}</div>
    <p class="hint">频率使用卡方检验，重复使用双侧二项检验。对 119 项检查进行 Bonferroni 校正。仅用于研究，不据此改写结果。</p>
    </section></div></div>`;
}
function diagnostics(p){
  const d=archive.diagnostic, freq=d.frequency[p];
  return `<div class="freq">${freq.counts.map((n,i)=>`<div><b>${i}</b><span><i style="width:${Math.min(100,Number(n)/d.n*620)}%"></i></span><strong>${Number(n)} 次</strong><em>${pct(n,d.n)}</em></div>`).join('')}</div>
  <details class="small"><summary>间隔 1 至 16 期的同位重复率</summary>${d.cycles.filter(x=>x.position===p+1).map(x=>`<div class="row"><span>间隔 ${Number(x.lag)} 期</span><b>${pct(x.repeats,x.total)}</b></div>`).join('')}</details>`;
}
function download(group){
  const list=group==='live'?ledger.records:testRows.slice(-windowSize);
  const columns=['记录类型','期号','状态','封存时间（北京时间）','实际开奖',...keys.flatMap(k=>[names[k],names[k]+'命中位数'])];
  const lines=list.map(r=>[group==='live'?'开奖前盲测':'历史回测', r.issue,
    {pending:'已封存',scored:'已计分',excluded:'未计分'}[r.status], r.sealed_at?dateTime(r.sealed_at):'',r.actual||'',
    ...keys.flatMap(k=>[r.tickets[k],r.status==='scored'?hit(r.tickets[k],r.actual):''])]);
  const csv=[columns,...lines].map(row=>row.map(v=>`"${v}"`).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');a.href=url;a.download=`七位数实验_${group==='live'?'盲测':'回测'}_${list.length}期.csv`;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function render(){
  if(!ledger)return;
  tab=({'#history':'history','#method':'method'})[location.hash]||'live';
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+tab)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  $('view').innerHTML=({live,history,method})[tab]();
  $('version').textContent='实验 '+archive.version+' · 单注评估';
}
$('sync').onclick=()=>sync(true);
$('view').addEventListener('change',e=>{if(e.target.id==='position')$('diagnostics').innerHTML=diagnostics(+e.target.value)});
$('view').addEventListener('click',e=>{
  const btn=e.target.closest('button');if(!btn||btn.disabled)return;
  const d=btn.dataset;
  if(d.export){download(d.export);return}
  if(d.page||d.log){
    if(d.page){page=+d.page;$('hist').innerHTML=historyEntries()}
    else{logPage=+d.log;$('log').innerHTML=logList()}
    $(d.page?'hist':'log').scrollIntoView({block:'start'});return;
  }
  if(d.range)windowSize=+d.range;
  if(d.choice)choice=d.choice;
  page=1;render();
  const sel=d.range?'.range button[aria-pressed=true]':'button.compare[aria-pressed=true]';
  document.querySelector(sel)?.focus({preventScroll:true});
});
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0)});
window.addEventListener('online',()=>sync());
window.addEventListener('offline',()=>notice('已离线，当前显示上次同步的快照。'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
setInterval(()=>{if(!document.hidden)sync()},300000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
sync();
})();
