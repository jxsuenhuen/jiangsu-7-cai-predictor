/* Shared record format. Never copy session data, model weights or derived prizes. */
(function (root) {
  'use strict';
  const types = ['home', 'final', 'draw'];
  const legacy = {
    home: 'lottery_predictor_predictions_v9',
    draw: 'lottery_predictor_history_v9',
    final: 'seven_final_records'
  };
  const tiers = ['未中奖','未中奖','五等奖','四等奖','三等奖','二等奖','一等奖','特等奖'];
  const valid = n => typeof n === 'string' && /^[0-9]{7}$/.test(n);
  const key = r => r.kind + ':' + r.issue;
  const version = r => [key(r), ...r.numbers, r.draw_date || ''].join(':');
  const namespace = 'js7:personal:v1:';
  const byTime = (a,b) => (a.recorded_at || '').localeCompare(b.recorded_at || '');
  const compare = (a,b) => a.issue.localeCompare(b.issue) || a.kind.localeCompare(b.kind);
  function grade(pick, actual) {
    if (!valid(pick) || !valid(actual)) return null;
    let streak = 0, best = 0;
    for (let i = 0; i < 7; i++) {
      streak = pick[i] === actual[i] ? streak + 1 : 0;
      best = Math.max(best, streak);
    }
    return tiers[best];
  }

  function normalize(row) {
    if (!row || !types.includes(row.kind)) return null;
    const {kind, issue, numbers, recorded_at, draw_date} = row;
    if (typeof issue !== 'string' || !/^[0-9]{5}$/.test(issue) ||
        !Array.isArray(numbers) || !numbers.length || numbers.length > 10 ||
        !Array.from(numbers).every(valid)) return null;
    if (kind === 'draw') {
      if (numbers.length !== 1 || typeof draw_date !== 'string' ||
          !/^(199[0-9]|20[0-9]{2})-\d{2}-\d{2}$/.test(draw_date) ||
          !Number.isFinite(Date.parse(draw_date)) ||
          new Date(draw_date).toISOString().slice(0,10) !== draw_date) return null;
    } else if (draw_date != null) return null;
    let stamp = null;
    if (recorded_at != null) {
      if (typeof recorded_at !== 'string' || !Number.isFinite(Date.parse(recorded_at))) return null;
      stamp = new Date(recorded_at).toISOString();
      if (stamp < '1990' || stamp >= '2100') return null;
    }
    return {kind, issue, numbers: numbers.slice(), recorded_at: stamp, draw_date: draw_date ?? null};
  }
  function fromLegacy(kind, item) {
    if (!item || typeof item !== 'object') return null;
    const issue = String(item.issue ?? '').trim();
    if (kind === 'home') {
      const top = Array.isArray(item.top10) ? item.top10.map(t => t?.num) : [];
      const numbers = top[0] === item.main && top.every(valid) ? top : [item.main];
      return normalize({kind, issue, numbers, recorded_at: item.createdAt});
    }
    if (kind === 'draw') {
      if ((item.source && item.source !== 'local') || !Array.isArray(item.digits) ||
          item.digits.length !== 7 || !item.digits.every(d => /^[0-9]$/.test(String(d)))) return null;
      return normalize({kind, issue, numbers:[item.digits.join('')], draw_date:item.date});
    }
    // The old final client cached public ledger entries alongside personal ones.
    if (kind !== 'final' || 'tickets' in item || 'sealed_at' in item || 'model' in item) return null;
    return normalize({kind, issue, numbers:item.numbers, recorded_at:item.time});
  }

  // Each local addition gets its own immutable key. A pull cannot erase a save in
  // another tab. Only the account's server-confirmed snapshot is replaceable.
  function createStore(storage, owner) {
    const base = namespace + (owner || 'guest') + ':';
    const cache = base + 'cloud';
    const prefix = base + 'local:';
    const claim = namespace + 'merged:';
    function records() {
      const rows = [];
      let skipped = 0;
      if (!owner) for (const [kind, name] of Object.entries(legacy)) {
        let old;
        try { old = JSON.parse(storage.getItem(name) || '[]'); } catch { old = null; }
        if (!Array.isArray(old)) { skipped++; continue; }
        for (const item of old) {
          const row = fromLegacy(kind, item);
          if (row) rows.push(row);
          else if (!(kind === 'final' && item?.tickets)) skipped++;
        }
      }
      for (let i=0; i<storage.length; i++) {
        const name = storage.key(i);
        if (!name?.startsWith(prefix)) continue;
        const row = normalize(JSON.parse(storage.getItem(name)));
        if (!row || name !== prefix + version(row)) throw Error('storage');
        rows.push(row);
      }
      // Keep the original guest keys as backup, but do not re-display migrated
      // data to the next person who signs out on this device.
      const distinct = new Map();
      for (const r of rows.sort(byTime)) {
        const id = version(r);
        if (!owner && storage.getItem(claim + id)) continue;
        if (!distinct.has(id)) distinct.set(id,r);
      }
      const local = [...distinct.values()];
      const saved = owner ? JSON.parse(storage.getItem(cache) || '[]') : [];
      if (!Array.isArray(saved)) throw Error('storage');
      const confirmed = new Map();
      for (const value of saved) {
        const r = normalize(value);
        if (!r || confirmed.has(key(r))) throw Error('storage');
        confirmed.set(key(r), r);
      }
      const shown = new Map(confirmed), pending = [], conflicts = [];
      for (const row of local) {
        const current = shown.get(key(row));
        if (current) {
          if (version(current) !== version(row)) conflicts.push({kept:current, alternate:row});
        } else {
          if (owner) pending.push(row);
          shown.set(key(row), row);
        }
      }
      return {rows:[...shown.values()].sort(compare), local, pending, conflicts, skipped, confirmed};
    }
    function keep(row) {
      const name = prefix + version(row);
      if (!storage.getItem(name)) storage.setItem(name, JSON.stringify(row));
    }
    function append(input) {
      const row = normalize(input);
      if (!row) throw Error('format');
      if ((!owner && storage.getItem(claim + version(row))) ||
          records().rows.some(r => key(r) === key(row))) return false;
      keep(row);
      return true;
    }
    function candidates() {
      if (!owner) return [];
      return createStore(storage, null).records().local;
    }
    function migrate(rows) {
      if (!owner) throw Error('login');
      const allowed = new Set(candidates().map(version));
      for (const r of rows) {
        if (!allowed.has(version(r))) continue;
        keep(r);
        storage.setItem(claim + version(r), '1');
      }
    }
    function confirm(remote) {
      if (!owner) throw Error('login');
      const {confirmed, local} = records();
      // Rows are append-only. Fail closed on an incomplete or changed response.
      for (const [k,v] of confirmed) {
        if (!remote.has(k) || version(remote.get(k)) !== version(v)) throw Error('incomplete');
      }
      const body = JSON.stringify([...remote.values()].sort(compare));
      if (storage.getItem(cache) !== body) storage.setItem(cache, body);
      for (const r of local) {
        const stored = remote.get(key(r));
        if (stored && version(stored) === version(r)) storage.removeItem(prefix + version(r));
      }
    }
    return {records, append, candidates, migrate, confirm};
  }

  async function reconcile(store, api, active) {
    const guard = () => { if (!active()) throw Error('session'); };
    guard();
    let remote = await api.read();
    guard();
    const waiting = store.records().pending.filter(r => !remote.has(key(r)));
    for (let i = 0; i < waiting.length; i += 100) {
      guard();
      await api.insert(waiting.slice(i, i + 100));
    }
    if (waiting.length) {
      guard();
      remote = await api.read();
      guard();
      if (waiting.some(r => !remote.has(key(r)))) throw Error('incomplete');
    }
    store.confirm(remote);
    return store.records();
  }
  const shared = {createStore, reconcile, grade, tiers, normalize, fromLegacy, key, namespace, legacy};
  if (typeof module === 'object' && module.exports) module.exports = shared;
  else root.JS7Records = shared;
})(globalThis);
