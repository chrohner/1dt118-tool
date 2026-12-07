/* ui-real.js - tabs 4 (ATLAS) and 5 (StreamSpot): drawing and interaction only. The converter, the traces, the
   sampling and the kNN detector are in core.js, which test-datasets.js checks against the course's Python.
   The data files in datasets/ are loaded when a tab first needs them (script tags, so file:// works). */
(function () {
  'use strict';
  const PL = window.PL, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const fmtN = n => n.toLocaleString('en-US');
  const pct = x => x === null || x === undefined ? '—' : (100 * x).toFixed(0) + ' %';
  const press = (sel, attr, val) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', b.dataset[attr] === val));

  function load(name) {
    return new Promise((resolve, reject) => {
      if (window.PL_DS && window.PL_DS[name]) return resolve(window.PL_DS[name]);
      const s = document.createElement('script');
      s.src = `datasets/${name}.js`;
      s.onload = () => window.PL_DS && window.PL_DS[name] ? resolve(window.PL_DS[name]) : reject(new Error(`datasets/${name}.js has no data`));
      s.onerror = () => reject(new Error(`datasets/${name}.js could not be loaded`));
      document.head.appendChild(s);
    });
  }

  /* ======================= tab 4: ATLAS ======================= */
  // ATLAS stamps an event with seconds counted from day 1 of 2018 (1 January is day 1): 26,770,886 is 11-05 20:21:26.
  const at = t => { const d = new Date(Date.UTC(2018, 0, 1) + (t - 86400) * 1000);
    return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
  const dur = s => { const a = Math.abs(s); return (s < 0 ? '−' : '') + (a >= 3600 ? (a / 3600).toFixed(1) + ' h' : a >= 60 ? Math.round(a / 60) + ' min' : a + ' s'); };
  const OPS6 = ['read', 'write', 'send', 'recv', 'fork', 'resolve'];
  const isProc = x => /_\d+$/.test(x) && !/^\d+\.\d+\.\d+\.\d+/.test(x);
  const shortName = x => { const b = x.includes('/') ? x.slice(x.lastIndexOf('/', x.length - 2) + 1) : x; return b.length > 28 ? b.slice(0, 13) + '…' + b.slice(-13) : b; };
  const logForm = e => { const [s, o] = (e[3] === 'recv' || e[3] === 'read') ? [e[2], e[1]] : [e[1], e[2]]; return `${s} ${e[3]} ${o}`; };
  const DEFAULT_CONV = { localIp: '192.168.223.128', domain: '0xalsaheel.com', offsetMode: 'auto', offset: 0, bothWays: true, dns: true, labels: '0xalsaheel.com 192.168.223.3 payload.exe' };
  const START = { all: 'whole record', '-3600': 'from 1 h before', '-600': 'from 10 min before', '120': 'from 2 min after', '600': 'from 10 min after' };

  const A = { src: 'S1', data: null, raw: {}, conv: Object.assign({}, DEFAULT_CONV), dp: '192.168.223.3', dir: 'both', ops: new Set(OPS6),
    start: 'all', keep: 100, seed: 1, sys: false, scope: new Set(), hide: '', truth: 'strict', zoom: 'attack', runs: [], filter: '', sel: null, busy: false, err: null, memo: null };

  // the data: { key, name, note, log, labels, loose, symptom, attackStart, report }
  let req = 0;
  async function getData() {
    if (A.data && A.data.key === dataKey()) return A.data;
    const mine = ++req, key = dataKey();
    const d = await buildData(key);
    if (mine !== req || key !== dataKey()) throw new Error('superseded');   // another source was chosen meanwhile
    A.data = d; A.ops = new Set(OPS6); A.memo = null;
    if (!d.ents.includes(A.dp)) A.dp = d.ents.includes(d.symptom) ? d.symptom : d.ents[0];
    return d;
  }
  async function buildData(key) {
    if (/^S\d$/.test(A.src)) {
      const ds = await load('atlas-' + A.src), log = PL.decodeDataset(ds);
      return finish({ key, name: `ATLAS ${A.src}`, note: ds.note, source: ds.source, log, labels: ds.labels, loose: ds.loose, symptom: ds.symptom, shipped: true,
        report: `${fmtN(ds.lines)} log lines, converted with the course converter's defaults (this host ${ds.localIp}, connections both ways, DNS edges, DNS clock offset ${fmtN(ds.offset)} s = ${dur(ds.offset)}${ds.offsetEstimated !== undefined && ds.offsetEstimated !== ds.offset ? `, checked by hand; the converter's own estimate, ${fmtN(ds.offsetEstimated)} s, is wrong here: see the note` : ''}).` });
    } else {
      let lines;
      if (A.src === 'file') lines = A.raw.file.lines;
      else {
        const key = A.src.split(':')[1];
        if (!A.raw[key]) { const r = await load('atlas-S1-raw'); A.raw[key] = PL.splitLines(await PL.gunzip64(r[key].gz)); }
        lines = A.raw[key];
      }
      const c = A.conv, est = PL.estimateDnsOffset(lines, c.domain), offset = c.offsetMode === 'auto' ? est.offset : +c.offset;
      const cv = PL.convertAtlas(lines, { localIp: c.localIp, offset, bothWays: c.bothWays, dns: c.dns });
      if (!cv.events.length) throw new Error(`${fmtN(lines.length)} lines, 0 events: no audit line with a process (${fmtN(cv.skipped.browser)} browser lines, ${fmtN(cv.skipped.noProcess)} audit lines without a process${c.dns ? '' : ', DNS edges off'}).`);
      const labels = c.labels.split(/\s+/).filter(Boolean);
      const sk = cv.skipped, name = A.src === 'file' ? A.raw.file.name : (A.src === 'raw:window' ? 'S1, the attack window' : 'S1, from 2 min after the attack began');
      return finish({ key, name, log: cv.events, labels, loose: cv.labelled, symptom: '192.168.223.3', shipped: false,
        note: A.src === 'file' ? 'Your file, converted in the browser. Nothing is sent anywhere. If it is an excerpt, a trace ends at its edges without warning.' : (A.src === 'raw:window'
          ? 'Raw lines of S1\'s preprocessed log, from 10 min before the first audit line that names the attacker\'s address to 5 min after its last, plus the DNS lines for the attacker\'s domain.'
          : 'The same lines, but the audit record starts 2 min after the attack began (the first converted event of the attacker\'s address), as on a host where auditing was switched on late; the DNS lines are kept. Recall falls to 4 of 6, as in the plan\'s row. The clock offset is estimated at 250,244 s instead of 250,093 s: the first connection to the attacker\'s address is not in the excerpt, so the estimate uses a later one. A partial log also biases the converter\'s own assumptions.') +
          ' A trace on an excerpt ends at the excerpt\'s edges without warning.',
        report: `${fmtN(lines.length)} lines → ${fmtN(cv.events.length)} events. Not converted: ${fmtN(sk.browser)} browser lines (-LB), ${fmtN(sk.noProcess)} audit lines without a process${sk.short ? `, ${fmtN(sk.short)} lines with fewer than 20 fields` : ''}. ` +
          `DNS clock offset ${c.offsetMode === 'auto' ? (est.found ? `estimated: ${fmtN(est.offset)} s (${dur(est.offset)}), from the ${est.why}` : `not estimated (${est.why}); 0 used`) : `set by you: ${fmtN(offset)} s`}. ` +
          `${cv.labelled.length} entities appear on labelled lines.` });
    }
  }
  function dataKey() { return A.src + (A.src.startsWith('S') ? '' : JSON.stringify(A.conv) + (A.src === 'file' && A.raw.file ? '#' + A.raw.file.id : '')); }
  function finish(d) {
    d.ents = PL.entities(d.log);
    d.strict = PL.strictTruth(d.log, d.labels);
    const ts = d.log.filter(e => e[1] === d.symptom || e[2] === d.symptom).map(e => e[0]);
    d.attackStart = ts.length ? ts.reduce((a, b) => Math.min(a, b)) : d.log[0][0];
    d.attackEnd = ts.length ? ts.reduce((a, b) => Math.max(a, b)) : d.log[d.log.length - 1][0];
    return d;
  }
  function viewOf(d) {
    let v = d.log;
    if (A.ops.size < OPS6.length) v = v.filter(e => A.ops.has(e[3]));
    if (A.start !== 'all') v = v.filter(e => e[0] >= d.attackStart + (+A.start));
    if (A.sys) v = PL.filterSystemReads(v);
    if (A.scope.size || hideNames().length) v = PL.scopeFilter(v, [...A.scope], hideNames());
    if (A.keep < 100) v = PL.sample(v, A.keep / 100, A.seed);
    return v;
  }
  const hideNames = () => A.hide.split(',').map(x => x.trim()).filter(Boolean);
  const CLASS_NAMES = { process: 'processes', 'system file': 'system files', 'other file': 'other files', address: 'network addresses', domain: 'domain names' };
  function traceOf(v, dp, dir) {
    const ts = v.filter(e => e[1] === dp || e[2] === dp).map(e => e[0]);
    if (!ts.length) return null;
    const t0 = ts.reduce((a, b) => Math.min(a, b)), t1 = ts.reduce((a, b) => Math.max(a, b));
    if (dir === 'both') { const r = PL.traceBoth(v, dp); return { entities: r.entities, events: r.events, back: new Set(r.back.entities), fwd: new Set(r.fwd.entities), t0, t1 }; }
    const r = dir === 'back' ? PL.backtrack(v, dp, t1) : PL.forwardtrack(v, dp, t0);
    const s = new Set(r.entities);
    return { entities: r.entities, events: r.events, back: dir === 'back' ? s : new Set([dp]), fwd: dir === 'fwd' ? s : new Set([dp]), t0, t1 };
  }
  const truthOf = d => A.truth === 'strict' ? d.strict : d.loose;
  function describe() {
    const v = [];
    if (A.ops.size < OPS6.length) v.push('without ' + OPS6.filter(o => !A.ops.has(o)).join(', '));
    if (A.start !== 'all') v.push(START[A.start]);
    if (A.sys) v.push('no system-library reads');
    if (A.scope.size) v.push('without ' + [...A.scope].map(c => CLASS_NAMES[c]).join(', '));
    if (hideNames().length) v.push('not monitored: ' + hideNames().join(', '));
    if (A.keep < 100) v.push(`${A.keep} % of events (seed ${A.seed})`);
    return v.length ? v.join(', ') : 'everything recorded';
  }
  function compute(d) {
    const key = [d.key, A.dp, A.dir, [...A.ops].sort(), A.start, A.keep, A.seed, A.sys, [...A.scope].sort(), hideNames()].join('|');
    if (A.memo && A.memo.key === key) return A.memo;
    const view = viewOf(d), tr = traceOf(view, A.dp, A.dir);
    A.memo = { key, view, tr, viewEnts: new Set(PL.entities(view)) };
    return A.memo;
  }

  async function renderAtlas() {
    press('[data-src]', 'src', A.src); press('[data-adir]', 'adir', A.dir); press('[data-truth]', 'truth', A.truth); press('[data-zoom]', 'zoom', A.zoom);
    let d;
    try { if (!A.data || A.data.key !== dataKey()) $('a-summary').innerHTML = '<p class="prog">Loading and converting&hellip;</p>'; d = await getData(); }
    catch (err) {
      if (err.message === 'superseded') return;
      $('a-summary').innerHTML = `<p class="err">${esc(err.message)}</p>`;
      ['a-truth', 'a-runs', 'a-events', 'a-node', 'a-report'].forEach(id => $(id).innerHTML = ''); $('a-graph').innerHTML = ''; $('a-time').innerHTML = ''; $('a-graphnote').textContent = '';
      return;
    }
    const shipped = d.shipped;
    $('a-note').innerHTML = esc(d.note) + (d.source ? ` <span class="hint">Source: ${esc(d.source)}.</span>` : '');
    $('a-convcard').hidden = shipped;
    if (!shipped) {
      const c = A.conv;
      $('a-ip').value = c.localIp; $('a-dom').value = c.domain; $('a-offmode').value = c.offsetMode; $('a-off').value = c.offset;
      $('a-off').disabled = c.offsetMode === 'auto'; $('a-both').checked = c.bothWays; $('a-dns').checked = c.dns; $('a-labels').value = c.labels;
      $('a-report').innerHTML = `<p class="hint">${esc(d.report)}</p>`;
    }
    $('a-ops').innerHTML = OPS6.filter(op => !A.ops.has(op) || d.log.some(e => e[3] === op)).map(op => `<label><input type="checkbox" data-aop="${op}" ${A.ops.has(op) ? 'checked' : ''}>${op}</label>`).join('');
    $('a-start').value = A.start; $('a-keep').value = A.keep; $('a-keepo').textContent = A.keep + ' %'; $('a-seed').value = A.seed; $('a-seed').disabled = A.keep >= 100; $('a-sys').checked = A.sys;
    if ($('a-scope').dataset.key !== d.key) {
      const n = {}; for (const x of d.ents) { const c = PL.entityClass(x); n[c] = (n[c] || 0) + 1; }
      $('a-scope').innerHTML = PL.SCOPE_CLASSES.map(c => `<label title="${c === 'system file' ? 'under c:/windows, c:/program files, c:/programdata' : c === 'other file' ? 'every other path, such as c:/users/...' : ''}"><input type="checkbox" data-ascope="${c}">${CLASS_NAMES[c]} <span class="hint">${fmtN(n[c] || 0)}</span></label>`).join('');
      $('a-scope').dataset.key = d.key;
    }
    $('a-scope').querySelectorAll('[data-ascope]').forEach(b => { b.checked = !A.scope.has(b.dataset.ascope); });
    if (document.activeElement !== $('a-hide')) $('a-hide').value = A.hide;
    if ($('a-dplist').dataset.key !== d.key) { $('a-dplist').innerHTML = d.ents.slice(0, 5000).map(x => `<option value="${esc(x)}">`).join(''); $('a-dplist').dataset.key = d.key; }
    $('a-dp').value = A.dp;
    const truth = truthOf(d);
    $('a-truthnote').innerHTML = A.truth === 'strict'
      ? `The entities whose name contains one of ${d.shipped ? 'the labels ATLAS gives for this attack' : 'the labels set in the converter card'} (<span class="mono">${d.labels.map(esc).join(' ')}</span>): ${truth.length}. As in the plan, §13.5.`
      : `Every entity that appears on a line ATLAS marked as malicious: ${truth.length}. Wider than the attack: a labelled line also names the processes and files it touched.`;

    const { view, tr, viewEnts } = compute(d);
    if (A.scope.size || hideNames().length) {
      const outOf = x => A.scope.has(PL.entityClass(x)) || hideNames().some(n => x.includes(n)), lost = truth.filter(outOf);
      $('a-scopenote').innerHTML = `An event is recorded only if both its entities are monitored. ` +
        (outOf(A.dp) ? `<b>The detection point itself is not monitored</b>, so there is nothing to trace from. ` : '') +
        (lost.length ? `${lost.length} of the ${truth.length} ground-truth entities ${lost.length === 1 ? 'is' : 'are'} outside the scope (${lost.map(x => `<span class="mono">${esc(shortName(x))}</span>`).join(', ')}): the trace cannot reach ${lost.length === 1 ? 'it' : 'them'}. ` : 'Every ground-truth entity is inside the scope. ') +
        'Paths through entities that are not monitored also break, so the trace can miss entities inside the scope too. Nothing in the result says so.';
    } else $('a-scopenote').innerHTML = 'Untick a type, or name entities, to leave them out of the record: as on a host that does not monitor them.';
    const dirName = { back: 'backtrack', fwd: 'forward track', both: 'backtrack and forward track' }[A.dir];
    $('a-title').textContent = `· ${d.name}: ${dirName} from ${A.dp}`;
    $('a-dpnote').innerHTML = tr ? (A.dir === 'back' ? `Backtrack from its last event in the view, ${at(tr.t1)}.` : A.dir === 'fwd' ? `Forward track from its first event in the view, ${at(tr.t0)}.`
      : `Backtrack from its last event (${at(tr.t1)}) together with a forward track from its first (${at(tr.t0)}), as in the plan, §13.5.`) +
      (A.dp === d.symptom ? ' This is the attacker\'s address: the symptom.' : '') : '';
    const found = tr ? tr.entities : [], rec = PL.recall(found, truth);
    let sum = '';
    if (!tr) sum = `<p class="shelf"><span class="mono">${esc(A.dp)}</span> has no event in this view: there is nothing to trace from. ${view.length ? 'Choose another entity, or change the view.' : 'The view is empty.'}</p>`;
    else {
      const hit = truth.filter(x => found.includes(x)).length;
      sum = `<table class="metrics" style="max-width:40em"><tr><td>events in the view</td><td class="num"><b>${fmtN(view.length)}</b> of ${fmtN(d.log.length)}</td></tr>
        <tr><td>entities in the view</td><td class="num">${fmtN(viewEnts.size)} of ${fmtN(d.ents.length)}</td></tr>
        <tr><td>the trace: entities</td><td class="num"><b>${fmtN(found.length)}</b> (${fmtN(tr.back.size - 1)} back, ${fmtN(tr.fwd.size - 1)} forward${A.dir === 'both' && tr.back.size + tr.fwd.size - 1 > found.length ? '; some are in both' : ''})</td></tr>
        <tr><td>the trace: events</td><td class="num">${fmtN(tr.events.length)}</td></tr>
        <tr><td>recall: attack entities in the trace</td><td class="num"><b>${hit} of ${truth.length}</b> (${pct(rec)})</td></tr>
        <tr><td>share of the trace that is attack</td><td class="num">${found.length ? (100 * hit / found.length).toFixed(1) + ' %' : '—'}</td></tr></table>
        <p class="hint">${found.length > 200 ? `An analyst would read ${fmtN(found.length)} entities to find ${hit}: recall is high, but the trace is not an answer on its own. ` : ''}The view: ${esc(describe())}.</p>`;
    }
    $('a-summary').innerHTML = sum;
    // the attack's entities
    $('a-truthgl').textContent = `· ${A.truth} ground truth, ${truth.length} entities`;
    const inTr = new Set(found);
    $('a-truth').innerHTML = `<table><tr><th>entity</th><th>in the view</th><th>in the trace</th><th>first event in the view</th></tr>${truth.map(x => {
      const fe = view.find(e => e[1] === x || e[2] === x);
      return `<tr class="click" data-ent="${esc(x)}"><td class="mono" title="${esc(x)}">${esc(shortName(x))}</td><td>${viewEnts.has(x) ? 'yes' : '<span class="false">no</span>'}</td><td>${inTr.has(x) ? '<span class="k-keep">yes</span>' : '<span class="true">missed</span>'}</td><td class="mono">${fe ? esc(at(fe[0])) : '—'}</td></tr>`;
    }).join('')}</table>` + (tr && truth.some(x => !inTr.has(x) && viewEnts.has(x)) ? '<p class="hint">A missed entity that is in the view has no time-respecting path from the detection point: in a backtrack, it influenced nothing that reached the detection point in time; in a forward track, nothing reached it after the attack began.</p>' : '');
    drawHop(d, tr, truth);
    drawTime(d, view, tr, truth);
    renderRuns();
    // events of the trace
    const f = A.filter.toLowerCase(), evs = tr ? (f ? tr.events.filter(e => e[1].toLowerCase().includes(f) || e[2].toLowerCase().includes(f) || e[3] === f) : tr.events) : [];
    $('a-evgl').textContent = tr ? `· ${fmtN(evs.length)} of ${fmtN(tr.events.length)}${evs.length > 400 ? ', the first 400 shown' : ''}; times as ATLAS stamps them (2018, the audit clock)` : '';
    $('a-events').innerHTML = `<table><tr><th class="num">time</th><th>log line <span class="gl">(subject operation object)</span></th><th>edge <span class="gl">(source → sink)</span></th></tr>${evs.slice(0, 400).map(e =>
      `<tr><td class="num mono nw">${esc(at(e[0]))}</td><td class="mono">${esc(logForm(e))}</td><td class="mono">${esc(shortName(e[1]))} → ${esc(shortName(e[2]))}</td></tr>`).join('')}</table>`;
  }

  // the trace around the detection point: hop layers, at most CAP entities; attack entities and the paths to them first
  const CAP = 44, PERCOL = 11;
  function drawHop(d, tr, truth) {
    const svg = $('a-graph');
    if (!tr) { svg.innerHTML = ''; svg.setAttribute('viewBox', '0 0 10 10'); $('a-graphnote').textContent = ''; $('a-node').innerHTML = ''; return; }
    const adj = new Map(), add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
    for (const e of tr.events) { add(e[1], e[2]); add(e[2], e[1]); }
    // hops: backtrack side and forward side separately, so that each node has one side
    const side = x => tr.back.has(x) && x !== A.dp ? -1 : 1;
    const hop = new Map([[A.dp, 0]]), par = new Map(), q = [A.dp];
    while (q.length) { const x = q.shift(); for (const y of adj.get(x) || []) if (!hop.has(y)) { hop.set(y, hop.get(x) + 1); par.set(y, x); q.push(y); } }
    const T = new Set(truth), keep = new Set([A.dp]);
    for (const x of truth) if (hop.has(x)) { let y = x; while (y && !keep.has(y)) { keep.add(y); y = par.get(y); } }
    const must = keep.size;
    const order = [...hop.keys()].sort((a, b) => hop.get(a) - hop.get(b) || (isProc(b) - isProc(a)) || (a < b ? -1 : 1));
    const perCol = new Map();
    for (const x of keep) { const c = side(x) * hop.get(x); perCol.set(c, (perCol.get(c) || 0) + 1); }
    for (const x of order) { if (keep.size >= CAP) break; if (keep.has(x)) continue; const c = side(x) * hop.get(x); if ((perCol.get(c) || 0) >= PERCOL) continue; keep.add(x); perCol.set(c, (perCol.get(c) || 0) + 1); }
    const cols = new Map();
    for (const x of keep) { const c = side(x) * hop.get(x); if (!cols.has(c)) cols.set(c, []); cols.get(c).push(x); }
    const cks = [...cols.keys()].sort((a, b) => a - b), CW = 170, RH = 30, W = cks.length * CW;
    const pos = {}, total = new Map();
    for (const x of hop.keys()) { const c = side(x) * hop.get(x); total.set(c, (total.get(c) || 0) + 1); }
    let maxRows = 0;
    cks.forEach((c, i) => {
      const xs = cols.get(c).sort((a, b) => (T.has(b) - T.has(a)) || (isProc(b) - isProc(a)) || (a < b ? -1 : 1));
      xs.forEach((x, j) => pos[x] = [i * CW + CW / 2, 30 + j * RH]);
      maxRows = Math.max(maxRows, xs.length + (total.get(c) > xs.length ? 1 : 0));
    });
    const H = 30 + maxRows * RH + 10, out = ['<defs><marker id="ha" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#7FA392"/></marker><marker id="hp" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#00825E"/></marker></defs>'];
    cks.forEach((c, i) => {
      out.push(`<text class="tick" x="${i * CW + CW / 2}" y="12" text-anchor="middle">${c === 0 ? 'detection point' : `${Math.abs(c)} hop${Math.abs(c) > 1 ? 's' : ''} ${c < 0 ? 'back' : 'forward'}`}</text>`);
      const more = total.get(c) - cols.get(c).length;
      if (more > 0) out.push(`<text class="tick" x="${i * CW + CW / 2}" y="${30 + cols.get(c).length * RH + 4}" text-anchor="middle">+ ${fmtN(more)} more</text>`);
    });
    const onPath = new Set(); for (const x of truth) if (hop.has(x)) { let y = x; while (par.has(y)) { onPath.add(par.get(y) + '\u0001' + y); onPath.add(y + '\u0001' + par.get(y)); y = par.get(y); } }
    const seen = new Set();
    for (const e of tr.events) {
      if (!keep.has(e[1]) || !keep.has(e[2]) || e[1] === e[2]) continue;
      const k = e[1] + '\u0001' + e[2]; if (seen.has(k)) continue; seen.add(k);
      const [x1, y1] = pos[e[1]], [x2, y2] = pos[e[2]], p = onPath.has(k);
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, bend = x1 === x2 ? 40 : 0;
      const sx = x1 + dx / L * 8, sy = y1 + dy / L * 8, ex = x2 - dx / L * 9, ey = y2 - dy / L * 9;
      out.push(`<path class="hedge ${p ? 'path' : ''}" d="M${sx},${sy} Q${(sx + ex) / 2 + bend},${(sy + ey) / 2} ${ex},${ey}" marker-end="url(#${p ? 'hp' : 'ha'})"><title>${esc(e[1])} → ${esc(e[2])} (${e[3]})</title></path>`);
    }
    for (const x of keep) {
      const [px, py] = pos[x], pr = isProc(x), cls = `hn ${pr ? 'proc' : ''} ${T.has(x) ? 'truth' : ''} ${x === A.dp ? 'dp' : ''} ${x === A.sel ? 'sel' : ''}`;
      const shape = pr ? `<ellipse class="shape" cx="${px}" cy="${py}" rx="6" ry="6"/>` : `<rect class="shape" x="${px - 5.5}" y="${py - 5.5}" width="11" height="11" rx="2"/>`;
      out.push(`<g class="${cls}" data-hn="${esc(x)}"><title>${esc(x)}</title>${shape}<text class="lbl" x="${px}" y="${py + 16}" text-anchor="middle" style="font-size:11px${T.has(x) ? ';fill:#C45600;font-weight:600' : ''}">${esc(shortName(x))}</text></g>`);
    }
    svg.setAttribute('viewBox', `0 0 ${Math.max(W, 380)} ${H}`); svg.style.width = Math.max(W, 380) + 'px'; svg.style.height = H + 'px'; svg.innerHTML = out.join('');
    $('a-graphnote').textContent = `${keep.size} of ${fmtN(tr.entities.length)} trace entities shown${must > 1 ? `, first the attack entities and the shortest path to each (green)` : ''}; then the nearest, processes first. Hops count edges of the trace either way; an arrow is the direction information flows. Click an entity.`;
    renderNode(d, tr);
  }
  function renderNode(d, tr) {
    const x = A.sel;
    if (!x || !d.ents.includes(x)) { $('a-node').innerHTML = ''; return; }
    const evs = d.log.filter(e => e[1] === x || e[2] === x), inT = tr && tr.entities.includes(x);
    $('a-node').innerHTML = `<p class="shelf"><span class="mono">${esc(x)}</span><br>${fmtN(evs.length)} events in the record, from ${at(evs[0][0])} to ${at(evs[evs.length - 1][0])}; ${inT ? 'in the trace' : 'not in the trace'}${truthOf(d).includes(x) ? '; an attack entity' : ''}.
      <button class="btn" data-dpset="${esc(x)}" style="padding:1px 6px;font-size:12px;margin-left:6px">trace from here</button></p>`;
  }

  function drawTime(d, view, tr, truth) {
    const svg = $('a-time'), W = 900, H = 120, left = 40, NB = 120;
    const t0 = A.zoom === 'all' ? d.log[0][0] : Math.max(d.log[0][0], d.attackStart - 3600), t1 = A.zoom === 'all' ? d.log[d.log.length - 1][0] : Math.min(d.log[d.log.length - 1][0], d.attackEnd + 3600);
    const span = Math.max(1, t1 - t0), bw = span / NB, bin = t => Math.min(NB - 1, Math.floor((t - t0) / bw));
    const hist = evs => { const h = new Array(NB).fill(0); for (const e of evs) if (e[0] >= t0 && e[0] <= t1) h[bin(e[0])]++; return h; };
    const hAll = hist(d.log), hView = hist(view), hTr = tr ? hist(tr.events) : new Array(NB).fill(0);
    const mx = Math.max(1, ...hAll), Y = c => H - 22 - Math.sqrt(c / mx) * (H - 34), X = t => left + (t - t0) / span * (W - left - 10), bwPx = (W - left - 10) / NB;
    const out = [];
    [[hAll, '#E4E4E0'], [hView, '#A9A9A4'], [hTr, '#00825E']].forEach(([h, c]) => h.forEach((v, i) => { if (v) out.push(`<rect x="${left + i * bwPx}" y="${Y(v)}" width="${Math.max(1, bwPx - 0.6)}" height="${H - 22 - Y(v)}" fill="${c}"><title>${fmtN(v)} events</title></rect>`); }));
    const T = new Set(truth);
    for (const e of view) if ((T.has(e[1]) || T.has(e[2])) && e[0] >= t0 && e[0] <= t1) out.push(`<line x1="${X(e[0])}" x2="${X(e[0])}" y1="${H - 20}" y2="${H - 14}" stroke="#C45600" stroke-width="1"/>`);
    out.push(`<line x1="${X(d.attackStart)}" x2="${X(d.attackStart)}" y1="4" y2="${H - 22}" stroke="#C45600" stroke-dasharray="3 2"/><text class="tick" x="${X(d.attackStart) + 3}" y="12">attack begins ${at(d.attackStart)}</text>`);
    if (A.start !== 'all') { const s = d.attackStart + (+A.start); if (s >= t0 && s <= t1) out.push(`<line x1="${X(s)}" x2="${X(s)}" y1="4" y2="${H - 22}" stroke="#1D1D1F"/><text class="tick" x="${X(s) - 3}" y="24" text-anchor="end">record starts</text>`); }
    for (let i = 0; i <= 4; i++) { const t = t0 + span * i / 4; out.push(`<text class="tick" x="${X(t)}" y="${H - 2}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${at(Math.round(t))}</text>`); }
    out.push(`<text class="tick" x="${left - 4}" y="${Y(mx) + 8}" text-anchor="end">${fmtN(mx)}</text><text class="tick" x="${left - 4}" y="${H - 22}" text-anchor="end">0</text>`);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = out.join('');
  }

  function runRow(d, label) {
    const { view, tr } = compute(d), truth = truthOf(d);
    return { data: d.name, label: label || describe(), dir: A.dir, dp: A.dp, view: view.length, trace: tr ? tr.entities.length : 0, rec: PL.recall(tr ? tr.entities : [], truth), truth: A.truth };   // no trace: recall 0, as in §13.5
  }
  function renderRuns() {
    $('a-runs').innerHTML = A.runs.length ? `<table><tr><th>data</th><th>view</th><th>trace</th><th class="num">events in view</th><th class="num">trace entities</th><th class="num">recall</th></tr>${A.runs.map(r =>
      `<tr><td>${esc(r.data)}</td><td>${esc(r.label)}</td><td>${{ back: 'back', fwd: 'forward', both: 'both' }[r.dir]} from <span class="mono">${esc(shortName(r.dp))}</span></td><td class="num">${fmtN(r.view)}</td><td class="num">${fmtN(r.trace)}</td><td class="num">${r.rec === null ? '—' : r.rec.toFixed(2)}${r.truth === 'loose' ? ' (loose)' : ''}</td></tr>`).join('')}</table>`
      : '<p class="hint">No runs yet. The standard rows are those of the plan\'s table for S1: each change to the view on its own, tracing both ways from the attacker\'s address.</p>';
  }
  async function standardRows() {
    const d = await getData(), keepState = { ops: A.ops, start: A.start, keep: A.keep, seed: A.seed, sys: A.sys, scope: A.scope, hide: A.hide, dir: A.dir, dp: A.dp };
    const set = (o, label) => { Object.assign(A, { ops: new Set(OPS6), start: 'all', keep: 100, seed: 1, sys: false, scope: new Set(), hide: '', dir: 'both', dp: d.symptom }, o); A.runs.push(runRow(d, label)); };
    if (!d.ents.includes(d.symptom)) { $('a-runs').innerHTML = `<p class="err">The standard rows trace from ${esc(d.symptom)}, which is not in this record.</p>`; return; }
    $('a-runs').innerHTML = '<p class="prog">Running&hellip;</p>';
    await new Promise(r => setTimeout(r, 20));
    set({}, 'everything recorded');
    for (const op of ['read', 'write', 'send', 'recv', 'fork']) if (d.log.some(e => e[3] === op)) set({ ops: new Set(OPS6.filter(o => o !== op)) }, `without ${op}`);
    for (const s of ['-3600', '-600', '120', '600']) set({ start: s }, `record starts ${START[s].replace('from ', '')} the attack`);
    set({ sys: true }, 'no system-library reads');
    for (const k of [90, 70, 50]) set({ keep: k, seed: 1 }, `${k} % of events (seed 1)`);
    Object.assign(A, keepState); A.memo = null;
    renderAtlas();
  }

  // events
  const rerender = () => { A.memo = null; renderAtlas(); };
  document.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => { A.src = b.dataset.src; A.sel = null; rerender(); }));
  $('a-file').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(text => {
      const lines = PL.splitLines(text);
      if (!lines.some(x => PL.atlasFields(x))) { $('a-note').innerHTML = `<span class="err">${esc(f.name)}: no line with 20 comma-separated fields. This needs an ATLAS preprocessed log (output/testing_preprocessed_logs_*).</span>`; return; }
      A.raw.file = { name: f.name, lines, id: (A.raw.file ? A.raw.file.id : 0) + 1 }; A.src = 'file'; A.sel = null; rerender();
      e.target.value = '';
    });
  });
  $('a-convert').addEventListener('click', () => {
    Object.assign(A.conv, { localIp: $('a-ip').value.trim(), domain: $('a-dom').value.trim(), offsetMode: $('a-offmode').value, offset: +$('a-off').value || 0,
      bothWays: $('a-both').checked, dns: $('a-dns').checked, labels: $('a-labels').value });
    rerender();
  });
  $('a-offmode').addEventListener('change', e => { $('a-off').disabled = e.target.value === 'auto'; });
  $('a-dp').addEventListener('change', e => { const x = e.target.value.trim(); if (A.data && A.data.ents.includes(x)) { A.dp = x; rerender(); } else e.target.value = A.dp; });
  document.querySelectorAll('[data-adir]').forEach(b => b.addEventListener('click', () => { A.dir = b.dataset.adir; rerender(); }));
  document.querySelectorAll('[data-truth]').forEach(b => b.addEventListener('click', () => { A.truth = b.dataset.truth; renderAtlas(); }));
  document.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => { A.zoom = b.dataset.zoom; renderAtlas(); }));
  $('a-ops').addEventListener('change', e => { const op = e.target.dataset.aop; if (!op) return; if (e.target.checked) A.ops.add(op); else A.ops.delete(op); rerender(); });
  $('a-start').addEventListener('change', e => { A.start = e.target.value; rerender(); });
  $('a-keep').addEventListener('input', e => { A.keep = +e.target.value; $('a-keepo').textContent = A.keep + ' %'; clearTimeout(rerender.t); rerender.t = setTimeout(rerender, 120); });
  $('a-seed').addEventListener('change', e => { A.seed = Math.max(1, +e.target.value || 1); rerender(); });
  $('a-sys').addEventListener('change', e => { A.sys = e.target.checked; rerender(); });
  $('a-scope').addEventListener('change', e => { const c = e.target.dataset.ascope; if (!c) return; if (e.target.checked) A.scope.delete(c); else A.scope.add(c); rerender(); });
  $('a-hide').addEventListener('change', e => { A.hide = e.target.value; rerender(); });
  $('a-filter').addEventListener('input', e => { A.filter = e.target.value; clearTimeout(renderAtlas.t); renderAtlas.t = setTimeout(renderAtlas, 150); });
  $('a-add').addEventListener('click', async () => { A.runs.push(runRow(await getData())); renderRuns(); });
  $('a-rows').addEventListener('click', standardRows);
  $('a-clear').addEventListener('click', () => { A.runs = []; renderRuns(); });
  $('a-graph').addEventListener('click', e => { const g = e.target.closest('[data-hn]'); if (!g) return; A.sel = g.dataset.hn; renderAtlas(); });
  $('a-truth').addEventListener('click', e => { const r = e.target.closest('[data-ent]'); if (!r) return; A.sel = r.dataset.ent; renderAtlas(); });
  $('a-node').addEventListener('click', e => { const b = e.target.closest('[data-dpset]'); if (!b) return; A.dp = b.dataset.dpset; rerender(); });

  /* ======================= tab 5: StreamSpot ======================= */
  const G = { tq: 'p99', feat: 'et', scale: 'raw', train: 400, k: 20, repeats: 5, seed: 1, g: 300, thr: null, res: null, runs: [], ss: null };
  const MAGIC = 'MAGIC (Jia et al. 2024) learns a representation of each graph with a graph neural network, then scores a test graph by its distance to its k nearest training graphs.';
  const isAttack = g => g >= 300 && g <= 399;
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const sdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

  async function renderGraphs() {
    if (!G.ss) {
      try { G.ss = await load('streamspot'); } catch (err) { $('g-scorewrap').innerHTML = `<p class="err">${esc(err.message)}</p>`; return; }
    }
    const ss = G.ss, k = G.k;
    $('g-traino').textContent = G.train; $('g-ko').textContent = k; $('g-repo').textContent = G.repeats;
    $('g-protocol').innerHTML = `As MAGIC evaluates on StreamSpot: train on ${G.train} benign graphs drawn at random; test on the other ${500 - G.train} benign graphs and the 100 attack graphs. A graph's score is its mean distance to its ${k} nearest training graphs, divided by the training graphs' own mean. Repeated ${G.repeats} times with different draws. ${MAGIC}`;
    // scenarios
    $('g-scen').innerHTML = `<table><tr><th>graphs</th><th>scenario</th><th class="num">edges (median)</th><th class="num">nodes (median)</th></tr>${ss.scenarios.map((n, i) => {
      const e = ss.edges.slice(100 * i, 100 * i + 100), v = ss.nodes.slice(100 * i, 100 * i + 100);
      return `<tr${i === 3 ? ' class="sel"' : ''}><td class="mono">${100 * i}–${100 * i + 99}</td><td>${esc(n)}${i === 3 ? ' <span class="true">attack</span>' : ''}</td><td class="num">${fmtN(median(e))}</td><td class="num">${fmtN(median(v))}</td></tr>`;
    }).join('')}</table><p class="hint">${fmtN(ss.edges.reduce((a, b) => a + b, 0))} edges in all. StreamSpot records each run of a scenario as one graph, without times; the attack graphs are downloads triggered by a drive-by exploit, as one browsing run.</p>`;
    drawBars();
    if (!G.res) { $('g-scorewrap').innerHTML = '<p class="hint">Press <b>run</b>.</p>'; $('g-scores').innerHTML = ''; return; }
    $('g-scorewrap').innerHTML = G.resCfg !== gcfg() ? `<p class="stale">The settings changed: these are the scores of run ${G.runs.length} (${FEATS[G.runs[G.runs.length - 1].feat]}, ${SCALES[G.runs[G.runs.length - 1].scale]}). Press run.</p>` : '';
    drawScores();
    renderThr();
    renderGRuns();
  }
  function run() {
    const ss = G.ss, t = performance.now();
    const res = PL.knnEval(ss[G.feat], { scale: G.scale, train: G.train, repeats: G.repeats, seed: G.seed, k: G.k });
    res.ms = performance.now() - t;
    G.res = res; G.thr = null; G.resCfg = gcfg();
    const f = res.first, tTrain = trainThr(f);
    G.runs.push({ n: G.runs.length + 1, feat: G.feat, scale: G.scale, train: G.train, k: res.k, repeats: G.repeats, seed: G.seed, auc: mean(res.aucs), sd: sdev(res.aucs),
      best: PL.bestF1(f.score, f.y).f1, fromTrain: PL.prf(f.score, f.y, tTrain).f1, tq: G.tq });
    $('g-result').innerHTML = `<p><span class="big">${mean(res.aucs).toFixed(4)}</span> ± ${sdev(res.aucs).toFixed(4)} &nbsp;AUC over ${res.aucs.length} repeat${res.aucs.length > 1 ? 's' : ''}</p>
      <p class="hint">MAGIC: ${G.ss.magic.auc} ± ${G.ss.magic.sd} over ${G.ss.magic.repeats} repeats (${esc(G.ss.magic.note)}).</p>
      <p class="hint">AUC is the chance that a random attack graph scores above a random benign test graph: 1 is a perfect ranking, 0.5 a coin. It needs no threshold; an alert does (below). Computed in ${Math.round(res.ms)} ms.</p>`;
    renderGraphs();
  }
  const TQ = { max: 'the highest training score', p99: 'the 99th percentile of the training scores', p95: 'the 95th percentile of the training scores' };
  function trainThr(f) { const t = f.trainScore.slice().sort((a, b) => a - b), n = t.length; return G.tq === 'max' ? t[n - 1] : t[Math.min(n - 1, Math.floor((G.tq === 'p99' ? 0.99 : 0.95) * n))]; }
  const gcfg = () => JSON.stringify([G.feat, G.scale, G.train, G.k, G.repeats, G.seed]);
  const FEATS = { et: 'edge types' }, SCALES = { raw: 'counts' };
  function renderGRuns() {
    $('g-runs').innerHTML = `<table><tr><th>#</th><th>features</th><th class="num">train</th><th class="num">k</th><th class="num">AUC</th><th class="num">F1 (train / best)</th></tr>${G.runs.map(r =>
      `<tr><td>${r.n}</td><td>${FEATS[r.feat]}, ${SCALES[r.scale]}</td><td class="num">${r.train}</td><td class="num">${r.k}</td><td class="num">${r.auc.toFixed(4)} ± ${r.sd.toFixed(4)}</td><td class="num">${r.fromTrain.toFixed(2)} <span class="hint">(${r.tq})</span> / ${r.best.toFixed(2)}</td></tr>`).join('')}</table>
      <p class="hint">F1 of the first repeat with the threshold from the training graphs (max, p99 or p95 of their scores), and with the best threshold chosen on the test graphs.</p>`;
  }
  function drawScores() {
    const f = G.res.first, svg = $('g-scores'), W = 900, rows = [['training graphs (benign)', f.trainScore.map((s, i) => [s, f.train[i]])],
      ['test: benign', f.score.map((s, i) => [s, f.test[i]]).filter(p => !isAttack(p[1]))], ['test: attack', f.score.map((s, i) => [s, f.test[i]]).filter(p => isAttack(p[1]))]];
    const all = f.score.concat(f.trainScore).filter(v => v > 0), lo = Math.log10(Math.min(...all)) - 0.05, hi = Math.log10(Math.max(...all)) + 0.05;
    const left = 150, X = v => left + (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo) * (W - left - 14), RH = 46;
    if (G.thr === null) G.thr = trainThr(f);
    const thrS = $('g-thr'); thrS.min = lo.toFixed(2); thrS.max = hi.toFixed(2); thrS.value = Math.log10(G.thr).toFixed(2);
    const out = [];
    rows.forEach(([name, pts], r) => {
      const y = 20 + r * RH;
      out.push(`<text x="${left - 8}" y="${y + 4}" text-anchor="end" class="tick" style="font-size:11px">${name} (${pts.length})</text><line class="lane" x1="${left}" x2="${W - 10}" y1="${y}" y2="${y}"/>`);
      pts.forEach(([s, g], i) => {
        const jy = y + ((i * 7919) % 17 - 8) * 1.1, att = isAttack(g);
        out.push(`<circle class="dot" data-g="${g}" cx="${X(s)}" cy="${jy}" r="${g === G.g ? 4.5 : 3}" fill="${att ? '#C45600' : '#ddd'}" stroke="${g === G.g ? '#1D1D1F' : att ? '#C45600' : '#888'}" stroke-width="${g === G.g ? 2 : 0.8}" opacity="${att ? 0.85 : 0.9}"><title>graph ${g} (${G.ss.scenarios[Math.floor(g / 100)]}): score ${s.toFixed(3)}</title></circle>`);
      });
    });
    const yb = 20 + 2 * RH + 22;
    const tl = (v, c, lab, dy) => out.push(`<line x1="${X(v)}" x2="${X(v)}" y1="6" y2="${yb - 12}" stroke="${c}" stroke-width="1.6"/><text x="${X(v) > W - 130 ? X(v) - 3 : X(v) + 3}" y="${dy}" text-anchor="${X(v) > W - 130 ? 'end' : 'start'}" class="tick" style="fill:${c}">${lab}</text>`);
    const best = PL.bestF1(f.score, f.y);
    tl(trainThr(f), '#0072B2', 'from training', 10); tl(best.thr, '#990000', 'best F1 on test', 22); tl(G.thr, '#1D1D1F', 'yours', 34);
    for (let p = Math.ceil(lo * 2) / 2; p <= hi; p += 0.5) out.push(`<text class="tick" x="${X(10 ** p)}" y="${yb}" text-anchor="middle">${+(10 ** p).toPrecision(2)}</text>`);
    out.push(`<text class="tick" x="${left}" y="${yb + 14}">score (log scale): 1 is as unusual as a typical training graph</text>`);
    svg.setAttribute('viewBox', `0 0 ${W} ${yb + 20}`); svg.innerHTML = out.join('');
  }
  function renderThr() {
    const f = G.res.first, tTrain = trainThr(f), best = PL.bestF1(f.score, f.y), mine = PL.prf(f.score, f.y, G.thr);
    $('g-thro').textContent = G.thr.toPrecision(3);
    const row = (name, m, note) => `<tr><td>${name}<br><span class="hint">${note}</span></td><td class="num">${m.thr.toPrecision(3)}</td><td class="num">${m.tp} / ${m.fp}</td><td class="num">${pct(m.precision)}</td><td class="num">${pct(m.recall)}</td><td class="num"><b>${m.f1.toFixed(2)}</b></td></tr>`;
    $('g-thrtable').innerHTML = `<table><tr><th>threshold</th><th class="num">value</th><th class="num">alerts true / false</th><th class="num">precision</th><th class="num">recall</th><th class="num">F1</th></tr>
      ${row('From the training graphs', PL.prf(f.score, f.y, tTrain), `${TQ[G.tq]}: decided before any test graph is seen`)}
      ${row('Best F1 on the test graphs', best, 'chosen after looking at the test labels, as MAGIC reports F1')}
      ${row('Yours', mine, 'move the slider')}</table>
      <p class="hint">An alert is a score above the threshold. The first repeat's test graphs: ${f.y.filter(Boolean).length} attack, ${f.y.filter(v => !v).length} benign. A threshold tuned on the test labels makes the test result look better than a deployed detector would do.</p>`;
  }
  function drawBars() {
    const ss = G.ss, g = Math.max(0, Math.min(599, G.g)), keys = ss.edgeTypes, m = ss.et;
    $('g-gname').textContent = `${ss.scenarios[Math.floor(g / 100)]}${isAttack(g) ? ' (attack)' : ''}: ${fmtN(ss.edges[g])} edges, ${fmtN(ss.nodes[g])} nodes`;
    $('g-graphgl').textContent = '· how many edges of each edge type it has, against the mean of the benign graphs';
    const ben = []; for (let i = 0; i < 600; i++) if (!isAttack(i)) ben.push(m[i]);
    const mb = keys.map((_, j) => mean(ben.map(r => r[j]))), mine = m[g];
    const top = keys.map((_, j) => j).sort((a, b) => mine[b] - mine[a]);
    $('g-feat').innerHTML = `26 numbers per graph: how many edges of each edge type it has. Graph ${g}: ${top.slice(0, 4).map(j => `${esc(ss.types[keys[j]] || keys[j])} ${fmtN(mine[j])}`).join(', ')}, &hellip; Fixed in this tab.`;
    const idx = keys.map((_, j) => j).sort((a, b) => Math.max(mb[b], mine[b]) - Math.max(mb[a], mine[a])).slice(0, 18);
    const W = 900, left = 230, RH = 15, mx = Math.max(...idx.map(j => Math.max(mb[j], mine[j]))), X = v => left + v / mx * (W - left - 70), out = [];
    idx.forEach((j, r) => {
      const y = 6 + r * RH;
      out.push(`<text x="${left - 6}" y="${y + 9}" text-anchor="end" class="mono" style="font-size:10px">${esc(ss.types[keys[j]] || keys[j])}</text>
        <rect x="${left}" y="${y}" width="${X(mb[j]) - left}" height="5" fill="#B5B5B0"><title>benign mean ${fmtN(Math.round(mb[j]))} edges</title></rect>
        <rect x="${left}" y="${y + 6}" width="${Math.max(0.5, X(mine[j]) - left)}" height="5" fill="${isAttack(g) ? '#C45600' : '#0072B2'}"><title>graph ${g}: ${fmtN(mine[j])} edges</title></rect>
        <text x="${X(Math.max(mb[j], mine[j])) + 4}" y="${y + 10}" class="tick">${fmtN(mine[j])}</text>`);
    });
    $('g-bars').setAttribute('viewBox', `0 0 ${W} ${10 + idx.length * RH}`); $('g-bars').innerHTML = out.join('');
    $('g-barnote').textContent = `Grey: mean count over the 500 benign graphs; ${isAttack(g) ? 'orange' : 'blue'}: graph ${g}. The 18 largest shown. These counts, standardised, are all the detector knows about a graph.`;
    drawSample();
  }
  // the start of a sample graph, drawn: what StreamSpot records, before any counting
  const TYPE_STYLE = { a: ['ellipse', '#E6F0EC', '#00825E'], c: ['rect', '#fff', '#6E6E73'] };
  function drawSample() {
    const ss = G.ss, ids = Object.keys(ss.samples).map(Number), g = G.g, svg = $('g-draw'), win = G.win || 'middle', smp = ss.samples[String(g)] && ss.samples[String(g)].windows[win];
    press('[data-gwin]', 'gwin', win);
    $('g-picks').innerHTML = ids.map(i => `<button class="chip" data-gpick="${i}" aria-pressed="${i === g}">${i} <span class="hint">${esc(ss.scenarios[Math.floor(i / 100)])}</span></button>`).join('');
    if (!smp) {
      svg.innerHTML = ''; svg.setAttribute('viewBox', '0 0 10 1'); $('g-drawgl').textContent = ''; $('g-node').innerHTML = ''; $('g-sample').innerHTML = '';
      $('g-drawnote').textContent = `Graph ${g} is not among the drawn samples: choose one of the twelve above (two per scenario).`; return;
    }
    const gr = PL.sampleGraph(smp.edges);
    G.lay = G.lay || {}; const lk = g + win, lay = G.lay[lk] || (G.lay[lk] = PL.forceLayout(gr, 1, 300));
    const W = 900, H = gr.nodes.length < 80 ? 340 : 520, P = 18, X = id => P + lay[id][0] * (W - 2 * P), Y = id => P + lay[id][1] * (H - 2 * P);
    const sel = G.node && lay[G.node] ? G.node : null, near = new Set(sel ? gr.links.filter(l => l.s === sel || l.d === sel).flatMap(l => [l.s, l.d]) : []);
    const tn = t => ss.types[t] || t, out = ['<defs><marker id="sa" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,1 L10,5 L0,9 z" fill="#9A9AA0"/></marker></defs>'];
    for (const l of gr.links) {
      const on = sel && (l.s === sel || l.d === sel), x1 = X(l.s), y1 = Y(l.s), x2 = X(l.d), y2 = Y(l.d), d = Math.hypot(x2 - x1, y2 - y1) || 1, sh = 7 / d;
      out.push(`<line x1="${x1}" y1="${y1}" x2="${x2 - (x2 - x1) * sh}" y2="${y2 - (y2 - y1) * sh}" stroke="${on ? '#1D1D1F' : '#9A9AA0'}" stroke-width="${(on ? 1.4 : 0.7) + Math.log2(l.n) * 0.4}" opacity="${sel && !on ? 0.25 : 0.7}" marker-end="url(#sa)"><title>${esc(l.s)} → ${esc(l.d)}: ${Object.entries(l.types).map(([e, c]) => `${tn(e)} ×${c}`).join(', ')}</title></line>`);
    }
    for (const v of gr.nodes) {
      const [shape, fill, stroke] = TYPE_STYLE[v.type] || ['rect', '#F2F2F0', '#B5B5B0'], r = 3 + Math.min(5, Math.log2(v.deg + 1)), x = X(v.id), y = Y(v.id);
      const dim = sel && !near.has(v.id) ? ' opacity="0.35"' : '', sw = v.id === sel ? 2.2 : 1;
      out.push(`<g data-gnode="${esc(v.id)}" style="cursor:pointer"${dim}><title>node ${esc(v.id)}, ${esc(tn(v.type))}: ${v.deg} edge ends in this sample</title>` +
        (shape === 'ellipse' ? `<ellipse cx="${x}" cy="${y}" rx="${r + 2}" ry="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>` : `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`) + '</g>');
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = out.join('');
    const cnt = {}; gr.nodes.forEach(v => { cnt[tn(v.type)] = (cnt[tn(v.type)] || 0) + 1; });
    $('g-drawgl').textContent = `· graph ${g}, ${ss.scenarios[Math.floor(g / 100)]}: edges ${fmtN(smp.at + 1)}–${fmtN(smp.at + smp.edges.length)} of ${fmtN(ss.edges[g])}, ${win === 'middle' ? 'the middle of the run' : 'after the shared start-up'}`;
    $('g-drawnote').innerHTML = `${gr.nodes.length} nodes (${Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([t, c]) => `${c} ${esc(t)}`).join(', ')}) and ${gr.links.length} links. Ellipse: process; white square: file; grey: other types. Hover for the edge types; click a node to pick out its edges.<br>` +
      `This is all StreamSpot records: a node id and a node type, and an edge type. <b>No names</b> (which program, which file?), <b>no times</b>, and <b>no edge is marked as the attack</b>: the label belongs to the whole graph (${isAttack(g) ? 'attack' : 'benign'}). ` +
      `So a high score says that the whole graph is unusual; it does not say which part is the attack, and no backtrack can start from it, as it can on the ATLAS tab.<br>` + (win === 'start'
        ? `Every run starts the same way: the first ${fmtN(smp.at)} edges of this graph are, edge type for edge type, the same as in a run of another scenario (the browser starting). This window starts where the graph first differs from all of them, and it still looks much like the other scenarios here. Compare the middle of the run.`
        : `300 edges from the middle of the run, in the order StreamSpot lists them: ${(100 * smp.edges.length / ss.edges[g]).toFixed(1)} % of the graph. Compare two graphs of the same scenario, and graphs of different scenarios.`) +
        (isAttack(g) ? ' Nothing says whether the exploit is in this window.' : '');
    if (sel) {
      const v = gr.nodes.find(n => n.id === sel), ins = gr.links.filter(l => l.d === sel), outs = gr.links.filter(l => l.s === sel), list = ls => ls.map(l => Object.entries(l.types).map(([e, c]) => `${tn(e)} ×${c}`).join(', ')).join('; ');
      $('g-node').innerHTML = `<p class="hint"><b class="mono">${esc(sel)}</b> (${esc(tn(v.type))}): ${outs.length} out-links${outs.length ? ` (${esc(list(outs))})` : ''}; ${ins.length} in-links${ins.length ? ` (${esc(list(ins))})` : ''}.</p>`;
    } else $('g-node').innerHTML = '';
    $('g-sample').innerHTML = `<details><summary class="hint">The same edges as StreamSpot lists them (source, edge type, sink)</summary><div class="scroll" style="max-height:180px"><table><tr><th>source</th><th>edge</th><th>sink</th></tr>${smp.edges.map(([a, at, b, bt, e]) =>
      `<tr><td class="mono">${esc(a)} <span class="hint">${esc(tn(at))}</span></td><td class="mono">${esc(tn(e))}</td><td class="mono">${esc(b)} <span class="hint">${esc(tn(bt))}</span></td></tr>`).join('')}</table></div></details>`;
  }
  // events
  [['g-train', 'train'], ['g-k', 'k'], ['g-rep', 'repeats']].forEach(([id, key]) => $(id).addEventListener('input', e => { G[key] = +e.target.value; renderGraphs(); }));   // k is 10-40 on purpose (see README)
  $('g-seed').addEventListener('change', e => { G.seed = Math.max(1, +e.target.value || 1); renderGraphs(); });
  $('g-run').addEventListener('click', () => { $('g-result').innerHTML = '<p class="prog">Running&hellip;</p>'; setTimeout(run, 20); });
  $('g-g').addEventListener('change', e => { G.g = Math.max(0, Math.min(599, +e.target.value || 0)); e.target.value = G.g; G.node = null; renderGraphs(); });
  $('g-picks').addEventListener('click', e => { const b = e.target.closest('[data-gpick]'); if (!b) return; G.g = +b.dataset.gpick; $('g-g').value = G.g; G.node = null; renderGraphs(); });
  $('g-wins').addEventListener('click', e => { const b = e.target.closest('[data-gwin]'); if (!b) return; G.win = b.dataset.gwin; G.node = null; drawSample(); });
  $('g-draw').addEventListener('click', e => { const n = e.target.closest('[data-gnode]'); G.node = n && n.dataset.gnode !== G.node ? n.dataset.gnode : null; drawSample(); });
  $('g-scores').addEventListener('click', e => { const c = e.target.closest('[data-g]'); if (!c) return; G.g = +c.dataset.g; $('g-g').value = G.g; G.node = null; renderGraphs(); });
  $('g-tq').addEventListener('change', e => { G.tq = e.target.value; if (!G.res) return; G.thr = null; drawScores(); renderThr(); });
  $('g-thr').addEventListener('input', e => { if (!G.res) return; G.thr = 10 ** +e.target.value; drawScores(); renderThr(); });

  // links: #tab=atlas&src=S2 (S1-S4, raw:window, raw:late), #tab=graphs
  const sm = location.hash.match(/src=(S[1-4]|raw:window|raw:late)/);
  if (sm) A.src = sm[1];
  window.PLX = { atlas: renderAtlas, graphs: renderGraphs };
})();
