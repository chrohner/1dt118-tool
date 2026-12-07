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
        reason = thr.has(s) ? `follow: ${s} already in (${thr.get(s)})` : `follow: ${s} joins (${t})`;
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
        reason = thr.has(d) ? `follow: ${d} already in (${thr.get(d)})` : `follow: ${d} joins (${t})`;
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

  /* ---------- v2: ATLAS logs (port of uu-1dt118/data_driven/m2a_study_tools/atlas_convert.py) ---------- */
  // ATLAS preprocessed line, 20 comma-separated fields: 0 time (seconds of the year), 1 dns domain, 2 dns address,
  // 3 pid, 4 parent pid, 5 process image, 6 source ip, 7 source port, 8 destination ip, 9 destination port,
  // 17 file access, 18 file name, 19 tag (-LA audit, -LB browser, -LD dns; '+' if the line contains a malicious label)
  const atlasNorm = p => p.split('/device/harddiskvolume1').join('c:').trim();
  function atlasFields(line) { const f = line.replace(/\n$/, '').split(','); return f.length >= 20 ? f : null; }
  const splitLines = text => text.split(/\r\n|\r|\n/).filter((x, i, a) => !(i === a.length - 1 && x === ''));

  // Seconds to add to DNS times: the first audit connection to the domain's address minus its first DNS answer.
  // Returns { offset, found, why }: found is false when the excerpt lacks the answer or the connection (offset 0).
  function estimateDnsOffset(lines, domain) {
    let answer = null;
    for (const line of lines) { const f = atlasFields(line); if (f && f[19].startsWith('-LD') && f[1] === domain && f[2]) { answer = [parseInt(f[0], 10), f[2]]; break; } }
    if (!answer) return { offset: 0, found: false, why: `no DNS answer for ${domain} in these lines` };
    for (const line of lines) {
      const f = atlasFields(line);
      if (f && f[19].startsWith('-LA') && (f[6] === answer[1] || f[8] === answer[1]) && f[3] !== '' && f[3] !== '0')
        return { offset: parseInt(f[0], 10) - answer[0], found: true, why: `DNS answer ${domain} → ${answer[1]}, first audit connection to it` };
    }
    return { offset: 0, found: false, why: `no audit connection to ${answer[1]} in these lines` };
  }

  // opt: localIp, offset, bothWays (a connection carries data both ways; else only from the side that sent it),
  // dns (resolve edges between a domain and its address). Defaults are the converter's.
  function convertAtlas(lines, opt) {
    opt = Object.assign({ localIp: '192.168.223.128', offset: 0, bothWays: true, dns: true }, opt);
    const events = [], image = new Map(), seenFork = new Set(), labelled = new Set();
    const skipped = { short: 0, browser: 0, noProcess: 0 };
    for (const line of lines) {
      const f = atlasFields(line);
      if (!f) { if (line.trim()) skipped.short++; continue; }
      let t = parseInt(f[0], 10); const tag = f[19];
      if (tag.startsWith('-LD')) t += opt.offset;
      if (tag.startsWith('-LB')) skipped.browser++;
      const ev = [];
      if (f[1] && f[2] && opt.dns) ev.push([t, f[1], f[2], 'resolve'], [t, f[2], f[1], 'resolve']);
      const pid = f[3];
      if (pid && pid !== '0') {
        if (f[5]) image.set(pid, atlasNorm(f[5]));
        const proc = `${image.has(pid) ? image.get(pid) : 'unknown'}_${pid}`;
        const ppid = f[4];
        if (ppid && image.has(ppid) && !seenFork.has(ppid + '\u0001' + pid)) {
          seenFork.add(ppid + '\u0001' + pid);
          ev.push([t, `${image.get(ppid)}_${ppid}`, proc, 'fork']);
        }
        if (f[6] && f[8]) {
          const remote = f[6] === opt.localIp ? f[8] : f[6];
          if (opt.bothWays) ev.push([t, proc, remote, 'send'], [t, remote, proc, 'recv']);
          else if (f[6] === opt.localIp) ev.push([t, proc, remote, 'send']);
          else ev.push([t, remote, proc, 'recv']);
        }
        const acc = f[17], fname = atlasNorm(f[18]);
        if (acc.startsWith('file_') && fname && !acc.includes('attribute')) {
          if (acc.includes('readdata') || acc.includes('execute')) ev.push([t, fname, proc, 'read']);
          if (acc.includes('write')) ev.push([t, proc, fname, 'write']);
        }
      } else if (!tag.startsWith('-LD') && !tag.startsWith('-LB')) skipped.noProcess++;
      for (const e of ev) events.push(e);
      if (tag.endsWith('+')) for (const e of ev) { labelled.add(e[1]); labelled.add(e[2]); }
    }
    return { events: sortLog(events), labelled: Array.from(labelled).sort(str), skipped };
  }

  // A dataset file (datasets/*.js) as a log: events [t, source, sink, op] in the exporter's (sorted) order.
  function decodeDataset(ds) {
    const out = new Array(ds.ev.length / 4);
    for (let i = 0, j = 0; i < ds.ev.length; i += 4, j++) out[j] = [ds.base + ds.ev[i], ds.ents[ds.ev[i + 1]], ds.ents[ds.ev[i + 2]], ds.ops[ds.ev[i + 3]]];
    return out;
  }
  // Entities whose name contains one of the labels: the strict ground truth of plan §13.5.
  const strictTruth = (log, labels) => entities(log).filter(x => labels.some(l => x.includes(l)));

  // Backtrack from the symptom's last event together with a forward track from its first (plan §13.5).
  function traceBoth(log, s) {
    const ts = log.filter(e => e[1] === s || e[2] === s).map(e => e[0]);
    if (!ts.length) return { entities: [], events: [] };
    const b = backtrack(log, s, ts.reduce((x, y) => Math.max(x, y))), f = forwardtrack(log, s, ts.reduce((x, y) => Math.min(x, y)));
    const ents = new Set(b.entities.concat(f.entities)), evs = new Set(b.events.concat(f.events));
    return { entities: Array.from(ents).sort(str), events: sortLog(Array.from(evs)), back: b, fwd: f };
  }
  function recall(found, truth) {
    if (!truth.length) return null;
    const f = new Set(found); return truth.filter(x => f.has(x)).length / truth.length;
  }
  // Keep each event, in the sorted order, with probability keep (the exporter's sampling, same random numbers).
  function sample(log, keep, seed) { const rnd = mulberry32(seed >>> 0); return sortLog(log).filter(() => rnd() < keep); }
  // King and Chen's filter as in plan §13.5: ignore reads of system libraries.
  const filterSystemReads = log => log.filter(e => !(e[3] === 'read' && (e[1].endsWith('.dll') || e[1].includes('/windows/'))));
  // StreamSpot samples: edges [source id, source type, sink id, sink type, edge type] as nodes and links
  // (one link per directed pair, with its edges counted by edge type)
  function sampleGraph(edges) {
    const nodes = new Map(), links = new Map();
    const node = (id, ty) => { let n = nodes.get(id); if (!n) { n = { id, type: ty, deg: 0 }; nodes.set(id, n); } n.deg++; return n; };
    for (const [s, st, d, dt, e] of edges) {
      node(s, st); node(d, dt);
      const k = s + '>' + d; let l = links.get(k); if (!l) { l = { s, d, n: 0, types: {} }; links.set(k, l); }
      l.n++; l.types[e] = (l.types[e] || 0) + 1;
    }
    return { nodes: [...nodes.values()], links: [...links.values()] };
  }
  // a force layout with a seeded start, so that the same sample is always drawn the same way; returns {id: [x, y]} in [0, 1]
  function forceLayout(g, seed, iters) {
    const rnd = mulberry32(seed || 1), n = g.nodes.length, idx = new Map(g.nodes.map((v, i) => [v.id, i]));
    const x = g.nodes.map(() => rnd()), y = g.nodes.map(() => rnd()), k = Math.sqrt(1 / Math.max(1, n)), its = iters || 300;
    const E = g.links.filter(l => l.s !== l.d).map(l => [idx.get(l.s), idx.get(l.d)]);
    for (let it = 0; it < its; it++) {
      const dx = new Float64Array(n), dy = new Float64Array(n), temp = 0.1 * (1 - it / its) + 0.002;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let ux = x[i] - x[j], uy = y[i] - y[j], d2 = ux * ux + uy * uy;
        if (d2 < 1e-9) { ux = 1e-3 * (i - j); uy = 1e-3; d2 = ux * ux + uy * uy; }
        const f = k * k / d2; dx[i] += ux * f; dy[i] += uy * f; dx[j] -= ux * f; dy[j] -= uy * f;
      }
      for (const [a, b] of E) {
        const ux = x[a] - x[b], uy = y[a] - y[b], d = Math.sqrt(ux * ux + uy * uy) || 1e-6, f = d / k;
        dx[a] -= ux * f; dy[a] -= uy * f; dx[b] += ux * f; dy[b] += uy * f;
      }
      for (let i = 0; i < n; i++) {
        dx[i] += (0.5 - x[i]) * 0.05; dy[i] += (0.5 - y[i]) * 0.05;   // gravity: keeps separate pieces in view
        const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1, m = Math.min(d, temp);
        x[i] += dx[i] / d * m; y[i] += dy[i] / d * m;
      }
    }
    const [x0, x1, y0, y1] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
    const out = {}; g.nodes.forEach((v, i) => { out[v.id] = [(x[i] - x0) / ((x1 - x0) || 1), (y[i] - y0) / ((y1 - y0) || 1)]; });
    return out;
  }
  // scope (ATLAS names): which entity types and which named entities the record covers. An event is kept only if
  // both its entities are in scope, as if the unmonitored part had never been recorded.
  const SCOPE_CLASSES = ['process', 'system file', 'other file', 'address', 'domain'];
  const entityClass = x => /^\d+\.\d+\.\d+\.\d+$/.test(x) ? 'address' : /_\d+$/.test(x) ? 'process' : !x.includes('/') ? 'domain'
    : /^c:\/(windows|program files|programdata)\//.test(x) ? 'system file' : 'other file';
  function scopeFilter(log, hideClasses, hideNames) {
    const hc = new Set(hideClasses || []), hn = (hideNames || []).filter(Boolean);
    if (!hc.size && !hn.length) return log;
    const memo = new Map(), out = x => { let r = memo.get(x); if (r === undefined) { r = hc.has(entityClass(x)) || hn.some(n => x.includes(n)); memo.set(x, r); } return r; };
    return log.filter(e => !out(e[1]) && !out(e[2]));
  }

  /* ---------- v2: graph-level detection on StreamSpot (MAGIC's evaluate_batch_level_using_knn) ---------- */
  function shuffled(ids, seed) {
    ids = ids.slice(); const rnd = mulberry32(seed >>> 0);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids;
  }
  function scaleFeatures(m, scale) {
    if (scale === 'log') return m.map(r => r.map(v => Math.log1p(v)));
    if (scale === 'share') return m.map(r => { let s = 0; for (const v of r) s += v; return r.map(v => v / s); });
    return m.map(r => r.map(Number));
  }
  // ROC AUC as the Mann-Whitney statistic, ties counted half.
  function rocAuc(score, y) {
    const pos = [], neg = []; score.forEach((s, i) => (y[i] ? pos : neg).push(s));
    let gt = 0; for (const p of pos) for (const n of neg) gt += (p > n) + 0.5 * (p === n);
    return gt / (pos.length * neg.length);
  }
  // m: one row of counts per graph; attack(g) tells the ground truth. Training uses benign graphs only.
  // Returns per repeat the AUC, and for the first repeat the scores (for the plots and the threshold choice).
  function knnEval(m, opt) {
    opt = Object.assign({ scale: 'share', train: 400, repeats: 20, seed: 1, k: null, attack: g => g >= 300 && g <= 399 }, opt);
    const x = scaleFeatures(m, opt.scale), n = x.length, dim = x[0].length;
    const benign = [], attack = []; for (let g = 0; g < n; g++) (opt.attack(g) ? attack : benign).push(g);
    const k = opt.k || Math.max(2, Math.min(Math.floor(opt.train * 0.02), 10));
    const aucs = []; let first = null;
    for (let r = 0; r < opt.repeats; r++) {
      const b = shuffled(benign, opt.seed + r), tr = b.slice(0, opt.train), te = b.slice(opt.train).concat(attack);
      const mu = new Array(dim).fill(0), sd = new Array(dim).fill(0);
      for (let j = 0; j < dim; j++) { let s = 0; for (const g of tr) s += x[g][j]; mu[j] = s / tr.length; }
      for (let j = 0; j < dim; j++) { let s = 0; for (const g of tr) s += (x[g][j] - mu[j]) ** 2; sd[j] = Math.sqrt(s / tr.length) + 1e-6; }
      const z = new Map(); for (const g of tr.concat(te)) z.set(g, x[g].map((v, j) => (v - mu[j]) / sd[j]));
      const knn = g => {
        const zg = z.get(g), d = tr.map(h => { const zh = z.get(h); let s = 0; for (let j = 0; j < dim; j++) s += (zg[j] - zh[j]) ** 2; return Math.sqrt(s); });
        d.sort((a, c) => a - c); let s = 0; for (let i = 0; i < k; i++) s += d[i]; return s / k;
      };
      const trainScore = tr.map(knn); let s = 0; for (const v of trainScore) s += v;
      const meanD = s / tr.length * k / (k - 1);
      const score = te.map(g => knn(g) / meanD), y = te.map(g => opt.attack(g) ? 1 : 0);
      aucs.push(rocAuc(score, y));
      if (r === 0) first = { train: tr, test: te, score, y, trainScore: trainScore.map(v => v / meanD), k };
    }
    return { aucs, k, first };
  }
  // Precision, recall and F1 of "score > threshold"; and the threshold with the best F1 on the given scores.
  function prf(score, y, thr) {
    let tp = 0, fp = 0, fn = 0; score.forEach((s, i) => { if (s > thr) { if (y[i]) tp++; else fp++; } else if (y[i]) fn++; });
    const p = tp + fp ? tp / (tp + fp) : 0, r = tp + fn ? tp / (tp + fn) : 0;
    return { tp, fp, fn, precision: p, recall: r, f1: p + r ? 2 * p * r / (p + r) : 0, thr };
  }
  function bestF1(score, y) {
    let best = null; for (const t of Array.from(new Set(score)).sort((a, b) => a - b)) { const m = prf(score, y, t - 1e-12); if (!best || m.f1 > best.f1) best = m; }
    return best;
  }

  /* ---------- v2: helpers for the shipped data ---------- */
  // 32-bit FNV-1a over the UTF-8 bytes (the exporter's fnv1a): a fingerprint of a converted log.
  function fnv1a(text) {
    let h = 0x811C9DC5; for (const b of new TextEncoder().encode(text)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    return h >>> 0;
  }
  const eventsText = log => log.map(e => `${e[0]},${e[1]},${e[2]},${e[3]}\n`).join('');
  // Text the exporter stored as gzip + base64 (the raw ATLAS excerpts). Needs DecompressionStream (browsers since
  // 2023, node 18).
  async function gunzip64(b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }

  const PL = { cmp, sortLog, backtrack, forwardtrack, untimedAncestors, untimedDescendants, untimedEvents, btSteps, fwSteps,
    backtrackHops, partition, drop, windowed, entities, kind, objType, etype, procOf, edgeKey, RULES, runRule,
    mulberry32, split, evaluate, parseCSV,
    atlasFields, atlasNorm, splitLines, estimateDnsOffset, convertAtlas, decodeDataset, strictTruth, traceBoth, recall, sample,
    filterSystemReads, sampleGraph, forceLayout, SCOPE_CLASSES, entityClass, scopeFilter, shuffled, scaleFeatures, rocAuc, knnEval, prf, bestF1, fnv1a, eventsText, gunzip64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = PL; else root.PL = PL;
})(typeof window !== 'undefined' ? window : globalThis);
