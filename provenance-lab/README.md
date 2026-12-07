# Provenance Lab (M2a companion, v2)

An offline page for lecture M2a (provenance graphs). Open `index.html` in a browser: no server, no network, no build step. Data are loaded with `<script src>`, so it also works from `file://`.

## Tabs

1. **The record.** A log as a provenance graph and as a timeline (one lane per entity). Selecting an event or an entity highlights it in the graph, the timeline and the event table. Built-in logs: the 14-event log of the slides, the sshd example previewed in lecture 06 (written as a log of 5 events, times 1–5 added), and the 60 synthetic days of the portal. You can also open your own CSV (`t,source,sink,op`, optional 5th column `label`). The arrow must point the way information flows: a read is file → process, a write is process → file.
2. **Tracing back and forward.** Backtracking and forward tracking, the lecture's procedure (King and Chen 2003) with time thresholds.
   - **Detection point:** choose an entity and a time, and backward or forward.
   - **Step mode:** reads the log one event per click and shows the reason for each event followed or skipped, plus the threshold of every entity in the trace.
   - **Ignore time:** a toggle that shows plain reachability, the error of the reachability slide.
   - **The view:** the window; the scope (this host); the granularity: coverage (event types recorded) and units of `w1` (u1–u3, one per request, or split at t=6).
   - **Entry point:** a backtrack lists the connections from outside in the trace as candidate entry points.
   - **Compare:** pin a result, change the view, and see which entities are gained and lost.
   - **Examples from the slides:** one button per result of the deck.
3. **Detection rules.** Four rules with parameters:
   - **Rare edge type:** as on the rarity slide, with three namings.
   - **Signature on edge type.**
   - **Read-then-send path:** a backtrack from every outgoing send.
   - **Volume per process.**

   The 60 days are split into training and test days, either by date (the default) or as random days with a seed. Tune on the training days, where alerts, ground truth and an edge-type table are visible. Then press **evaluate on the test days**. Every evaluation is logged, and a test result is marked stale when the rule or the split has changed since. Any alert can be traced back on tab 2.

4. **A real attack: ATLAS.** Attacks S1–S4 of ATLAS, converted by the course converter, or raw lines converted in the browser (two excerpts of S1, or your own preprocessed ATLAS log). Choose a detection point (by default the attacker's address) and backtrack, forward track, or both (as in the plan, §13.5).
   - **The view:** event types recorded, where the record starts relative to the attack, a share of events kept (with a seed), a filter for system-library reads, and the **scope**: which entity types are monitored (processes, system files, other files, network addresses, domain names) and which named entities are not (for example `firefox` or `.dll`). An event is kept only if both its entities are monitored; the tab lists the ground-truth entities left outside the scope.
   - **DNS clock offsets:** S1 250,093 s, S3 338 s and S4 6 s, as the converter estimates them. S2 uses 1 s, checked by hand: the converter's estimate (−144,435 s) takes an earlier visit to the attacker's server, 40 h before the attack, for the first connection.
   - **Converter settings** (raw lines only): this host's IP, the attacker's domain, the DNS clock offset (estimated or set), one-way connections, DNS edges, labels.
   - **Results:** trace size, recall of the attack's entities (strict or loose ground truth), which entities were missed, a drawing of the trace near the detection point, a histogram over time, and the trace's events.
   - **Runs:** add runs to a table, or produce the standard rows of the plan's table in one click.
5. **Whole graphs: StreamSpot.** The 600 StreamSpot graphs as raw counts of their 26 edge types, scored with MAGIC's evaluation: train on benign graphs, score by distance to the k nearest (k = 10, 20, 30 or 40), AUC over repeated draws. The settings are limited on purpose (the course plan, §8.3, says why). The result is compared with MAGIC's (0.9995 ± 0.0007, run by the course). The bars show one graph's edge-type counts against the benign mean, and the start of twelve graphs (two per scenario) is drawn as a graph, to show what StreamSpot records: node ids and types and edge types, without names, times or an attack label on any edge. A threshold panel contrasts a threshold set from the training graphs with the best-F1 threshold chosen on the test labels.

Links: `index.html#tab=trace`, `#tab=trace&preset=toy:4` (examples counted from 0: `toy:0` reachability … `toy:9` window from t=8, `day:0` … `day:4` the incident-day windows, `sshd:0` … `sshd:4` the lecture 06 example), `#tab=log&log=day:31`, `#tab=log&log=sshd`, `#tab=atlas&src=S2` (`S1`–`S4`, `raw:window`, `raw:late`), `#tab=graphs`.

## Data

Synthetic and invented for teaching. Generated by `uu-1dt118/data_driven/export_provlab.py`, which imports the course scripts:
- **Days 1–31:** exactly the slides' 30-day history and incident day (`m2a_day_log.py`).
- **Days 32–60:**
  - attack variants: day 35 morning; day 38 through w2; day 42 another file name; days 45–46 split over two days; day 49 a noisy attacker; days 52–56 a daily low-and-slow export;
  - benign traps: staff exports on days 40 and 57, and a user's monitoring script on day 44.

**Ground truth.** As on the rarity slides, an event belongs to the attack if it touches an attacker socket (`sockA…`), or if a web worker writes or reads the file the attacker had it write. The backup job's reads of that file are normal work (incident day: 7 flags, 2 by the attack, 5 by normal work). A transfer counts as caught in time if a true alert comes at or before the answer that carries the file to the attacker.

**Rarity baseline.** Rarity counts the previous *N* days of the whole stream, whatever the split. That is how a deployed rule would run, and it is why attacks on earlier days make later ones look normal. Days with fewer than *N* earlier days are not scored.

## Real data (tabs 4 and 5)

Parts of ATLAS (attacks S1–S4, Apache-2.0) and StreamSpot (per-graph histograms, Apache-2.0) are in `datasets/`, 6.1 MB in all, loaded when a tab first needs them. What was included, what was cut and what was left out (MAGIC's pickled graphs, ATLASv2, Unicorn's Wget data, DARPA) is on the About tab. The sources, licences and changes are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The raw excerpts are stored gzipped; the page unpacks them with `DecompressionStream`, which browsers have had since 2023.

## Files

| File | Holds |
|---|---|
| `core.js` | tracing, view, edge types, rules, split, metrics, CSV parsing; no dependencies; browser and node |
| `ui.js` | drawing and interaction only, tabs 1–3 |
| `ui-real.js` | drawing and interaction only, tabs 4–5 |
| `datasets/*.js` | generated: ATLAS S1–S4 events, S1 raw excerpts, StreamSpot histograms |
| `expected-datasets.js` | generated: the results of the course's Python on the downloaded data (the oracle for tabs 4–5) |
| `test-datasets.js` | `node test-datasets.js` (node 18+): the converter, traces, sampling and detector against `expected-datasets.js` and the plan's §13.5 numbers |
| `data.js` | generated: logs, labels, layouts |
| `expected.js` | generated: every result the slides show, computed by the course scripts (the oracle) |
| `test.js` | `node test.js`: checks `core.js` against `expected.js`, against numbers copied from the slides, and properties of the rules and metrics |

## Changing the data

```
cd uu-1dt118/data_driven && python3 export_provlab.py   # writes data.js and expected.js here
cd 1dt118-tool/provenance-lab && node test.js           # must pass

# the real data: download ATLAS S1.zip..S4.zip and StreamSpot all.tar.gz into one folder first
cd uu-1dt118/data_driven && python3 -I export_provlab_datasets.py <download folder> <this folder>   # about 2 min
cd 1dt118-tool/provenance-lab && node test-datasets.js
```

The exporter asserts that days 1–31 are unchanged. `test.js` pins the slide numbers separately, so a change to the course scripts that moves a number on a slide fails a test here.
