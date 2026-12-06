/* core.js - the logic of Provenance Lab, no dependencies; runs in the browser (window.PL) and in node (require).
   Tracing is a port of uu-1dt118/data_driven/m2a_portal_backtrack.py and m2a_day_log.py (bt_steps, etype),
   which are the oracle: test.js checks every result the slides show against them.

   An event is [t, source, sink, op] (an optional 5th field is the ground-truth label, 1 = attack).
   Edges follow information flow: source -> sink. Events are processed in the order of Python's sorted()
   on the tuple (t, source, sink, op), so events with equal times are handled the same way as in the oracle. */
(function (root) {
  'use strict';

  const str = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  function cmp(a, b) { return a[0] - b[0] || str(a[1], b[1]) || str(a[2], b[2]) || str(a[3], b[3]); }
  const sortLog = log => log.slice().sort(cmp);
  const uniqSorted = xs => Array.from(new Set(xs)).sort(str);

  /* ---------- tracing (m2a_portal_backtrack.py) ---------- */

  // Objects and events that could have affected obj by time t0. Returns entities (sorted names),
  // times (sorted event times, as the Python prints them), events (the kept events) and thr (thresholds).
  function backtrack(log, obj, t0) {
    const thr = new Map([[obj, t0]]), kept = [];
    const ev = sortLog(log).reverse();
    for (const e of ev) {
      const [t, s, d] = e;
      if (thr.has(d) && t <= thr.get(d)) {
        kept.push(e);
        thr.set(s, thr.has(s) ? Math.max(thr.get(s), t) : t);
      }
    }
    return result(thr, kept);
  }

  // Objects and events that obj could have affected from time t0.
  function forwardtrack(log, obj, t0) {
    const thr = new Map([[obj, t0]]), kept = [];
    for (const e of sortLog(log)) {
      const [t, s, d] = e;
      if (thr.has(s) && t >= thr.get(s)) {
        kept.push(e);
        thr.set(d, thr.has(d) ? Math.min(thr.get(d), t) : t);
      }
    }
    return result(thr, kept);
  }

  function result(thr, kept) {
    kept = sortLog(kept);
    return { entities: Array.from(thr.keys()).sort(str), times: kept.map(e => e[0]), events: kept, thr: Object.fromEntries(thr) };
  }

  // Plain reachability, ignoring time (frame 10's error). Ancestors exclude obj itself unless it is on a cycle,
  // as in the Python; for display the tool adds obj.
  function untimedAncestors(log, obj) { return reach(log, obj, 2, 1); }
  function untimedDescendants(log, obj) { return reach(log, obj, 1, 2); }
  function reach(log, obj, from, to) {
    const nb = new Map();
    for (const e of log) { if (!nb.has(e[from])) nb.set(e[from], new Set()); nb.get(e[from]).add(e[to]); }
    const seen = new Set(), stack = [obj];
    while (stack.length) for (const p of nb.get(stack.pop()) || []) if (!seen.has(p)) { seen.add(p); stack.push(p); }
    return Array.from(seen).sort(str);
  }
  // events that lie on some untimed path into (or out of) obj
  function untimedEvents(log, obj, dir) {
    const set = new Set(dir === 'back' ? untimedAncestors(log, obj) : untimedDescendants(log, obj)); set.add(obj);
    return sortLog(log.filter(e => set.has(e[1]) && set.has(e[2])));
  }

  // The reverse scan one event at a time, with the reason for each decision (m2a_day_log.bt_steps).
  function btSteps(log, obj, t0) {
    const thr = new Map([[obj, t0]]), kept = [], steps = [];
    for (const e of sortLog(log).reverse()) {
      const [t, s, d] = e;
      let status, reason;
      if (thr.has(d) && t <= thr.get(d)) {
        kept.push(t);
        reason = thr.has(s) ? `keep: ${s} already in` : `keep: ${s} joins (${t})`;
        if (!thr.has(s)) thr.set(s, t);
        status = 'now';
      } else if (!thr.has(d)) { status = 'skip'; reason = `skip: sink ${d} not in the trace`; }
      else { status = 'skip'; reason = `skip: too late for ${d} (${thr.get(d)})`; }
      steps.push({ t, s, d, op: e[3], ev: e, status, reason, thr: Object.fromEntries(thr), kept: kept.slice().sort((a, b) => a - b) });
    }
    return steps;
  }

  // The forward scan one event at a time (same rule, mirrored).
  function fwSteps(log, obj, t0) {
    const thr = new Map([[obj, t0]]), kept = [], steps = [];
    for (const e of sortLog(log)) {
      const [t, s, d] = e;
      let status, reason;
      if (thr.has(s) && t >= thr.get(s)) {
        kept.push(t);
        reason = thr.has(d) ? `keep: ${d} already in` : `keep: ${d} joins (${t})`;
        if (!thr.has(d)) thr.set(d, t);
        status = 'now';
      } else if (!thr.has(s)) { status = 'skip'; reason = `skip: source ${s} not in the trace`; }
      else { status = 'skip'; reason = `skip: too early for ${s} (${thr.get(s)})`; }
      steps.push({ t, s, d, op: e[3], ev: e, status, reason, thr: Object.fromEntries(thr), kept: kept.slice().sort((a, b) => a - b) });
    }
    return steps;
  }

  // Backtrack that also records each entity's distance (in edges) from obj, and stops at maxHops.
  function backtrackHops(log, obj, t0, maxHops) {
    const thr = new Map([[obj, t0]]), hop = new Map([[obj, 0]]);
    for (const [t, s, d] of sortLog(log).reverse()) {
      if (thr.has(d) && t <= thr.get(d) && hop.get(d) < maxHops) {
        if (!thr.has(s)) { thr.set(s, t); hop.set(s, hop.get(d) + 1); }
        else if (hop.get(d) + 1 < hop.get(s)) hop.set(s, hop.get(d) + 1);
      }
    }
    return hop;
  }

  /* ---------- the view (m2a_portal_backtrack.py: partition, drop; m2a_day_log.py: window) ---------- */

  // Split process proc into units procu1, procu2, ... over the given inclusive time intervals.
  function partition(log, units, proc = 'w1') {
    const unit = t => { for (let k = 0; k < units.length; k++) if (units[k][0] <= t && t <= units[k][1]) return proc + 'u' + (k + 1); return proc; };
    return log.map(e => { const c = e.slice(); if (c[1] === proc) c[1] = unit(c[0]); if (c[2] === proc) c[2] = unit(c[0]); return c; });
  }
  const drop = (log, ops) => log.filter(e => !ops.has(e[3]));
  const windowed = (log, a, b) => log.filter(e => a <= e[0] && e[0] < b);       // [a, b), as m2a_day_log.window
  const entities = log => uniqSorted(log.flatMap(e => [e[1], e[2]]));

  /* ---------- edge types (m2a_day_log.etype): what a rarity rule counts ---------- */

  function kind(x) {
    if (x === 'w1' || x === 'w2') return 'php-fpm';
    if (x.startsWith('sh')) return 'sh';
    if (x === 'cron') return 'cron';
    return null;
  }
  function objType(x) {
    if (x === 'sockDB' || x === 'db') return 'socket:db';          // the slides' name since 2026-12-06; 'db' kept for older CSV files
    if (x.startsWith('sockB')) return 'socket:backup';
    if (x.startsWith('sock')) return 'socket:external';
    if (x.endsWith('.php')) return 'file:php';
    if (x.endsWith('.csv')) return 'file:csv';
    return 'process';
  }
  // (process name, operation, object type); the process is the sink of a recv or read, else the source
  function etype(e) {
    const [, s, d, op] = e;
    const [proc, other] = (op === 'recv' || op === 'read') ? [d, s] : [s, d];
    return [kind(proc), op, objType(other)];
  }
  const procOf = e => (e[3] === 'recv' || e[3] === 'read') ? e[2] : e[1];

  /* ---------- detection rules ---------- */
  // Each rule takes the whole timeline (all days, in order) and returns, per day, the indices of the flagged
  // events in that day's log, and whether the day is scored (a rarity rule needs N earlier days).

  const isSock = x => objType(x) === 'socket:external' || objType(x) === 'socket:backup';   // the database connection is one long-lived socket
  function edgeKey(e, naming, day) {
    if (naming === 'type') return etype(e).map(String).join(' ');
    const id = x => (naming === 'address' && isSock(x)) ? `${x}#${day}:${e[0]}` : x;   // every connection new
    return `${id(e[1])} ${e[3]} ${id(e[2])}`;
  }

  const RULES = {
    rare: {
      name: 'Rare edge type',
      params: { k: 3, N: 30, naming: 'type' },
      run(days, p) {
        const sets = days.map(d => new Set(d.log.map(e => edgeKey(e, p.naming, d.day))));
        return days.map((d, i) => {
          if (i < p.N) return { scored: false, flags: [] };
          const flags = [];
          d.log.forEach((e, j) => {
            const key = edgeKey(e, p.naming, d.day);
            let n = 0; for (let h = i - p.N; h < i; h++) if (sets[h].has(key)) n++;
            if (n < p.k) flags.push(j);
          });
          return { scored: true, flags };
        });
      }
    },
    signature: {
      name: 'Signature on edge type',
      params: { proc: 'php-fpm', op: 'write', obj: 'file:csv', from: 0, to: 24 },
      run(days, p) {
        return days.map(d => ({ scored: true, flags: d.log.reduce((acc, e, j) => {
          const [k, op, o] = etype(e), h = e[0] / 3600;
          if (k === p.proc && op === p.op && o === p.obj && h >= p.from && h < p.to) acc.push(j);
          return acc; }, []) }));
      }
    },
    path: {
      name: 'Read-then-send path',
      params: { W: 10, hops: 2, obj: 'file:csv', sink: 'socket:external' },
      run(days, p) {
        return days.map(d => {
          const log = sortLog(d.log), flags = [];
          d.log.forEach((e, j) => {
            if (e[3] !== 'send' || objType(e[2]) !== p.sink) return;
            const sub = log.filter(x => x[0] >= e[0] - 60 * p.W && x[0] <= e[0]);
            const hop = backtrackHops(sub, e[2], e[0], p.hops);
            for (const x of hop.keys()) if (x !== e[2] && objType(x) === p.obj) { flags.push(j); break; }
          });
          return { scored: true, flags };
        });
      }
    },
    volume: {
      name: 'Volume per process',
      params: { proc: 'php-fpm', op: 'recv', n: 8, W: 5 },
      run(days, p) {
        return days.map(d => {
          const by = new Map();
          d.log.forEach((e, j) => {
            if (e[3] !== p.op || kind(procOf(e)) !== p.proc) return;
            const k = procOf(e); if (!by.has(k)) by.set(k, []); by.get(k).push(j);
          });
          const flags = [];
          for (const js of by.values()) {
            js.sort((a, b) => d.log[a][0] - d.log[b][0] || a - b);
            let lo = 0;
            js.forEach((j, i) => {
              while (d.log[js[lo]][0] <= d.log[j][0] - 60 * p.W) lo++;
              if (i - lo + 1 > p.n) flags.push(j);
            });
          }
          return { scored: true, flags: flags.sort((a, b) => a - b) };
        });
      }
    }
  };

  function runRule(id, days, params) { return RULES[id].run(days, Object.assign({}, RULES[id].params, params)); }

  /* ---------- train / test split and evaluation ---------- */

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // Returns a Set of training day numbers; the other days are the test set.
  function split(days, opt) {
    if (opt.mode === 'random') {
      const ids = days.map(d => d.day), rnd = mulberry32(opt.seed >>> 0);
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      return new Set(ids.slice(0, Math.round(opt.frac * ids.length)));
    }
    return new Set(days.filter(d => d.day <= opt.cut).map(d => d.day));
  }

  // Metrics over the scored days in `which` (a Set of day numbers).
  function evaluate(days, res, which) {
    const m = { days: 0, unscored: 0, attackDays: 0, benignDays: 0, tp: 0, fp: 0, fn: 0, fpOnBenign: 0,
      detectedDays: 0, beforeTransfer: 0, transfers: 0, perDay: [] };
    days.forEach((d, i) => {
      if (!which.has(d.day)) return;
      if (!res[i].scored) { m.unscored++; return; }
      m.days++;
      const flagged = new Set(res[i].flags);
      let tp = 0, fp = 0, fn = 0, first = null;
      d.log.forEach((e, j) => {
        const f = flagged.has(j);
        if (f && e[4]) { tp++; if (first === null || e[0] < first) first = e[0]; }
        else if (f) fp++; else if (e[4]) fn++;
      });
      m.tp += tp; m.fp += fp; m.fn += fn;
      if (d.kind === 'attack') {
        m.attackDays++;
        if (tp) m.detectedDays++;
        if (d.exfil !== null) { m.transfers++; if (first !== null && first <= d.exfil) m.beforeTransfer++; }   // in time: at or before the transfer
      } else { m.benignDays++; m.fpOnBenign += fp; }
      m.perDay.push({ day: d.day, kind: d.kind, tp, fp, fn, first, exfil: d.exfil, lead: (first !== null && d.exfil !== null) ? d.exfil - first : null });
    });
    m.alerts = m.tp + m.fp;
    m.precision = m.alerts ? m.tp / m.alerts : null;
    m.recall = (m.tp + m.fn) ? m.tp / (m.tp + m.fn) : null;
    m.fpPerBenignDay = m.benignDays ? m.fpOnBenign / m.benignDays : null;
    return m;
  }

  /* ---------- reading a CSV log ---------- */
  // Accepts lines "t,source,sink,op" (optionally a 5th column label 0/1); a header line is skipped.
  function parseCSV(text) {
    const log = [], errors = [];
    text.split(/\r?\n/).forEach((line, i) => {
      line = line.trim(); if (!line || line.startsWith('#')) return;
      const f = line.split(',').map(x => x.trim());
      if (i === 0 && isNaN(+f[0])) return;
      if (f.length < 4 || f[0] === '' || isNaN(+f[0]) || !f[1] || !f[2] || !f[3]) { errors.push(`line ${i + 1}: ${line}`); return; }
      const e = [+f[0], f[1], f[2], f[3]]; if (f.length > 4) e.push(+f[4] ? 1 : 0); log.push(e);
    });
    return { log, errors };
  }

  const PL = { cmp, sortLog, backtrack, forwardtrack, untimedAncestors, untimedDescendants, untimedEvents, btSteps, fwSteps,
    backtrackHops, partition, drop, windowed, entities, kind, objType, etype, procOf, edgeKey, RULES, runRule,
    mulberry32, split, evaluate, parseCSV };
  if (typeof module !== 'undefined' && module.exports) module.exports = PL; else root.PL = PL;
})(typeof window !== 'undefined' ? window : globalThis);
