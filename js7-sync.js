/* One optional session for both seven-digit pages, independent of other PWAs. */
(() => {
  'use strict';
  const service = 'https://ineukijofkhzaicerygx.supabase.co';
  const apiKey = 'sb_publishable_IajymGkqErh1HGCnDVXmCQ_emdhohrf';
  const authKey = 'js7-auth-v1';
  const R = window.JS7Records;
  const panel = document.getElementById('js7-sync');
  panel.innerHTML = `<summary><strong>个人记录同步</strong><span id="js7-state" role="status">本机模式</span></summary>
    <div class="sync-inner">
      <p id="js7-info"></p>
      <form id="js7-login">
        <label>应用账号邮箱<input id="js7-email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required></label>
        <label>密码<input id="js7-password" type="password" autocomplete="current-password" required></label>
        <div class="sync-buttons"><button type="submit" id="js7-in">登录并同步</button><button type="button" id="js7-register">注册账号</button></div>
        <p>已有大乐透云同步账号可直接登录。首次使用可注册，手机和电脑使用同一账号。无需填写激活码或密钥。</p>
      </form>
      <div id="js7-account" hidden>
        <p id="js7-owner"></p>
        <div class="sync-buttons"><button id="js7-now" type="button">立即同步</button><button type="button" id="js7-out">退出本机</button></div>
        <div id="js7-migration" hidden>
          <p id="js7-legacy"></p>
          <button id="js7-merge" type="button">合并本机记录</button>
        </div>
      </div>
      <div id="js7-diff" hidden><p id="js7-diff-text"></p><button id="js7-backup" type="button">导出冲突备份</button></div>
      <p id="js7-message" role="status"></p>
      <p>江苏体彩 7 位数 · 仅同步首页个人预测、正式版手动封存和手录开奖。公开封存与实验记录独立保存。个人记录不计入盲测。</p>
    </div>`;
  const $ = name => document.getElementById('js7-' + name);
  const say = text => { $('message').textContent = text; };
  const state = (label, tone='') => {
    $('state').textContent = label;
    panel.dataset.tone = tone;
  };
  const fault = () => {
    state('请检查本机存储','warn');
    say('记录未能完整读写。请保留原始数据，检查浏览器的存储权限和剩余空间。');
  };
  const storedSession = () => {
    try { return JSON.parse(localStorage.getItem(authKey)); } catch { return null; }
  };
  let auth, account, busy = false, dirty = false, authBusy = false, last = '';
  let activeRows = [], signature = '', migration = [], conflicts = [];
  const userId = () => account?.id || null;
  const sameSession = a => account === a && (storedSession()?.user?.id || null) === userId();
  function render(force=false) {
    const s = account.store.records();
    conflicts = s.conflicts;
    const old = R.createStore(localStorage, null).records();
    migration = account.store.candidates();
    $('login').hidden = !!account.id;
    $('account').hidden = !account.id;
    $('owner').textContent = account.email || '';
    $('migration').hidden = !migration.length;
    $('legacy').textContent = '本机有 ' + migration.length + ' 条旧记录可合并。原件保留在本机，合并后只在当前账号下显示。';
    $('diff').hidden = !conflicts.length;
    $('diff-text').textContent = '有 ' + conflicts.length + ' 条同一期记录的内容不同。优先显示云端原记录，其他版本保存在本机。';
    const counts = ['home','final','draw'].map(kind=>s.rows.filter(x=>x.kind===kind).length);
    $('info').textContent = '首页预测 ' + counts[0] + ' · 手动封存 ' + counts[1] + ' · 手录开奖 ' + counts[2] +
      (account.id ? '。' + (last ? '上次核对 ' + last + '。' : '') : '。未登录时仅保存在此设备。') +
      (old.skipped ? '有 ' + old.skipped + ' 条本机数据格式异常，已原样保留。' : '');
    if (!account.id) state('仅本机 · 点此登录');
    else if (s.pending.length) state('待上传 ' + s.pending.length + ' 条','warn');
    else if (!last) state('待核对');
    else if (conflicts.length) state('已核对 · 有冲突','warn');
    else if (migration.length) state('有旧记录待合并','warn');
    else state('已同步 ' + s.confirmed.size + ' 条','ok');
    const sig = JSON.stringify(s.rows);
    if (force || sig !== signature) {
      signature = sig;
      activeRows = s.rows;
      window.dispatchEvent(new Event('js7-records-changed'));
    }
    return s;
  }
  function useAccount(session) {
    const user = session?.user;
    const id = user?.id || null;
    if (account && id === account.id) return;
    last = '';
    activeRows = []; signature = ''; conflicts = []; migration = [];
    account = {id, email:user?.email || '', store:R.createStore(localStorage, id)};
    $('password').value = '';
    $('email').value = '';
    $('owner').textContent = '';
    say('');
    try { render(true); }
    catch { fault(); window.dispatchEvent(new Event('js7-records-changed')); }
    if (id) requestSync();
  }

  function api(session) {
    const owner = session.user.id;
    const endpoint = service + '/rest/v1/js7_personal_records?';
    async function call(query, rows) {
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(), 15000);
      try {
        const response = await fetch(endpoint + query, {
          method: rows ? 'POST' : 'GET',
          cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
          signal: controller.signal, headers:{
            apikey:apiKey, Authorization:'Bearer ' + session.access_token,
            'Content-Type':'application/json',
            Prefer:rows ? 'resolution=ignore-duplicates,return=minimal' : 'count=exact'
          },
          body: rows ? JSON.stringify(rows.map(r => ({...r,owner_id:owner}))) : undefined
        });
        if (!response.ok) throw Error(response.status===401 ? 'login' : 'http');
        if (rows) return;
        const data = await response.json();
        const range = response.headers.get('content-range') || '';
        return {data, total: /\/\d+$/.test(range) ? Number(range.split('/')[1]) : null};
      } finally { clearTimeout(timer); }
    }
    return {
      async read() {
        const map = new Map();
        const query = 'select=owner_id,kind,issue,numbers,recorded_at,draw_date&owner_id=eq.' +
          encodeURIComponent(owner) + '&order=kind.asc,issue.asc&limit=250&offset=';
        for (;;) {
          const {data, total} = await call(query + map.size);
          if (!Array.isArray(data)) throw Error('incomplete');
          for (const item of data) {
            const row = R.normalize(item);
            if (!row || item.owner_id !== owner || map.has(R.key(row))) throw Error('incomplete');
            map.set(R.key(row), row);
          }
          if (total === null ? data.length < 250 : map.size === total) break;
          if (!data.length || map.size > total) throw Error('incomplete');
        }
        return map;
      },
      insert: rows => call('on_conflict=owner_id,kind,issue',rows)
    };
  }

  async function requestSync() {
    if (!account?.id || !auth) return;
    if (busy) { dirty = true; return; }
    const a = account;
    if (!navigator.onLine) { state('离线 · 待联网同步','warn'); say('本机保留离线记录，恢复网络后自动同步。'); return; }
    busy = true; $('now').disabled = true;
    state('正在同步…'); say('');
    try {
      const {data, error} = await auth.getSession();
      if (error || !data.session || data.session.user.id !== a.id) throw Error('login');
      const s = await R.reconcile(a.store, api(data.session), () => sameSession(a));
      if (!sameSession(a)) return;
      if (!s.pending.length) last = new Date().toLocaleString('zh-CN',{hour12:false});
      render();
      say(s.pending.length ? '有新记录等待上传。' : '云端已核对 ' + s.confirmed.size + ' 条。');
      if (s.pending.length) dirty = true;
    } catch (error) {
      if (account !== a) return;
      if (error.name === 'QuotaExceededError' || error.message === 'storage') return fault();
      state('尚未同步','warn');
      say(error.message === 'login' ? '登录已失效，请退出后重新登录。' :
          error.message === 'incomplete' ? '云端返回的记录不完整。本机记录已保留，请稍后再试。' :
          '暂时无法核对云端。已保留本机记录，联网后会重试。');
    } finally {
      busy = false; $('now').disabled = false;
      if (dirty) { dirty = false; setTimeout(requestSync, 100); }
    }
  }
  function append(row) {
    try {
      if (!sameSession(account)) { say('账号已切换，请刷新后重新保存。'); return 'error'; }
      if (!account.store.append(row)) return 'duplicate';
      render();
      requestSync();
      return 'saved';
    } catch (e) {
      if (e.message === 'format') say('记录格式无效。');
      else fault();
      return 'error';
    }
  }
  async function signIn(create) {
    if (!auth || authBusy || !$('login').reportValidity()) return;
    const credentials = {email:$('email').value.trim(), password:$('password').value};
    if (create && credentials.password.length < 8) { say('新账号密码至少需要 8 个字符。'); return; }
    authBusy = true;
    $('in').disabled = $('register').disabled = true;
    say(create ? '正在注册…' : '正在登录…');
    try {
      const {data, error} = await (create ? auth.signUp({...credentials,options:{
        emailRedirectTo:new URL('./',location.href).href
      }}) : auth.signInWithPassword(credentials));
      if (error) throw error;
      if (data.session) useAccount(data.session);
      else say('请查看确认邮件，验证后回到这里登录。已有账号可直接登录。');
    } catch (e) {
      say(e.code==='email_not_confirmed' ? '请先验证邮箱，再登录。' :
        e.status===429 ? '请求过于频繁，请稍后再试。' :
        e.code==='invalid_credentials' ? '邮箱或密码不正确，请核对应用账号。' :
        create ? '未能完成注册，请检查邮箱、密码或邮件服务。已有账号可直接登录。' :
        '未能登录，请检查网络和账号后重试。');
    } finally {
      authBusy = false;
      $('in').disabled = $('register').disabled = false;
      $('password').value = '';
    }
  }
  $('login').addEventListener('submit',e=>{e.preventDefault(); signIn(false);});
  $('register').onclick = () => signIn(true);
  $('now').onclick = requestSync;
  $('out').onclick = async () => {
    if (!auth || !account?.id) return;
    const a = account;
    $('out').disabled = true;
    try {
      const {error} = await auth.signOut({scope:'local'});
      if (error) throw error;
      useAccount(null);
    } catch {
      if (account === a) say('本机尚未退出，请联网后重试。');
    } finally { $('out').disabled = false; }
  };
  $('merge').onclick = () => {
    if (!account?.id || !sameSession(account) || !migration.length) return;
    if (!confirm('将本机 ' + migration.length + ' 条个人记录合并到 ' + account.email + '？原件保留，云端已有记录不能覆盖。')) return;
    try { account.store.migrate(migration); render(); requestSync(); } catch { fault(); }
  };
  $('backup').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(conflicts,null,2)], {type:'application/json'}));
    link.download = 'js7-conflicts.json'; link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href), 1000);
  };
  window.JS7Sync = { append, rows: kind => activeRows.filter(r=>r.kind===kind), userId,
    grade:R.grade, tiers:R.tiers, fromLegacy:R.fromLegacy };
  try {
    useAccount(storedSession());
    auth = new window.JS7AuthClient({url:service+'/auth/v1', headers:{apikey:apiKey},
      storageKey:authKey, persistSession:true, autoRefreshToken:true, flowType:'pkce', detectSessionInUrl:false});
    auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' && !session && storedSession()) return;
      useAccount(session);
      if (event === 'INITIAL_SESSION' && session) setTimeout(requestSync,0);
    });
  } catch {
    $('in').disabled = $('register').disabled = true;
    state('同步组件不可用','warn'); say('请联网刷新，并允许浏览器使用本机存储。');
  }
  let refreshTimer;
  window.addEventListener('storage', e=>{
    if (!e.key || e.key===authKey) useAccount(storedSession());
    if (!e.key || e.key.startsWith(R.namespace) || Object.values(R.legacy).includes(e.key)) {
      clearTimeout(refreshTimer);
      refreshTimer=setTimeout(()=>{try { const s=render(); if (s.pending.length) requestSync(); } catch { fault(); }},100);
    }
  });
  const resume = () => { useAccount(storedSession()); requestSync(); };
  window.addEventListener('online',resume);
  window.addEventListener('offline',()=>{ if (account?.id) state('离线 · 待联网同步','warn'); });
  window.addEventListener('pageshow',e=>{ if(e.persisted) resume(); });
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) resume(); });
  setInterval(()=>{ if (!document.hidden && navigator.onLine) requestSync(); },120000);
})();
