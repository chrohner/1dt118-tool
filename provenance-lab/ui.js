/* ui.js - the page of Provenance Lab: drawing and interaction only. Every trace, rule and metric is computed
   by core.js (window.PL), which test.js checks against the course scripts. */
(function () {
  'use strict';
  const D = window.PL_DATA, PL = window.PL;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const hms = t => `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t % 3600 / 60))}:${pad(t % 60)}`;
  const hmOnly = t => `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t % 3600 / 60))}`;
  const parseHM = s => { const m = String(s).trim().match(/^(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?$/); return m ? 3600 * +m[1] + 60 * (+m[2] || 0) + (+m[3] || 0) : null; };
  const OPS = ['recv', 'send', 'read', 'write', 'fork'];
  const isProcName = x => PL.kind(x) !== null || /^w\du\d+$/.test(x);
  // the script names units w1u1, w1u2, ...; the slides call them u1, u2, ...
  const dn = x => { const m = String(x).match(/^w1u(\d+)$/); return m ? 'u' + m[1] : x; };
  // the slides' two ways of writing an event: as a log line (subject operation object) and as source -> sink
  const logForm = e => { const [subj, obj] = (e[3] === 'recv' || e[3] === 'read') ? [e[2], e[1]] : [e[1], e[2]]; return `${dn(subj)} ${e[3]} ${dn(obj)}`; };
  const arrowForm = e => `${dn(e[1])} → ${dn(e[2])}`;

  /* ---------- the logs ---------- */
  const LABELS = { sockX: 'X', sockS: 'S', 'app.php': 'app.php', w1: 'w1', w2: 'w2', sockDB: 'sockDB', cron: 'cron' };
  function getLog(id) {
    if (id === 'toy') {
      const log = D.toy.log.map((e, i) => withI(e, i));
      return { id, name: 'The 14-event log of the slides', note: 'The running example: 10 entities, 14 events, t = 1 to 14. The alert is w1 send sockA2 at t=14.',
        log, toy: true, small: true, tmax: 14, fmt: t => String(t), parse: s => (s === '' || isNaN(+s)) ? null : +s, layout: D.toy.layout, scale: 64, lanes: D.toy.lanes, dp: ['sockA2', 14] };
    }
    if (id === 'sshd') {
      const log = D.sshd.log.map((e, i) => withI(e, i));
      return { id, name: 'The sshd example of lecture 06', note: 'The provenance graph previewed in lecture 06, written as a log: 6 entities, 5 events, t = 1 to 5 (the times are added for M2a). IPC and the pipe are written as send. Lecture 06 says that backtracking from the socket finds the file and the processes it depends on.',
        log, small: true, tmax: 5, procs: new Set(D.sshd.procs), fmt: t => String(t), parse: s => (s === '' || isNaN(+s)) ? null : +s, layout: D.sshd.layout, scale: 130, lanes: D.sshd.lanes, dp: D.sshd.detection.slice() };
    }
    if (id === 'custom' && S.custom) {
      const log = S.custom.log.map((e, i) => withI(e, i));
      const procs = new Set(log.map(PL.procOf));
      return { id, name: S.custom.name, note: `${log.length} events from your file.`, log, custom: true, procs,
        fmt: t => String(t), parse: s => (s === '' || isNaN(+s)) ? null : +s, layout: layered(log, procs), scale: 1,
        dp: (l => [l[2], l[0]])(PL.sortLog(log)[log.length - 1]) };
    }
    const d = D.days[+id.split(':')[1] - 1];
    const log = d.log.map((e, i) => withI(e, i));
    const ents = Object.keys(d.layout).sort((a, b) => d.layout[a][0] - d.layout[b][0] || d.layout[b][1] - d.layout[a][1]);
    const last = PL.sortLog(log).filter(e => e[3] === 'send').pop();
    return { id, day: d, name: `Day ${d.day}`, note: dayNote(d), log, fmt: hms, parse: parseHM, layout: d.layout, scale: 140, lanes: ents,
      dp: d.day === D.incident ? ['sockA2', 3600 * 14 + 41 * 60] : [last[2], last[0]] };
  }
  function withI(e, i) { const c = e.slice(); c.i = i; return c; }
  function dayNote(d) {
    const n = `${d.log.length} events, ${Object.keys(d.layout).length} entities.`;
    return d.day <= 31 ? `${n} ${d.day === 31 ? 'The incident day of the slides (A1 at 14:05 writes export.csv, A2 at 14:40 reads it back).' : 'One of the slides\' 30 history days.'}`
      : `${n} A later day of the same portal (used on the detection tab).`;
  }
  function layered(log, procs) {           // a simple layout for opened files: sources, processes, the rest
    const order = [], seen = new Set();
    PL.sortLog(log).forEach(e => [e[1], e[2]].forEach(x => { if (!seen.has(x)) { seen.add(x); order.push(x); } }));
    const isSrc = new Set(log.map(e => e[1])), isSink = new Set(log.map(e => e[2]));
    const col = x => procs.has(x) ? 1 : (isSrc.has(x) && !isSink.has(x) ? 0 : 2);
    const cnt = [0, 0, 0], pos = {};
    order.forEach(x => { const c = col(x); pos[x] = [40 + 300 * c, -(30 + 46 * cnt[c]++)]; });
    return pos;
  }

  /* ---------- state ---------- */
  const S = {
    tab: 'log', logId: 'toy', custom: null, sel: null,
    tr: { logId: 'toy', dir: 'back', ent: 'sockA2', t: 14, untimed: false, ops: new Set(OPS), win: null, part: 'none', k: null, pinned: null },
    det: { rule: 'rare', params: { rare: { k: 3, N: 30, naming: 'type' }, signature: { proc: 'php-fpm', op: 'write', obj: 'file:csv', from: 0, to: 24 },
      path: { W: 10, hops: 2, obj: 'file:csv', sink: 'socket:external' }, volume: { proc: 'php-fpm', op: 'recv', n: 8, W: 5 } },
      split: { mode: 'chrono', cut: 40, seed: 1, frac: 0.6 }, day: 31, evals: [] }
  };

  /* ---------- drawing: graph ---------- */
  const MARK = { def: '#0072B2', kept: '#00825E', dim: '#CCCCCC', removed: '#999999', now: '#1D1D1F', skip: '#999999', alert: '#C45600', selev: '#990000' };
  const defs = () => '<defs>' + Object.entries(MARK).map(([k, c]) =>
    `<marker id="m-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="${c}"/></marker>`).join('') + '</defs>';

  function nodePos(L, ents) {
    const pos = {};
    for (const x of ents) {
      let p = L.layout[x];
      const u = x.match(/^(w\d)u(\d+)$/);
      if (!p && u && L.layout[u[1]]) { const b = L.layout[u[1]]; p = [b[0] - 1.6 + 1.6 * (+u[2] - 1), b[1] - 0.65]; }
      if (!p) p = [0, 0];
      pos[x] = L.custom ? [p[0], -p[1]] : [16 + p[0] * L.scale, 10 - p[1] * L.scale];
    }
    return pos;
  }
  const dayLabel = x => LABELS[x] || (x.endsWith('.csv') ? x : /^sh\d$/.test(x) ? x : /^sockB\d$/.test(x) ? 'B' + x.slice(5) : /^sockA\d+$/.test(x) ? 'A' + x.slice(5) : '');

  // opts: ents, events (to draw), cls(e) edge class, ncls(x) node class, labels (edge labels), onclick ids
  function drawGraph(svg, L, opts) {
    const ents = opts.ents, pos = nodePos(L, ents), big = !!(L.small || (L.custom && ents.length <= 40));
    const size = {};
    for (const x of ents) size[x] = big ? [Math.max(44, 7 * x.length + 16) / 2, 12] : [isProcName(x) ? 6 : 5, isProcName(x) ? 6 : 5];
    let maxX = 0, maxY = 0;
    for (const x of ents) { maxX = Math.max(maxX, pos[x][0] + size[x][0] + 40); maxY = Math.max(maxY, pos[x][1] + size[x][1] + 18); }
    const out = [defs()];
    // edges: one per event (big graphs) or one per directed pair (day graphs)
    const groups = new Map();
    for (const e of opts.events) {
      const key = big ? [e[1], e[2]].sort().join('\u0001') : e[1] + '\u0001' + e[2];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    const rank = { selev: 7, now: 6, alert: 5, skip: 4, kept: 3, def: 2, removed: 1, dim: 0 };
    const edgeSvg = [];
    for (const evs of groups.values()) {
      const items = big ? evs.map(e => [e]) : [evs];
      items.forEach((grp, k) => {
        const e = grp[0], cl = grp.map(opts.cls).sort((a, b) => rank[b] - rank[a])[0];
        const [x1, y1] = pos[e[1]], [x2, y2] = pos[e[2]];
        const n = items.length, rev = !big && groups.has(e[2] + '\u0001' + e[1]);
        let off = big ? (k - (n - 1) / 2) * 34 : (rev ? 9 : 0);
        if (big && n > 1 && e[1] > e[2]) off = -off;          // same side for both directions of a pair
        if (big && n === 1 && e[1] === e[2]) off = 30;
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
        const cx = (x1 + x2) / 2 + nx * off * (big ? 1 : 1), cy = (y1 + y2) / 2 + ny * off;
        const a = clip(x1, y1, size[e[1]], cx, cy), b = clip(x2, y2, size[e[2]], cx, cy);
        const id = grp.map(g => g.i).join(',');
        const title = grp.map(g => `${L.fmt(g[0])}  ${logForm(g)}   (${arrowForm(g)})`).join('\n');
        edgeSvg.push({ r: rank[cl], s: `<g class="ev" data-ev="${id}"><path class="edge ${cl}" d="M${a[0]},${a[1]} Q${cx},${cy} ${b[0]},${b[1]}" marker-end="url(#m-${cl})"/>` +
          `<path d="M${a[0]},${a[1]} Q${cx},${cy} ${b[0]},${b[1]}" stroke="transparent" stroke-width="10" fill="none"><title>${esc(title)}</title></path>` +
          (big && opts.labels ? `<text class="elab lbl ${cl === 'dim' || cl === 'removed' ? 'dim' : ''}" x="${0.25 * a[0] + 0.5 * cx + 0.25 * b[0] + nx * off * 0.25}" y="${0.25 * a[1] + 0.5 * cy + 0.25 * b[1] + ny * off * 0.25 + 3}" text-anchor="middle">${esc(grp[0][3])}@${esc(L.fmt(grp[0][0]))}</text>` : '') + '</g>' });
      });
    }
    edgeSvg.sort((a, b) => a.r - b.r).forEach(x => out.push(x.s));
    for (const x of ents) {
      const [px, py] = pos[x], [hw, hh] = size[x], proc = L.procs ? L.procs.has(x) : isProcName(x);
      const dp = opts.ncls(x).includes('dp'), g2 = big ? 3.5 : 2.5;
      const outline = (cls, d) => proc ? `<ellipse class="${cls}" cx="${px}" cy="${py}" rx="${hw + d}" ry="${hh + d}"/>` : `<rect class="${cls}" x="${px - hw - d}" y="${py - hh - d}" width="${2 * (hw + d)}" height="${2 * (hh + d)}" rx="${3 + d}"/>`;
      const shape = (dp ? outline('dpouter', g2) : '') + outline('shape', 0);
      const lab = big ? `<text class="mono" x="${px}" y="${py + 4}" text-anchor="middle">${esc(dn(x))}</text>`
        : (dayLabel(x) ? `<text class="lbl" x="${px + 8}" y="${py + 4}" font-size="10">${esc(dayLabel(x))}</text>` : '');
      out.push(`<g class="node ${proc ? 'proc' : ''} ${opts.ncls(x)}" data-ent="${esc(x)}"><title>${esc(dn(x))}${dp ? ' (detection point)' : ''}</title>${shape}${lab}</g>`);
    }
    svg.setAttribute('viewBox', `0 0 ${Math.max(maxX, 300)} ${maxY}`);
    svg.innerHTML = out.join('');
  }
  function clip(x, y, [hw, hh], tx, ty) {          // point where the line from the centre towards (tx, ty) leaves the box
    const dx = tx - x, dy = ty - y; if (!dx && !dy) return [x, y];
    const s = 1 / Math.max(Math.abs(dx) / (hw + 2), Math.abs(dy) / (hh + 2));
    return [x + dx * s, y + dy * s];
  }

  /* ---------- drawing: timeline ---------- */
  function drawTimeline(svg, L, opts) {
    const lanes = opts.lanes, lh = L.small ? 20 : (lanes.length > 30 ? 11 : 14), left = L.small ? 80 : 70, W = 900;
    const times = opts.events.map(e => e[0]);
    let t0 = opts.range ? opts.range[0] : Math.min(...times), t1 = opts.range ? opts.range[1] : Math.max(...times);
    if (!isFinite(t0)) { t0 = 0; t1 = 1; }
    if (L.small) { t0 = 0.5; t1 = L.tmax + 0.5; }
    if (t1 === t0) t1 = t0 + 1;
    const X = t => left + 10 + (t - t0) / (t1 - t0) * (W - left - 30), Y = i => 14 + i * lh;
    const idx = new Map(lanes.map((x, i) => [x, i]));
    const out = [defs()];
    if (opts.shade) out.push(`<rect x="${X(opts.shade[0])}" y="2" width="${Math.max(2, X(opts.shade[1]) - X(opts.shade[0]))}" height="${Y(lanes.length - 1) + 8}" fill="#8F5575" opacity=".08"/>`);
    lanes.forEach((x, i) => {
      out.push(`<line class="lane" x1="${left}" x2="${W - 10}" y1="${Y(i)}" y2="${Y(i)}"/>`);
      const ts = opts.life.filter(e => e[1] === x || e[2] === x).map(e => e[0]);
      if (ts.length) out.push(`<line class="life" x1="${X(Math.max(t0, Math.min(...ts)))}" x2="${X(Math.min(t1, Math.max(...ts)))}" y1="${Y(i)}" y2="${Y(i)}"/>`);
      out.push(`<text class="mono ${opts.ncls(x) === 'out' ? 'tick' : ''}" x="${left - 6}" y="${Y(i) + 3.5}" text-anchor="end" data-ent="${esc(x)}" style="cursor:pointer;font-size:${lh < 14 ? 9 : 10.5}px${opts.ncls(x).includes('hit') ? ';font-weight:700;fill:#00825E' : ''}${opts.ncls(x).includes('dp') ? ';fill:#C45600;font-weight:700' : ''}">${esc(dn(x))}</text>`);
    });
    const yb = Y(lanes.length - 1) + 16;
    if (L.small) for (let t = 1; t <= L.tmax; t++) out.push(`<text class="tick" x="${X(t)}" y="${yb}" text-anchor="middle">${t}</text>`);
    else { const step = (t1 - t0) > 6 * 3600 ? 3600 * 2 : (t1 - t0) > 3600 ? 1800 : 300;
      for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) out.push(`<text class="tick" x="${X(t)}" y="${yb}" text-anchor="middle">${hmOnly(t)}</text>`); }
    const rank = { selev: 7, now: 6, alert: 5, skip: 4, kept: 3, def: 2, removed: 1, dim: 0, miss: 4 };
    opts.events.slice().sort((a, b) => rank[opts.cls(a)] - rank[opts.cls(b)]).forEach(e => {
      if (!idx.has(e[1]) || !idx.has(e[2]) || e[0] < t0 || e[0] > t1) return;
      const cl = opts.cls(e), x = X(e[0]), ya = Y(idx.get(e[1])), yb2 = Y(idx.get(e[2])), dir = yb2 > ya ? 1 : -1;
      const mk = cl === 'miss' ? 'alert' : cl;
      out.push(`<g class="ev" data-ev="${e.i}"><line class="edge ${cl === 'miss' ? 'alert' : cl}" ${cl === 'miss' ? 'stroke-dasharray="3 2"' : ''} x1="${x}" x2="${x}" y1="${ya + dir * 2}" y2="${yb2 - dir * 3}" marker-end="url(#m-${mk})"/>` +
        `<line x1="${x}" x2="${x}" y1="${ya}" y2="${yb2}" stroke="transparent" stroke-width="7"><title>${esc(`${L.fmt(e[0])}  ${logForm(e)}   (${arrowForm(e)})`)}</title></line></g>`);
    });
    svg.setAttribute('viewBox', `0 0 ${W} ${yb + 6}`);
    svg.innerHTML = out.join('');
  }

  /* ---------- tab 1: the record ---------- */
  function logOptions(sel, cur, withCustom) {
    const o = [`<option value="toy">The 14-event log of the slides</option>`, `<option value="sshd">The sshd example of lecture 06</option>`, '<optgroup label="The portal, one day each">'];
    for (const d of D.days) if (d.day <= 31) o.push(`<option value="day:${d.day}">Day ${d.day}${d.day === 31 ? ' — the incident' : ''}</option>`);
    o.push('</optgroup><optgroup label="Later days (detection tab)">');
    for (const d of D.days) if (d.day > 31) o.push(`<option value="day:${d.day}">Day ${d.day}${d.note ? ' — ' + esc(d.note) : ''}</option>`);
    o.push('</optgroup>');
    if (withCustom && S.custom) o.push(`<option value="custom">Your file: ${esc(S.custom.name)}</option>`);
    sel.innerHTML = o.join(''); sel.value = cur;
  }
  function renderLog() {
    logOptions($('logsel'), S.logId, true);
    const L = getLog(S.logId), sel = S.sel || {};
    $('lognote').textContent = L.note;
    const selEv = new Set(sel.ev || []);
    const cls = e => selEv.size ? (selEv.has(e.i) ? 'selev' : 'dim') : (sel.ent ? (e[1] === sel.ent || e[2] === sel.ent ? 'selev' : 'dim') : 'def');
    const ents = PL.entities(L.log);
    drawGraph($('g-log'), L, { ents, events: L.log, cls, ncls: x => x === sel.ent ? 'sel' : '', labels: true });
    drawTimeline($('tl-log'), L, { lanes: L.lanes ? L.lanes.filter(x => ents.includes(x)) : ents, events: L.log, life: L.log, cls, ncls: () => '' });
    $('evcount').textContent = `· ${L.log.length}`;
    const lab = L.log.some(e => e.length > 4) && !L.day;
    $('evtable').innerHTML = '<table><tr><th class="num">t</th><th>log line <span class="gl">(subject operation object)</span></th><th>edge <span class="gl">(source → sink)</span></th>' + (lab ? '<th>label</th>' : '') + '</tr>' +
      PL.sortLog(L.log).map(e => `<tr class="click ${selEv.has(e.i) || (sel.ent && (e[1] === sel.ent || e[2] === sel.ent)) ? 'sel' : ''}" data-ev="${e.i}"><td class="num mono">${esc(L.fmt(e[0]))}</td><td class="mono">${esc(logForm(e))}</td><td class="mono">${esc(arrowForm(e))}</td>${lab ? `<td>${e[4] ? 'attack' : ''}</td>` : ''}</tr>`).join('') + '</table>';
  }

  /* ---------- tab 2: trace ---------- */
  const TOY_PRESETS = [
    ['Reachability, ignoring time', { dir: 'back', ent: 'sockA2', t: 14, untimed: true }],
    ['Backtrack from sockA2 at t=14', { dir: 'back', ent: 'sockA2', t: 14 }],
    ['Step through the backtrack', { dir: 'back', ent: 'sockA2', t: 14, k: 0 }],
    ['Forward track from sockA1 at t=5', { dir: 'fwd', ent: 'sockA1', t: 5 }],
    ['One unit per request', { dir: 'back', ent: 'sockA2', t: 14, part: 'units' }],
    ['Misplaced unit boundary', { dir: 'back', ent: 'sockA2', t: 14, part: 'wrong' }],
    ['No receive events', { dir: 'back', ent: 'sockA2', t: 14, drop: 'recv' }],
    ['No write events: the cause', { dir: 'back', ent: 'sockA2', t: 14, drop: 'write' }],
    ['No write events: the impact', { dir: 'fwd', ent: 'sockA1', t: 5, drop: 'write' }],
    ['Window from t=8', { dir: 'back', ent: 'sockA2', t: 14, win: [8, 14] }],
  ];
  const SSHD_PRESETS = [
    ['sshd: backtrack from socket:443 at t=5', { dir: 'back', ent: 'socket:443', t: 5 }],
    ['sshd: step through it', { dir: 'back', ent: 'socket:443', t: 5, k: 0 }],
    ['sshd: backtrack from debug.txt at t=3', { dir: 'back', ent: 'debug.txt', t: 3 }],
    ['sshd: forward track from auth.log at t=1', { dir: 'fwd', ent: 'auth.log', t: 1 }],
    ['sshd: window from t=2', { dir: 'back', ent: 'socket:443', t: 5, win: [2, 5] }],
  ];
  const h = (a, b) => 3600 * a + 60 * b;
  const DAY_PRESETS = [
    ['Day 31, window A (08:00–14:00)', { dir: 'back', ent: 'sockA2', t: h(14, 41), win: [h(8, 0), h(14, 0)] }],
    ['Day 31, window B (14:00–14:30)', { dir: 'back', ent: 'sockA2', t: h(14, 41), win: [h(14, 0), h(14, 30)] }],
    ['Day 31, window C (14:30–15:00)', { dir: 'back', ent: 'sockA2', t: h(14, 41), win: [h(14, 30), h(15, 0)] }],
    ['Day 31, the whole day (D)', { dir: 'back', ent: 'sockA2', t: h(14, 41) }],
    ['Day 31, forward track from A1 in window B', { dir: 'fwd', ent: 'sockA1', t: h(14, 5), win: [h(14, 0), h(14, 30)] }],
  ];
  function applyPreset(logId, p) {
    Object.assign(S.tr, { logId, dir: p.dir, ent: p.ent, t: p.t, untimed: !!p.untimed, ops: new Set(OPS), win: p.win || null, part: p.part || 'none', k: p.k === undefined ? null : p.k });
    if (p.drop) S.tr.ops.delete(p.drop);
    renderTrace();
  }

  function traceView() {
    const L = getLog(S.tr.logId), T = S.tr;
    let view = L.log;
    if (L.toy && T.part !== 'none') {
      const units = T.part === 'units' ? D.toy.units : D.toy.unitsWrong;
      view = PL.partition(view, units).map((c, j) => { c.i = view[j].i; return c; });
    }
    view = view.filter(e => T.ops.has(e[3]) || !OPS.includes(e[3]));
    if (T.win) view = view.filter(e => e[0] >= T.win[0] && (L.small || L.custom ? e[0] <= T.win[1] : e[0] < T.win[1]));
    return { L, view };
  }
  function computeTrace() {
    const { L, view } = traceView(), T = S.tr;
    const inView = PL.entities(view).includes(T.ent);
    const r = { L, view, inView, steps: [], kept: new Set(), ents: new Set(), now: null, thr: {} };
    if (!inView) return r;
    if (T.untimed) {
      const ev = PL.untimedEvents(view, T.ent, T.dir);
      ev.forEach(e => r.kept.add(e.i));
      (T.dir === 'back' ? PL.untimedAncestors(view, T.ent) : PL.untimedDescendants(view, T.ent)).forEach(x => r.ents.add(x));
      r.ents.add(T.ent);
      return r;
    }
    r.steps = T.dir === 'back' ? PL.btSteps(view, T.ent, T.t) : PL.fwSteps(view, T.ent, T.t);
    const k = T.k === null ? r.steps.length : Math.min(T.k, r.steps.length);
    r.k = k;
    r.steps.slice(0, k).forEach(s => { if (s.status === 'now') r.kept.add(s.ev.i); });
    r.thr = k ? r.steps[k - 1].thr : { [T.ent]: T.t };
    Object.keys(r.thr).forEach(x => r.ents.add(x));
    if (T.k !== null && k) r.now = r.steps[k - 1];
    return r;
  }

  function renderTrace() {
    const T = S.tr;
    logOptions($('trlog'), T.logId, true);
    const r = computeTrace(), L = r.L;
    document.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dir === T.dir));
    // presets
    $('presets').innerHTML = TOY_PRESETS.map((p, i) => `<button class="chip" data-preset="toy:${i}">${esc(p[0])}</button>`).join('') +
      DAY_PRESETS.map((p, i) => `<button class="chip" data-preset="day:${i}">${esc(p[0])}</button>`).join('') +
      SSHD_PRESETS.map((p, i) => `<button class="chip" data-preset="sshd:${i}">${esc(p[0])}</button>`).join('');
    // detection point controls
    const allEnts = PL.entities(L.log);
    $('trent').innerHTML = allEnts.map(x => `<option>${esc(x)}</option>`).join(''); $('trent').value = T.ent;
    const ts = Array.from(new Set(L.log.filter(e => (T.dir === 'back' ? e[2] : e[1]) === T.ent).map(e => e[0]).concat([T.t]))).sort((a, b) => a - b);
    $('trt').innerHTML = ts.map(t => `<option value="${t}">${esc(L.fmt(t))}</option>`).join(''); $('trt').value = String(T.t);
    $('untimed').checked = T.untimed;
    const present = OPS.filter(op => L.log.some(e => e[3] === op));
    $('opchecks').innerHTML = present.map(op => `<label><input type="checkbox" data-op="${op}" ${T.ops.has(op) ? 'checked' : ''}>${op}</label>`).join('');
    $('wfrom').value = T.win ? L.fmt(T.win[0]) : ''; $('wto').value = T.win ? L.fmt(T.win[1]) : '';
    $('wfrom').placeholder = L.small ? '1' : '00:00'; $('wto').placeholder = L.small ? String(L.tmax) : '24:00';
    $('partrow').hidden = !L.toy; $('part').value = T.part;
    // drawing
    const viewIds = new Set(r.view.map(e => e.i));
    const nowI = r.now ? r.now.ev.i : null, nowSt = r.now ? r.now.status : null;
    const cls = e => !viewIds.has(e.i) ? 'removed' : e.i === nowI ? nowSt : r.kept.has(e.i) ? 'kept' : (r.inView ? 'dim' : 'def');
    const viewEnts = PL.entities(r.view);
    const ncls = x => (x === T.ent ? 'dp ' : '') + (r.ents.has(x) ? 'hit' : (viewEnts.includes(x) ? '' : 'out'));
    // draw the view's events (with unit names) plus removed events in their original form
    const removed = L.log.filter(e => !viewIds.has(e.i));
    const events = r.view.concat(removed);
    const ents = PL.entities(events);
    drawGraph($('g-tr'), L, { ents, events, cls, ncls, labels: true });
    const lanes = L.lanes ? L.lanes.flatMap(x => x === 'w1' && ents.some(y => /^w1u/.test(y)) ? ['w1'].concat(ents.filter(y => /^w1u/.test(y))) : [x]).filter(x => ents.includes(x)) : ents;
    drawTimeline($('tl-tr'), L, { lanes, events, life: events, cls, ncls, shade: T.win });
    const how = T.untimed ? 'plain reachability' : (T.dir === 'back' ? 'backtracking' : 'forward tracking');
    $('tr-title').textContent = `· ${L.name}: ${how} from ${T.ent} at ${L.fmt(T.t)}`;
    // steps
    $('st-back').disabled = $('st-next').disabled = T.untimed || !r.inView;
    $('stepgl').textContent = T.untimed ? '' : `· ${T.dir === 'back' ? 'the log read backwards, from the latest event; follow an event if its sink is in the trace and t ≤ the sink\'s threshold, then its source joins' : 'the log read forwards, from the earliest event; follow an event if its source is in the trace and t ≥ the time the source joined, then its sink joins'}; ${T.k === null ? 'all steps' : `step ${r.k} of ${r.steps.length}`}`;
    $('steppanel').hidden = T.untimed || !r.inView;
    const shown = T.k === null ? r.steps : r.steps.slice(0, r.k);
    $('steptable').innerHTML = '<table><tr><th class="num">#</th><th class="num">t</th><th>event <span class="gl">(source → sink)</span></th><th>log line</th><th>decision</th></tr>' +
      shown.map((s, i) => `<tr class="${i === r.k - 1 && T.k !== null ? 'sel' : ''}"><td class="num">${i + 1}</td><td class="num mono">${esc(L.fmt(s.t))}</td><td class="mono">${esc(arrowForm(s.ev))}</td><td class="mono" style="color:var(--secondary)">${esc(logForm(s.ev))}</td><td class="${s.status === 'now' ? 'k-keep' : 'k-skip'}">${esc(fmtReason(s.reason, L))}</td></tr>`).join('') + '</table>';
    // result
    const rows = Object.entries(r.thr).sort((a, b) => T.dir === 'back' ? b[1] - a[1] : a[1] - b[1]);
    let html = '';
    if (!r.inView) html = `<p class="shelf">${esc(T.ent)} is not in this view: there is nothing to trace from. Outside the window or the recorded event types, the trace ends without warning.</p>`;
    else {
      html += `<p><span class="big">${r.ents.size}</span> ${r.ents.size === 1 ? 'entity' : 'entities'}, <span class="big">${r.kept.size}</span> ${r.kept.size === 1 ? 'event' : 'events'}${T.k !== null && r.k < r.steps.length ? ' so far' : ''}</p>`;
      if (T.untimed) html += `<p class="hint">Plain reachability follows every arrow regardless of time, so an event that happened after its effect can look like a cause.</p>`;
      else html += `<table><tr><th>entity</th><th class="num">${T.dir === 'back' ? 'threshold' : 'joined at'}</th></tr>${rows.map(([x, t]) => `<tr><td class="mono">${esc(dn(x))}</td><td class="num mono">${esc(L.fmt(t))}</td></tr>`).join('')}</table>
        <p class="hint">${T.dir === 'back' ? 'Threshold of an entity (King and Chen\'s time threshold): the time of the event through which it joined the trace; a later event into it cannot matter.' : 'Forward tracking follows an event if its source is in the trace and the event is no earlier than the time the source joined; then its sink joins, at the event\'s time.'}</p>`;
      // entry point: where the attack entered the host; in a backtrack, the connections from outside are the candidates
      const ext = [...r.ents].filter(x => x !== T.ent && PL.objType(x) === 'socket:external').sort();
      if (T.dir === 'back' && !T.untimed && ext.length) html += `<p class="shelf"><b>Candidate entry points</b> (connections from outside in the trace): ${ext.map(x => `<span class="mono">${esc(x)}</span>`).join(', ')}. The <b>entry point</b> is where the attack entered the host; the trace narrows it down but does not say which one it is.</p>`;
      if (r.view.length < L.log.length) html += `<p class="hint">${L.log.length - r.view.length} of ${L.log.length} events are not in this view (dotted).</p>`;
    }
    $('trres').innerHTML = html;
    $('st-note').textContent = T.k === null ? '' : (r.now ? `t=${L.fmt(r.now.t)}: ${arrowForm(r.now.ev)} (${logForm(r.now.ev)}) · ${fmtReason(r.now.reason, L)}` : 'Press step to read the first event.');
    renderCompare(r);
  }
  const fmtReason = (s, L) => (L.small ? s : s.replace(/\((\d+)\)/g, (m, t) => `(${L.fmt(+t)})`)).replace(/w1u(\d+)/g, 'u$1');
  function describe(L, T) {
    const v = [];
    if (T.ops.size < OPS.length) v.push('without ' + OPS.filter(o => !T.ops.has(o) && L.log.some(e => e[3] === o)).join(', '));
    if (T.win) v.push(`window ${L.fmt(T.win[0])}–${L.fmt(T.win[1])}`);
    if (T.part !== 'none' && L.toy) v.push(T.part === 'units' ? 'one unit per request' : 'misplaced units');
    return `${L.name}: ${T.untimed ? 'reachability' : T.dir === 'back' ? 'backtrack' : 'forward track'} from ${T.ent}@${L.fmt(T.t)}${v.length ? ', ' + v.join(', ') : ''}`;
  }
  function renderCompare(r) {
    const T = S.tr, cur = { desc: describe(r.L, T), ents: new Set(r.ents), n: r.kept.size };
    S.tr.current = cur;
    if (!T.pinned) { $('cmp').innerHTML = '<p class="hint">Nothing pinned yet.</p>'; return; }
    const p = T.pinned, gained = [...cur.ents].filter(x => !p.ents.has(x)).sort(), lost = [...p.ents].filter(x => !cur.ents.has(x)).sort();
    $('cmp').innerHTML = `<table><tr><th></th><th class="num">entities</th><th class="num">events</th></tr>
      <tr><td>pinned: ${esc(p.desc)}</td><td class="num">${p.ents.size}</td><td class="num">${p.n}</td></tr>
      <tr><td>now: ${esc(cur.desc)}</td><td class="num">${cur.ents.size}</td><td class="num">${cur.n}</td></tr></table>
      <p style="margin:6px 0 0;font-size:13px"><b class="k-keep">gained</b> ${gained.length ? gained.map(x => esc(dn(x))).join(', ') : '—'}<br><b>lost</b> ${lost.length ? lost.map(x => esc(dn(x))).join(', ') : '—'}</p>`;
  }

  /* ---------- tab 3: detection ---------- */
  const RULE_HELP = {
    rare: 'Flag an event whose edge type was seen on fewer than k of the previous N days (as on the rarity slide). The naming decides what counts as the same edge: the type (process name, operation, object type), the entity names, or entity names with every connection new (address and port).',
    signature: 'Flag every event of one edge type, optionally only within a time of day. A signature is precise about what it names and blind to everything else.',
    path: 'Flag a send to a socket if, tracing back from it over the last W minutes and at most the given number of edges, the trace reaches an object of the chosen type. Detection that uses the provenance graph.',
    volume: 'Flag an event when one process has done more than n events of one operation within W minutes.'
  };
  const PROCS = ['php-fpm', 'sh', 'cron'], OBJS = ['socket:external', 'socket:db', 'socket:backup', 'file:php', 'file:csv', 'process'];
  const PARAMS = {
    rare: [['k', 'fewer than k days', 1, 10, 1], ['N', 'of the past N days', 1, 30, 1], ['naming', 'naming', [['type', 'edge type'], ['entity', 'entity names'], ['address', 'every connection new']]]],
    signature: [['proc', 'process', PROCS], ['op', 'operation', OPS], ['obj', 'object type', OBJS], ['from', 'from hour', 0, 24, 1], ['to', 'to hour', 0, 24, 1]],
    path: [['W', 'look back W min', 1, 120, 1], ['hops', 'at most hops', 1, 6, 1], ['obj', 'reaches a', OBJS], ['sink', 'send to a', OBJS.filter(o => o.startsWith('socket'))]],
    volume: [['proc', 'process', PROCS], ['op', 'operation', OPS], ['n', 'more than n', 1, 40, 1], ['W', 'within W min', 1, 60, 1]]
  };
  let cache = { key: null, res: null };
  function detResult() {
    const key = S.det.rule + JSON.stringify(S.det.params[S.det.rule]);
    if (cache.key !== key) cache = { key, res: PL.runRule(S.det.rule, D.days, S.det.params[S.det.rule]) };
    return cache.res;
  }
  const config = () => JSON.stringify([S.det.rule, S.det.params[S.det.rule], S.det.split]);
  const paramText = (rule, p) => Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ');

  function renderDetect() {
    const R = S.det, res = detResult(), train = PL.split(D.days, R.split);
    const test = new Set(D.days.map(d => d.day).filter(d => !train.has(d)));
    if (!train.has(R.day)) R.day = [...train].sort((a, b) => b - a).find(d => D.days[d - 1].kind === 'attack') || [...train][0];
    $('rulechips').innerHTML = Object.entries(PL.RULES).map(([id, r]) => `<button class="chip" data-rule="${id}" aria-pressed="${id === R.rule}">${esc(r.name)}</button>`).join('');
    $('rulehelp').textContent = RULE_HELP[R.rule];
    const p = R.params[R.rule];
    $('params').innerHTML = PARAMS[R.rule].map(([k, lab, a, b, st]) => Array.isArray(a)
      ? `<div class="row"><label>${esc(lab)}</label><select data-param="${k}" style="grid-column:span 2">${a.map(o => Array.isArray(o) ? o : [o, o]).map(([v, l]) => `<option value="${v}" ${String(p[k]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`
      : `<div class="row"><label>${esc(lab)}</label><input type="range" data-param="${k}" min="${a}" max="${b}" step="${st}" value="${p[k]}"><output>${p[k]}</output></div>`).join('');
    // split controls
    document.querySelectorAll('[data-split]').forEach(b => b.setAttribute('aria-pressed', b.dataset.split === R.split.mode));
    $('splitctl').innerHTML = R.split.mode === 'chrono'
      ? `<div class="row"><label>train on days 1 to</label><input type="range" data-split-k="cut" min="10" max="55" step="1" value="${R.split.cut}"><output>${R.split.cut}</output></div>`
      : `<div class="row"><label>share for training</label><input type="range" data-split-k="frac" min="0.3" max="0.9" step="0.05" value="${R.split.frac}"><output>${R.split.frac}</output></div>
         <div class="row"><label>seed</label><input type="number" data-split-k="seed" min="1" max="9999" value="${R.split.seed}" style="grid-column:span 2;width:6em"></div>`;
    const trAttack = D.days.filter(d => train.has(d.day) && d.kind === 'attack').length;
    $('splitnote').textContent = `${train.size} training days (${trAttack} with an attack), ${test.size} test days. ` + (R.split.mode === 'chrono' ? 'Training on the past and testing on the future is how a deployed rule meets new data.' : 'Random days mix past and future.');
    drawDayStrip(res, train);
    // training metrics
    const mTr = PL.evaluate(D.days, res, train);
    $('m-train').innerHTML = metricsHTML(mTr, true);
    // test metrics
    const last = R.evals[R.evals.length - 1];
    if (!last) $('m-test').innerHTML = `<div class="lock">Hidden until you evaluate. ${test.size} days are held out.</div>`;
    else $('m-test').innerHTML = (last.config !== config() ? '<p class="stale">The rule or the split changed since the last evaluation. These are the results of evaluation ' + last.n + '.</p>' : `<p class="hint">Evaluation ${last.n}: ${esc(PL.RULES[last.rule].name)} (${esc(last.params)}).</p>`) + metricsHTML(last.test, true);
    $('evallog').innerHTML = R.evals.length ? `<table><tr><th>#</th><th>rule</th><th class="num">train P / R / days</th><th class="num">test P / R / days</th></tr>${R.evals.map(e =>
      `<tr><td>${e.n}</td><td>${esc(PL.RULES[e.rule].name)}<br><span class="hint">${esc(e.params)}; ${esc(e.split)}</span></td><td class="num">${short(e.train)}</td><td class="num">${short(e.test)}</td></tr>`).join('')}</table>` : '';
    renderDetDay(res, train);
  }
  const pct = x => x === null ? '—' : (100 * x).toFixed(0) + ' %';
  const short = m => `${pct(m.precision)} / ${pct(m.recall)} / ${m.detectedDays} of ${m.attackDays}`;
  function metricsHTML(m, perDay) {
    let html = `<table class="metrics">
      <tr><td>days scored</td><td class="num">${m.days}${m.unscored ? ` <span class="hint">(${m.unscored} too early for the rule)</span>` : ''}</td></tr>
      <tr><td>alerts (true / false)</td><td class="num">${m.alerts} (<span class="true">${m.tp}</span> / ${m.fp})</td></tr>
      <tr><td>precision: share of alerts that are true</td><td class="num"><b>${pct(m.precision)}</b></td></tr>
      <tr><td>recall: share of attack events flagged</td><td class="num"><b>${pct(m.recall)}</b></td></tr>
      <tr><td>attack days with a true alert</td><td class="num"><b>${m.detectedDays} of ${m.attackDays}</b></td></tr>
      <tr><td>transfers flagged in time (at or before)</td><td class="num">${m.beforeTransfer} of ${m.transfers}</td></tr>
      <tr><td>false alerts per benign day</td><td class="num">${m.fpPerBenignDay === null ? '—' : m.fpPerBenignDay.toFixed(2)}</td></tr></table>`;
    const att = m.perDay.filter(d => d.kind === 'attack');
    if (perDay && att.length) html += `<table style="margin-top:6px"><tr><th>attack day</th><th class="num">first true alert</th><th class="num">transfer</th><th class="num">lead</th></tr>${att.map(d =>
      `<tr><td>${d.day}</td><td class="num mono">${d.first === null ? '—' : hmOnly(d.first)}</td><td class="num mono">${d.exfil === null ? 'none that day' : hmOnly(d.exfil)}</td><td class="num">${d.lead === null ? '—' : Math.round(d.lead / 60) + ' min'}</td></tr>`).join('')}</table>`;
    return html;
  }
  function drawDayStrip(res, train) {
    const R = S.det, cw = 28, ch = 30, out = [`<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#D2D2D7" stroke-width="2"/></pattern></defs>`];
    D.days.forEach((d, i) => {
      const x = 4 + (i % 30) * cw, y = 6 + Math.floor(i / 30) * (ch + 16), tr = train.has(d.day), r = res[i];
      const n = r.flags.length, sel = d.day === R.day;
      out.push(`<g class="day" data-day="${d.day}">${tr ? `<title>Day ${d.day}${d.note ? ': ' + esc(d.note) : ''}</title>` : `<title>Day ${d.day}: held out for testing</title>`}
        <rect x="${x}" y="${y}" width="${cw - 3}" height="${ch}" fill="${tr ? '#ECECEA' : 'url(#hatch)'}" stroke="${sel ? '#1D1D1F' : '#D2D2D7'}" stroke-width="${sel ? 2 : 1}" style="cursor:${tr ? 'pointer' : 'not-allowed'}"/>
        <text x="${x + (cw - 3) / 2}" y="${y + 12}" text-anchor="middle" class="tick">${d.day}</text>
        ${tr ? `<text x="${x + (cw - 3) / 2}" y="${y + 25}" text-anchor="middle" style="font-size:11px;font-weight:600;fill:${n ? '#C45600' : '#999'}">${r.scored ? n : '–'}</text>` : ''}
        ${tr && d.kind === 'attack' ? `<path d="M${x + cw - 11},${y + 1} h8 v8 z" fill="#C45600"/>` : ''}</g>`);
    });
    out.push(`<text x="4" y="${2 * (ch + 16) + 14}" class="tick">Number: alerts that day (– not scored). Orange corner: a day with an attack (shown for training days only).</text>`);
    $('daystrip').setAttribute('viewBox', `0 0 ${8 + 30 * cw} ${2 * (ch + 16) + 20}`);
    $('daystrip').innerHTML = out.join('');
  }
  function renderDetDay(res, train) {
    const R = S.det, d = D.days[R.day - 1], r = res[R.day - 1], L = getLog('day:' + R.day);
    const flagged = new Set(r.flags.map(j => j));
    $('dayhead').textContent = `Day ${d.day}${d.kind === 'attack' ? ' · attack' : ''}`;
    $('daynote').textContent = (d.note ? d.note + '. ' : '') + `${d.log.length} events. ` + (r.scored ? `${r.flags.length} alerts.` : 'Not scored: fewer than N earlier days.');
    const cls = e => flagged.has(e.i) ? 'alert' : (e[4] ? 'miss' : 'dim');
    drawTimeline($('tl-det'), L, { lanes: L.lanes, events: L.log, life: L.log, cls, ncls: () => '' });
    const al = L.log.filter(e => flagged.has(e.i)).sort(PL.cmp);
    $('alerts').innerHTML = al.length ? '<table><tr><th class="num">time</th><th>log line</th><th>edge type <span class="gl">(process, operation, object)</span></th><th>truth</th><th></th></tr>' + al.map(e =>
      `<tr><td class="num mono">${hms(e[0])}</td><td class="mono">${esc(logForm(e))}</td><td class="mono">${esc(PL.etype(e).join(' '))}</td><td class="${e[4] ? 'true' : 'false'}">${e[4] ? 'attack' : 'benign'}</td><td><button class="btn" data-traceday="${d.day}" data-ev="${e.i}" style="padding:1px 6px;font-size:12px">trace back</button></td></tr>`).join('') + '</table>'
      : '<p class="hint">No alerts on this day.</p>';
    const missed = L.log.filter(e => e[4] && !flagged.has(e.i)).length;
    if (missed) $('alerts').insertAdjacentHTML('beforeend', `<p class="hint">${missed} attack events on this day were not flagged (dashed orange on the timeline).</p>`);
    // the counts a rarity rule uses
    const p = R.params.rare, showRare = R.rule === 'rare' && r.scored;
    $('rarepanel').hidden = !showRare;
    if (showRare) {
      const i = R.day - 1, seen = new Map();
      for (let k = i - p.N; k < i; k++) for (const key of new Set(D.days[k].log.map(e => PL.edgeKey(e, p.naming, D.days[k].day)))) seen.set(key, (seen.get(key) || 0) + 1);
      const today = new Map();
      d.log.forEach(e => { const key = PL.edgeKey(e, p.naming, d.day); today.set(key, (today.get(key) || 0) + 1); });
      const rows = [...today.entries()].map(([key, c]) => [key, c, seen.get(key) || 0]).sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0]));
      $('raregl').textContent = `· on day ${d.day}, with the number of the previous ${p.N} days on which each was seen`;
      $('raretable').innerHTML = `<table><tr><th>edge</th><th class="num">events today</th><th class="num">days of ${p.N}</th></tr>${rows.slice(0, 200).map(([key, c, s]) =>
        `<tr><td class="mono ${s < p.k ? 'true' : ''}">${esc(key)}</td><td class="num">${c}</td><td class="num">${s}</td></tr>`).join('')}</table>${rows.length > 200 ? `<p class="hint">${rows.length - 200} more not shown.</p>` : ''}`;
    }
  }

  /* ---------- events ---------- */
  function setTab(t) {
    S.tab = t;
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    document.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== t);
    if (!location.hash.startsWith('#tab=' + t + '&')) history.replaceState(null, '', '#tab=' + t);   // keep a tab's own link (#tab=atlas&src=S2)
    render();
  }
  function render() { if (S.tab === 'log') renderLog(); else if (S.tab === 'trace') renderTrace(); else if (S.tab === 'detect') renderDetect(); else if (window.PLX && window.PLX[S.tab]) window.PLX[S.tab](); }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

  $('logsel').addEventListener('change', e => { S.logId = e.target.value; S.sel = null; renderLog(); });
  $('csvfile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(text => {
      const { log, errors } = PL.parseCSV(text);
      $('csverr').textContent = errors.length ? `${errors.length} lines not read: ${errors.slice(0, 3).join('; ')}` : '';
      if (!log.length) { $('csverr').textContent = 'No events found. ' + $('csverr').textContent; return; }
      if (log.length > 400) $('csverr').textContent += ` ${log.length} events: the drawing will be crowded.`;
      S.custom = { name: f.name, log }; S.logId = 'custom'; S.sel = null;
      const L = getLog('custom'); Object.assign(S.tr, { logId: 'custom', ent: L.dp[0], t: L.dp[1], ops: new Set(OPS), win: null, part: 'none', k: null });
      renderLog();
    });
  });
  // selection on tab 1 (graph, timeline, table)
  function selectFrom(e) {
    const ev = e.target.closest('[data-ev]'), ent = e.target.closest('[data-ent]');
    if (ev) S.sel = { ev: ev.dataset.ev.split(',').map(Number) }; else if (ent) S.sel = { ent: ent.dataset.ent }; else S.sel = null;
    renderLog();
  }
  ['g-log', 'tl-log', 'evtable'].forEach(id => $(id).addEventListener('click', selectFrom));

  // tab 2
  $('presets').addEventListener('click', e => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const [kind, i] = b.dataset.preset.split(':');
    if (kind === 'toy') applyPreset('toy', TOY_PRESETS[+i][1]); else if (kind === 'sshd') applyPreset('sshd', SSHD_PRESETS[+i][1]); else applyPreset('day:31', DAY_PRESETS[+i][1]);
  });
  $('trlog').addEventListener('change', e => {
    const L = getLog(e.target.value);
    Object.assign(S.tr, { logId: e.target.value, ent: L.dp[0], t: L.dp[1], dir: 'back', ops: new Set(OPS), win: null, part: 'none', k: null, untimed: false });
    renderTrace();
  });
  document.querySelectorAll('[data-dir]').forEach(b => b.addEventListener('click', () => {
    const L = getLog(S.tr.logId); S.tr.dir = b.dataset.dir; S.tr.k = null;
    const ts = L.log.filter(e => (S.tr.dir === 'back' ? e[2] : e[1]) === S.tr.ent).map(e => e[0]);
    if (ts.length) S.tr.t = S.tr.dir === 'back' ? Math.max(...ts) : Math.min(...ts);
    renderTrace();
  }));
  function setDP(ent, t) {
    const L = getLog(S.tr.logId); S.tr.ent = ent; S.tr.k = null;
    if (t === undefined) { const ts = L.log.filter(e => (S.tr.dir === 'back' ? e[2] : e[1]) === ent).map(e => e[0]); if (ts.length) t = S.tr.dir === 'back' ? Math.max(...ts) : Math.min(...ts); }
    if (t !== undefined) S.tr.t = t;
    renderTrace();
  }
  $('trent').addEventListener('change', e => setDP(e.target.value));
  $('trt').addEventListener('change', e => { S.tr.t = +e.target.value; S.tr.k = null; renderTrace(); });
  $('untimed').addEventListener('change', e => { S.tr.untimed = e.target.checked; S.tr.k = null; renderTrace(); });
  $('opchecks').addEventListener('change', e => { const op = e.target.dataset.op; if (e.target.checked) S.tr.ops.add(op); else S.tr.ops.delete(op); S.tr.k = null; renderTrace(); });
  function readWin() {
    const L = getLog(S.tr.logId), a = L.parse($('wfrom').value), b = L.parse($('wto').value);
    if ($('wfrom').value === '' && $('wto').value === '') S.tr.win = null;
    else S.tr.win = [a === null ? (L.small ? 1 : 0) : a, b === null ? (L.small ? L.tmax : 86400) : b];
    S.tr.k = null; renderTrace();
  }
  $('wfrom').addEventListener('change', readWin); $('wto').addEventListener('change', readWin);
  $('wreset').addEventListener('click', () => { S.tr.win = null; S.tr.k = null; renderTrace(); });
  $('part').addEventListener('change', e => { S.tr.part = e.target.value; S.tr.k = null; renderTrace(); });
  $('st-next').addEventListener('click', () => { const n = computeTrace().steps.length; S.tr.k = S.tr.k === null ? 1 : Math.min(n, S.tr.k + 1); renderTrace(); });
  $('st-back').addEventListener('click', () => { S.tr.k = S.tr.k === null ? Math.max(0, computeTrace().steps.length - 1) : Math.max(0, S.tr.k - 1); renderTrace(); });
  $('st-run').addEventListener('click', () => { S.tr.k = null; renderTrace(); });
  $('pin').addEventListener('click', () => { S.tr.pinned = S.tr.current; renderTrace(); });
  $('unpin').addEventListener('click', () => { S.tr.pinned = null; renderTrace(); });
  function traceClick(e) {
    const ev = e.target.closest('[data-ev]'), ent = e.target.closest('[data-ent]');
    const L = getLog(S.tr.logId);
    if (ent) setDP(ent.dataset.ent);
    else if (ev) { const x = L.log[+ev.dataset.ev.split(',').pop()]; setDP(S.tr.dir === 'back' ? x[2] : x[1], x[0]); }
  }
  ['g-tr', 'tl-tr'].forEach(id => $(id).addEventListener('click', traceClick));

  // tab 3
  $('rulechips').addEventListener('click', e => { const b = e.target.closest('[data-rule]'); if (b) { S.det.rule = b.dataset.rule; renderDetect(); } });
  $('params').addEventListener('input', e => {
    const k = e.target.dataset.param; if (!k) return;
    const v = e.target.tagName === 'SELECT' ? e.target.value : +e.target.value;
    S.det.params[S.det.rule][k] = v;
    if (e.target.type === 'range') e.target.nextElementSibling.textContent = v;
    clearTimeout(renderDetect.t); renderDetect.t = setTimeout(renderDetect, e.target.type === 'range' ? 60 : 0);
  });
  document.querySelectorAll('[data-split]').forEach(b => b.addEventListener('click', () => { S.det.split.mode = b.dataset.split; renderDetect(); }));
  $('splitctl').addEventListener('input', e => {
    const k = e.target.dataset.splitK; if (!k) return;
    S.det.split[k] = +e.target.value; if (e.target.type === 'range') e.target.nextElementSibling.textContent = e.target.value;
    clearTimeout(renderDetect.t); renderDetect.t = setTimeout(renderDetect, 60);
  });
  $('daystrip').addEventListener('click', e => {
    const g = e.target.closest('[data-day]'); if (!g) return;
    const d = +g.dataset.day; if (!PL.split(D.days, S.det.split).has(d)) return;
    S.det.day = d; renderDetect();
  });
  $('evalbtn').addEventListener('click', () => {
    const R = S.det, res = detResult(), train = PL.split(D.days, R.split);
    const test = new Set(D.days.map(d => d.day).filter(d => !train.has(d)));
    R.evals.push({ n: R.evals.length + 1, rule: R.rule, params: paramText(R.rule, R.params[R.rule]), config: config(),
      split: R.split.mode === 'chrono' ? `train 1–${R.split.cut}` : `random ${R.split.frac}, seed ${R.split.seed}`,
      train: PL.evaluate(D.days, res, train), test: PL.evaluate(D.days, res, test) });
    renderDetect();
  });
  $('alerts').addEventListener('click', e => {
    const b = e.target.closest('[data-traceday]'); if (!b) return;
    const d = D.days[+b.dataset.traceday - 1], x = d.log[+b.dataset.ev];
    Object.assign(S.tr, { logId: 'day:' + d.day, dir: 'back', ent: x[2], t: x[0], ops: new Set(OPS), win: null, part: 'none', k: null, untimed: false });
    setTab('trace');
  });

  // links: #tab=trace, #tab=trace&preset=toy:4 (the examples, counted from 0; also sshd:0), #tab=log&log=day:31, #tab=log&log=sshd
  const m = location.hash.match(/tab=(\w+)/), pr = location.hash.match(/preset=(toy|day|sshd):(\d+)/), lg = location.hash.match(/log=(toy|sshd|day:\d+)/);
  if (lg) { S.logId = lg[1]; const L = getLog(lg[1]); Object.assign(S.tr, { logId: lg[1], ent: L.dp[0], t: L.dp[1] }); }
  if (pr) { const P = { toy: TOY_PRESETS, day: DAY_PRESETS, sshd: SSHD_PRESETS }[pr[1]]; if (P[+pr[2]]) applyPreset(pr[1] === 'day' ? 'day:31' : pr[1], P[+pr[2]][1]); }
  setTab(m && ['log', 'trace', 'detect', 'atlas', 'graphs', 'about'].includes(m[1]) ? m[1] : 'log');
})();
