const personal = window.JS7Sync;
const BASE_URL = './history.csv?v=10';
let baseHistory = [];
let history = [];
let predictions = [];
let currentPrediction = null;
let dataLoading = false;

// ================================
// 期号统一规则：必须严格为5位数字
// ================================
function normalizeIssue(issue) {
  const value = String(issue ?? '').trim();

  if (!/^\d{5}$/.test(value)) {
    return null;
  }

  return value;
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const header = lines.shift().replace(/^\uFEFF/, '').split(',').map(s => s.trim());
  return lines.map(line => {
    const a = line.split(',');
    const row = {};
    header.forEach((h, i) => row[h] = (a[i] ?? '').trim());
    const digits = [1,2,3,4,5,6,7].map(i => Number(row['d' + i]));
    return { issue: row.issue, date: row.date, digits, source: row.source || 'legacy', date_source: row.date_source || 'legacy' };
  }).filter(r => normalizeIssue(r.issue) !== null &&
  /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
  r.digits.length === 7 &&
  r.digits.every(d => Number.isInteger(d) && d >= 0 && d <= 9)
)
.map(r => ({
  ...r,
  issue: normalizeIssue(r.issue)
}));
}

function normalize(arr) {
  const s = arr.reduce((a,b) => a+b, 0);
  return s ? arr.map(v => v/s) : arr.map(() => 1/arr.length);
}

function distAll(data, pos) {
  const c = Array(10).fill(1);
  data.forEach(r => c[r.digits[pos]]++);
  return normalize(c);
}

function distDecay(data, pos, halfLife) {
  const c = Array(10).fill(1), L = data.length;
  data.forEach((r, i) => {
    const age = L - 1 - i;
    const w = Math.pow(0.5, age / halfLife);
    c[r.digits[pos]] += w;
  });
  return normalize(c);
}

function blend(data, pos) {
  const a = distDecay(data, pos, 40);
  const b = distDecay(data, pos, 20);
  const c = distAll(data, pos);
  return normalize(a.map((v, i) => 0.3337594730159434*v + 0.33326038074242903*b[i] + 0.33298014624162764*c[i]));
}

function scoreNumbers(probs, n = 10) {
  const out = [];
  function rec(i, s, p) {
    if (i === 7) { out.push({ num: s, score: p }); return; }
    const top = [...Array(10).keys()].sort((x,y) => probs[i][y] - probs[i][x]).slice(0, 5);
    top.forEach(d => rec(i + 1, s + d, p * probs[i][d]));
  }
  rec(0, '', 1);
  out.sort((a,b) => b.score - a.score);
  return out.slice(0, n);
}

function fmtPct(x) { return (x * 100).toFixed(1) + '%'; }
function nextIssue() {
  if (!history.length) return '--';

  const lastIssue = normalizeIssue(history[history.length - 1].issue);

  if (!lastIssue) return '--';

  const nextDate = getNextDrawDate(lastDrawDate());
  const next = nextDate && Number(nextDate.slice(0,4)) > 2000+Number(lastIssue.slice(0,2)) ? Number(nextDate.slice(2,4)+'001') : Number(lastIssue) + 1;

  // 防止超过5位
  if (next > 99999) return '--';

  return String(next).padStart(5, '0');
}
function nowLabel() { return new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'}); }

async function loadData() {
  if (dataLoading) return;
  dataLoading = true;
  setStatus('正在加载');
  try {
    const response = await fetch(BASE_URL + '&t=' + Date.now(), { cache: 'no-store' });
    if (!response.ok) throw new Error('history.csv 加载失败');
    baseHistory = parseCSV(await response.text());

    refreshPersonal();
    loadSourceStatus();
    predict(false);
  } catch (err) {
    setStatus('数据加载失败');
    document.getElementById('dataSummary').textContent = '无法加载历史数据，请刷新页面';
    document.getElementById('mainMeta').textContent = err.message || '请检查网络连接';
  } finally { dataLoading = false; }
}

function mergeHistory(...lists) {
  const map = new Map();
  lists.flat().forEach(r => {
    const issue = normalizeIssue(r.issue);
    if (!issue) return;
    map.set(issue, {
      issue,
      date: r.date, source: r.source || 'local', date_source: r.date_source || 'local',
      digits: Array.isArray(r.digits) ? r.digits.map(Number) : []
    });
  });
  return [...map.values()]
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.digits.length === 7 && r.digits.every(d => Number.isInteger(d) && d >= 0 && d <= 9))
    .sort((a,b) => Number(a.issue) - Number(b.issue));
}

function refreshPersonal() {
  const localHistory = (personal?.rows('draw') || []).map(r => ({
    issue:r.issue, date:r.draw_date, digits:r.numbers[0].split('').map(Number),
    source:'local', date_source:'local'
  }));
  // The public history always takes precedence over personal entries.
  history = mergeHistory(localHistory, baseHistory);
  predictions = (personal?.rows('home') || []).map(r => ({
    issue:r.issue, createdAt:r.recorded_at, main:r.numbers[0], settled:false,
    top10:r.numbers.map(num => ({num}))
  }));
  cleanupPredictions();
  renderHistory();
  updateSummary();
  renderPredictionHistory();
  renderMetrics();
}

let lastOwner = personal?.userId();
window.addEventListener('js7-records-changed', () => {
  const previous = JSON.stringify(history);
  refreshPersonal();
  if (lastOwner !== personal.userId()) {
    lastOwner = personal.userId();
    showMessage('');
    document.getElementById('predictionStatus').textContent = '';
    document.querySelectorAll('#numberInputs input,#dateInput,#issueInput').forEach(el=>el.value='');
  }
  if (baseHistory.length && previous !== JSON.stringify(history)) predict(false);
});

function cleanupPredictions() {
  const actual = new Map(history.map(r => [r.issue, r]));
  predictions = predictions.map(p => {
    const a = actual.get(p.issue);
    if (!a) return p;
    const hits = a.digits.reduce((n, d, i) => n + (d === Number(p.main[i]) ? 1 : 0), 0);
    const exact = a.digits.every((d,i) => d === Number(p.main[i]));
    return {...p, actual:a.digits.join(''), hits, exact, settled:true, actualDate:a.date,
      verified:a.source === 'official', prize:personal.grade(p.main,a.digits.join(''))};
  });
}

function setStatus(text) { document.getElementById('statusPill').textContent = text; }
function setBusy(button, busy, text) { button.disabled = busy; if (text) button.textContent = text; }
function showMessage(text) { document.getElementById('saveMessage').textContent = text; }

function predict(showFeedback = true) {
  const btn = document.getElementById('predictBtn');
  if (!history.length) { document.getElementById('mainNumber').textContent = '暂无数据'; return; }
  setBusy(btn, true, '计算中…');
  setStatus('正在计算');
  if (showFeedback) document.getElementById('mainMeta').textContent = '正在根据当前历史数据重新计算…';
  const owner = personal?.userId(), target = nextIssue();
  setTimeout(() => {
    if (owner !== personal?.userId() || target !== nextIssue()) {
      setBusy(btn, false, '预测下一期');
      return;
    }
    const probs = Array.from({length:7}, (_, p) => blend(history, p));
    const top = scoreNumbers(probs, 10);
    const main = top[0];
    currentPrediction = { issue: nextIssue(), createdAt: new Date().toISOString(), main: main.num, top10: top.map(x => ({num:x.num,score:x.score})), probs };
    document.getElementById('mainNumber').textContent = main.num;
    const nextDate = lastDrawDate() ? getNextDrawDate(lastDrawDate()) : '';
    document.getElementById('mainMeta').textContent = `预测期号 ${currentPrediction.issue} · 预计开奖 ${nextDate || '--'} · 已生成 ${nowLabel()} · 仅按当前统计模型评分`;
    document.getElementById('top10').innerHTML = top.map((x,i) => `<div class="top-item"><div class="rank">${i+1}</div><div class="number">${x.num}</div><div class="score">模型权重 ${(x.score*100).toFixed(6)}%</div></div>`).join('');
    renderProbabilities(probs);
    setStatus(`模型已更新 · ${currentPrediction.issue}`);
    setBusy(btn, false, '重新预测并记录');
    if (showFeedback) recordPrediction(currentPrediction);
    renderMetrics();
  }, 80);
}

function recordPrediction(pred) {
  const issue = normalizeIssue(pred.issue);

  if (!issue) {
    console.error('无效预测期号：', pred.issue);
    return;
  }

  const status = document.getElementById('predictionStatus');
  const result = personal?.append({kind:'home', issue, recorded_at:pred.createdAt, numbers:pred.top10.map(t=>t.num)});
  status.textContent = result === 'saved' ? '已在本机记录第 ' + issue + ' 期首注。' :
    result === 'duplicate' ? '本期已有首注，原记录保持不变。' : '保存失败，请检查个人记录同步。';
}

function renderProbabilities(probs) {
  document.getElementById('probabilities').innerHTML = probs.map((p,i)=>{
    const best = p.indexOf(Math.max(...p));
    const digits = p.map((v,d)=>`<div class="dig"><div class="dig-label">${d}</div><div class="bar"><div class="fill" style="height:${Math.max(2, v*100)}%"></div></div><div class="dig-value">${fmtPct(v)}</div></div>`).join('');
    return `<div class="prob-row"><div class="prob-head"><div class="prob-pos">第 ${i+1} 位</div><div class="prob-best">最高：<strong>${best}</strong> · ${fmtPct(p[best])}</div></div><div class="digits">${digits}</div></div>`;
  }).join('');
}

function renderPredictionHistory() {
  const box = document.getElementById('recentSettled');
  if (!box) return;

  if (!predictions.length) {
    box.innerHTML = '<div class="hint">暂无预测记录</div>';
    return;
  }

  const items = [...predictions]
    .filter(p => normalizeIssue(p.issue))
    .sort((a, b) => Number(b.issue) - Number(a.issue))
    .slice(0, 20);

  box.innerHTML = items.map(p => {
    const issue = normalizeIssue(p.issue);

    // ================================
    // 已结算
    // ================================
    if (p.settled) {
      return `
        <div class="prediction-item settled">
          <div class="prediction-head">
            <strong>${issue}</strong>
            <span>${p.verified ? '官网已核对' : '未核验 · 预览'} · ${p.prize}</span>
          </div>

          <div class="prediction-main">
            预测：${p.main}
          </div>

          <div class="prediction-detail">
            实际：${p.actual || '--'}
          </div>

          <div class="prediction-date">
            开奖日期：${p.actualDate || '--'}
          </div>
        </div>
      `;
    }

    // ================================
    // 待结算
    // ================================
    const last = history[history.length - 1];
    const nextDate = last
      ? getNextDrawDate(last.date)
      : '';

    return `
      <div class="prediction-item pending">
        <div class="prediction-head">
          <strong>${issue}</strong>
          <span>待结算</span>
        </div>

        <div class="prediction-main">
          预测：${p.main}
        </div>

        <div class="prediction-detail">
          待开奖时间：${nextDate || '--'}
        </div>
      </div>
    `;
  }).join('');
}

function renderMetrics() {
  const settled = predictions.filter(p=>p.verified);
  const wins = settled.filter(p=>p.prize!=='未中奖').length;
  const stats = [
    [predictions.length, '已记录预测'], [settled.length, '官网已核对'],
    [wins, '中奖注数'], [settled.length ? (100*wins/settled.length).toFixed(2)+'%' : '--', '单注中奖率']
  ];
  document.getElementById('metrics').innerHTML = stats.map(([v,label]) =>
    '<div class="metric"><div class="v">'+v+'</div><div class="l">'+label+'</div></div>').join('');
  document.getElementById('hitDistribution').innerHTML = [...new Set(personal?.tiers || [])].map(tier=>
    '<div class="dist-item"><div class="v">'+settled.filter(p=>p.prize===tier).length+'</div><div class="l">'+tier+'</div></div>').join('');
}

function getNextDrawDate(dateStr) {
  const date = new Date(dateStr + 'T00:00:00');

  // 江苏7位数开奖日：周二、周四、周五、周日
  const drawDays = [0, 2, 4, 5]; // 日、二、四、五

  for (let i = 1; i <= 7; i++) {
    const next = new Date(date);
    next.setDate(date.getDate() + i);

    if (drawDays.includes(next.getDay())) {
      const y = next.getFullYear();
      const m = String(next.getMonth() + 1).padStart(2, '0');
      const d = String(next.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  return '';
}

function lastDrawDate() { return history.length ? history[history.length - 1].date : ''; }

function updateSummary() {
  const first = history[0];
  const last = history[history.length - 1];

  document.getElementById('dataSummary').textContent =
    first && last
      ? `${history.length} 期 · ${first.date} 至 ${last.date} · 最新 ${last.issue}`
      : '暂无数据';
}

function setupInputs() {
  const box = document.getElementById('numberInputs');
  box.innerHTML = '';

  for (let i = 0; i < 7; i++) {
    const inp = document.createElement('input');

    inp.inputMode = 'numeric';
    inp.type = 'text';
    inp.autocomplete = 'off';
    inp.maxLength = 1;
    inp.id = 'digit' + i;
    inp.placeholder = String(i + 1);

    inp.addEventListener('input', function () {
      const value = this.value.replace(/\D/g, '');

      // 如果一次粘贴了7位号码，自动分配到7个框
      if (value.length > 1) {
        const chars = value.slice(0, 7).split('');

        chars.forEach((char, index) => {
          const target = document.getElementById('digit' + index);
          if (target) target.value = char;
        });

        document.getElementById('digit6').focus();
        return;
      }

      this.value = value.slice(-1);

      if (this.value && i < 6) {
        document.getElementById('digit' + (i + 1)).focus();
      }
    });

    box.appendChild(inp);
  }
}

function addResult() {
  const issueInput = document.getElementById('issueInput');
  const dateInput = document.getElementById('dateInput');

  const issue = issueInput.value.trim();
  const date = dateInput.value;

  // ================================
  // 严格检查5位期号
  // ================================
  const normalizedIssue = normalizeIssue(issue);

  if (!normalizedIssue) {
    showMessage('请输入5位期号，例如 26152。');
    issueInput.focus();
    return;
  }

  if (!date) {
    showMessage('请选择开奖日期。');
    dateInput.focus();
    return;
  }

  // ================================
  // 读取7位开奖号码
  // ================================
  let digits = [0, 1, 2, 3, 4, 5, 6].map(i => {
    const el = document.getElementById('digit' + i);
    return el ? el.value.trim() : '';
  });

  const combined = digits.join('').replace(/\D/g, '');

  if (combined.length !== 7) {
    showMessage('请完整输入7位开奖号码。');
    return;
  }

  digits = combined.split('');

  // ================================
  // 检查期号是否已经存在
  // ================================
  if (history.some(r => r.issue === normalizedIssue)) {
    showMessage(`期号 ${normalizedIssue} 已经存在。`);
    return;
  }

  // ================================
  // 加入历史数据
  // ================================
  const saved = personal?.append({kind:'draw', issue:normalizedIssue, draw_date:date,
    recorded_at:new Date().toISOString(), numbers:[digits.join('')]});
  if (saved !== 'saved') {
    showMessage(saved === 'duplicate' ? '本期已有记录，不能覆盖。' : '未保存，请核对日期和本机存储。');
    return;
  }
  showMessage('已保存第 ' + normalizedIssue + ' 期手录结果，官网核验后计入统计。');

  // 根据最新历史重新预测下一期
  predict(true);

  renderMetrics();

  // 清空输入
  issueInput.value = '';
  dateInput.value = '';

  for (let i = 0; i < 7; i++) {
    const el = document.getElementById('digit' + i);
    if (el) el.value = '';
  }
}
function downloadText(filename,text,mime='text/plain;charset=utf-8'){
  const blob=new Blob([text],{type:mime}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportHistory(){
  const lines=['issue,date,d1,d2,d3,d4,d5,d6,d7',...history.map(r=>[r.issue,r.date,...r.digits].join(','))];
  downloadText('lottery_history.csv','\uFEFF'+lines.join('\n'),'text/csv;charset=utf-8');
}
function exportPredictions(){
  const lines=['issue,created_at,main,top1,top2,top3,top4,top5,top6,top7,top8,top9,top10,actual,hits,exact,settled,prize,verified'];
  predictions.forEach(p=>{const top=Array.from({length:10},(_,i)=>p.top10[i]?.num||""); lines.push([p.issue,p.createdAt,p.main,...top,p.actual||'',p.hits??'',p.exact??'',p.settled,p.prize||'',!!p.verified].join(','));});
  downloadText('lottery_predictions.csv','\uFEFF'+lines.join('\n'),'text/csv;charset=utf-8');
}

function bindEvents(){
  document.getElementById('predictBtn').addEventListener('click',()=>predict(true));
  document.getElementById('saveBtn').addEventListener('click',addResult);
  document.getElementById('exportHistoryBtn').addEventListener('click',exportHistory);
  document.getElementById('exportPredBtn').addEventListener('click',exportPredictions);
}

document.addEventListener('DOMContentLoaded',()=>{
  setupInputs(); bindEvents(); refreshPersonal();
  document.getElementById('searchHistory').addEventListener('input',renderHistory);
  document.getElementById('refreshData').addEventListener('click',loadData);
  if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js', {updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}));
  loadData();
});

function renderHistory(){
 const q=document.getElementById('searchHistory').value.trim();
 const rows=[...history].reverse().filter(r=>!q||r.issue.includes(q)||r.date.includes(q)||r.digits.join('').includes(q));
 document.getElementById('historyCount').textContent=`共 ${rows.length} 期，显示前 100 期；可搜索全部记录或导出 CSV。`;
 const box=document.getElementById('historyRows'); box.replaceChildren();
 rows.slice(0,100).forEach(r=>{const tr=document.createElement('tr');[r.issue,r.date||'未核验',r.digits.join(''),r.source==='official'?'官网号码':r.source==='local'?'个人手录':'旧版未核验'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td)});box.append(tr)});
}
async function loadSourceStatus(){
 try { const r=await fetch('./data-status.json?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error();const s=await r.json();
 document.getElementById('sourceStatus').textContent=`官网核验号码 ${s.official_count} 期（${s.official_first}—${s.official_last}）；旧版未核验 ${s.legacy_count} 期。检查时间：${new Date(s.checked_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（北京时间）。${s.note}`;
 } catch {document.getElementById('sourceStatus').textContent='无法读取同步状态，请检查网络或 GitHub Actions。'}
}

// Refresh when returning to the app, and while it remains open.
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadData();});
setInterval(()=>{if(document.visibilityState==='visible')loadData();},5*60*1000);
