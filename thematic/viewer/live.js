/* ---------- Live: the pipeline as one moving picture ----------
   Made in the manner of Tosi's Flow. Every piece of advice is one dot, and the same dots move from scene to scene as
   the pipeline works on them: out of the videos, into a tilted tree you can turn, onto their tags, into a ladder of
   how well they fit, and into the file. A rail on the left names the steps. The thing being worked on sits in the
   corner, the caption under the stage gives the one number that matters, and the controls are the picture itself:
   hold a step to start it, click its ring to pause it, hold the ring to stop it.
   The picture is drawn from the open Thematic file and, while a step runs, from that run's log as it is written. */

const STEPS = [
  { id: "search", run: "search", label: "Search", icon: "magnifying-glass" }, // only when the sources were found rather than given
  { id: "videos", run: null, label: "Videos", icon: "file-lines" },
  { id: "advice", run: "extract", label: "Advice", icon: "quote-left" },
  { id: "tree", run: "tree", label: "Tree", icon: "sitemap" },
  { id: "placed", run: "assign", label: "Placed", icon: "layer-group" },
  { id: "fit", run: "revise", label: "Fit", icon: "rotate-left" },
  { id: "links", run: "links", label: "Links", icon: "diagram-project" },
  { id: "file", run: "report", label: "File", icon: "floppy-disk" },
  { id: "overview", run: "run", label: "Overview", icon: "house" }, // holding it runs the study's whole method
];
const VW = 1000, VH = 600, CX = 440, CY = 300, TILT = 0.5;
/* the study's own words (project.terms), guessed from the sources' kinds only when the file declares none */
const TERM_DEFAULT = { source: ["source", "sources"], excerpt: ["excerpt", "excerpts"], code: ["tag", "tags"] };
function term(k, plural = true) {
  const t = D.project?.terms?.[k];
  let pair = Array.isArray(t) ? t : typeof t === "string" ? [t, `${t}s`] : null;
  if (!pair && k === "source") { const kinds = new Set([...(D.sources?.values() || [])].map((x) => x.kind)); if (kinds.size && [...kinds].every((x) => ["video", "reel", "youtube"].includes(x))) pair = ["video", "videos"]; }
  pair ||= TERM_DEFAULT[k];
  return plural ? pair[1] : pair[0];
}
const Cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const stepLabel = (s) => (s.id === "videos" ? Cap(term("source")) : s.id === "advice" ? Cap(term("excerpt")) : s.label);
/* dots are coloured by the file's first declared category of excerpts with a handful of values (here, the type of
   advice); with none, they are one colour */
const HUE_ORDER = [3, 5, 1, 2, 4, 6, 7, 8];
function colourVar() {
  const p = (D.params || []).find((q) => q.of === "excerpt" && ["nominal", "binary"].includes(q.kind) && (q.levels || []).length >= 2 && q.levels.length <= 8 && !/^loc\.|^check$/.test(q.key));
  return p ? { p, hue: new Map(levelList(p).map((l, i) => [String(l.value), `var(--h${HUE_ORDER[i]})`])), levels: levelList(p) } : null;
}
const kindHue = (a) => (a.kind != null && L.cv?.hue.get(String(a.kind))) || "var(--ink2)";
// the prompt behind a kind of record: the agent that wrote most of them (or the last to change them), from the file
function promptOf(type, last = false) {
  const by = new Map(); let lastBy = null;
  for (const l of S.lines || []) if (l.r?.type === type && l.r.by) { by.set(l.r.by, (by.get(l.r.by) || 0) + 1); lastBy = l.r.by; }
  const id = last ? lastBy : [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const ag = id && D.agents?.get(id);
  return ag ? `${ag.prompt?.path || ag.tool || ag.name || id}` : "";
}
const L = {
  runsUrl: null, runs: [], byStep: {}, live: null, events: [], tasks: new Map(), order: [], run: null, notes: [],
  scene: 0, rot: -0.6, follow: true, timer: null, dirty: true, raw: "", es: null, esRun: null, lastPoll: 0, size: -1,
  dots: new Map(), dragging: false,
  shown: new Set(), queued: new Set(), fq: [], focus: null, replay: null,
};
const tms = (iso) => Date.parse(iso);
const fmtDur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`; };
const fmtNum = (n) => (n ?? 0).toLocaleString("en-GB");
const kTok = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : fmtNum(n));

/* ---------- runs: the index, and the running run's events as they are written ---------- */
function runsBases() {
  if (QS.get("runs")) return [new URL(QS.get("runs").replace(/\/?$/, "/"), location.href).href];
  const src = S.base || (QS.get("src") ? new URL(QS.get("src"), location.href).href : null);
  return src ? [new URL("runs/", src).href, new URL("../runs/", src).href] : [];
}
async function livePoll() {
  if (S.route !== "live" && S.route !== "history") return;
  const bases = runsBases();
  try {
    let idx = null;
    for (const b of L.runsUrl && bases.includes(L.runsUrl) ? [L.runsUrl] : bases) {
      const r = await fetch(b + "index.json", { cache: "no-store" });
      if (r.ok) { idx = await r.json(); L.runsUrl = b; break; }
    }
    // only this study's runs: a runs folder can hold several studies' runs side by side
  const study = (S.file || "").replace(/\.(thematic|sift)\.jsonl$/, "");
  L.runs = (idx?.runs || []).filter((r) => !r.creator || r.creator === study).sort((a, b) => (a.started < b.started ? 1 : -1));
  } catch { L.runs = []; }
  L.byStep = {};
  for (const r of L.runs) if (!L.byStep[r.step]) L.byStep[r.step] = r; // newest run of each step
  // the study's dataset as earlier searches left it: every page tried, kept or dropped (data/packages/<study>/search.json)
  if (L.runsUrl && L.byStep.search) {
    try { const r = await fetch(new URL(`../packages/${encodeURIComponent((S.file || "").replace(/\.(thematic|sift)\.jsonl$/, ""))}/search.json`, L.runsUrl), { cache: "no-store" }); L.pkg = r.ok ? await r.json() : null; } catch { L.pkg = null; }
  } else L.pkg = null;
  const running = L.runs.find((r) => r.status === "running");
  if (running && running.id !== L.live?.id) {
    L.live = running; L.raw = ""; L.events = []; L.size = -1; L.replay = null; L.shown = new Set(); L.queued = new Set(); L.fq = [];
    if (L.follow && S.route === "live") { window.scrollTo({ top: 0 }); setTimeout(() => liveGoTo(running.step === "run" ? STEPS.findIndex((s) => s.id === "advice") : STEPS.findIndex((s) => s.run === running.step)), 900); } // back to the top, then to the step at work
  }
  if (!running && L.live) { await liveFetch(L.live); L.live = null; }
  if (L.live) {
    if (typeof E !== "undefined" && E.server) liveSubscribe(L.live);
    else await liveFetch(L.live);
  }
  L.dirty = true;
}
async function liveFetch(run) {
  try { const t = await (await fetch(L.runsUrl + run.events, { cache: "no-store" })).text(); if (t.length !== L.size) { L.size = t.length; L.raw = t; ingest(t); L.dirty = true; } } catch {}
}
function liveSubscribe(run) {
  if (L.es && L.esRun === run.id) return;
  L.es?.close(); L.esRun = run.id; L.raw = "";
  L.es = new EventSource(`/api/runs/${encodeURIComponent(run.id)}/stream`);
  L.es.addEventListener("ev", (e) => { L.raw += e.data + "\n"; L.fresh = true; });
  L.es.addEventListener("end", () => { L.es.close(); L.es = null; L.esRun = null; L.fresh = true; });
}

function ingest(text) {
  L.events = text.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  L.tasks = new Map(); L.order = []; L.run = null; L.notes = []; L.stageDoes = new Map(); L.stageOn = new Map(); L.activeStage = null;
  for (const e of L.events) {
    const at = tms(e.t);
    if (e.type === "run.start") { L.run = { ...e, at, status: "running" }; for (const t of e.tasks || []) L.tasks.set(t.id, { id: t.id, label: t.label }); (e.method?.stages || []).forEach((st) => L.stageDoes.set(st.id, st.does)); }
    else if (e.type === "stage.start") { L.stageOn.set(e.stage, true); if (!L.stageDoes.has(e.stage)) L.stageDoes.set(e.stage, e.does); L.activeStage = { stage: e.stage, does: e.does, at, seq: e.seq }; }
    else if (e.type === "stage.done") L.stageOn.set(e.stage, false);
    else if (e.type === "run.done" && L.run) { L.run.end = at; L.run.status = e.status; }
    else if (["run.note", "run.stopping", "run.paused", "run.resumed"].includes(e.type)) L.notes.push({ ...e, at: e.at ? tms(e.at) : at });
    else if (e.task) {
      if (!L.tasks.has(e.task)) L.tasks.set(e.task, { id: e.task, label: e.label || e.task });
      const tk = L.tasks.get(e.task);
      if (e.type === "task.start") { tk.label = e.label || tk.label; tk.input = e.input; tk.start = at; tk.stage = e.stage; L.order.push(e.task); }
      if (e.type === "task.prompt") { tk.sent = at; tk.promptChars = e.text?.length || 0; }
      if (e.type === "task.model" && e.item?.type === "agent_message") tk.answerAt = at;
      if (e.type === "task.usage") { tk.usage = e.usage; tk.answerAt ||= at; }
      if (e.type === "task.result") { tk.result = e; tk.resultAt = at; }
      if (e.type === "task.done") tk.doneAt = at;
      if (e.type === "task.failed") { tk.failedAt = at; tk.error = e.error; }
      if (e.type === "task.skipped") tk.skippedAt = at;
    }
  }
}
const busy = (tk) => tk.start && !tk.doneAt && !tk.failedAt && !tk.skippedAt;
/* A run of one step (extract, assign, …) is all one kind of work. A run that follows the study's whole method ("run")
   is made of stages, and each task says which stage it belongs to; its kind of work comes from what that stage does. */
const DOES_STEP = { code: "extract", structure: "tree", place: "assign", revise: "revise", link: "links" };
const KIND_STEP = { quotes: "extract", placements: "assign", nodes: "tree", links: "links" };
function stepOf(tk) {
  if (L.run?.step !== "run") return L.run?.step;
  const does = tk?.stage && L.stageDoes?.get(tk.stage);
  return DOES_STEP[does] || KIND_STEP[tk?.result?.kind] || null;
}
const homeOf = (tk) => STEPS.findIndex((x) => x.run === stepOf(tk));
// the steps at work now: the run's own step, or every stage of a method run that has started and not finished
function workingSteps() {
  if (!L.live || !L.run) return new Set();
  if (L.run.step !== "run") return new Set([L.run.step]);
  return new Set([...(L.stageOn || new Map())].filter(([, on]) => on).map(([sid]) => DOES_STEP[L.stageDoes.get(sid)]).filter(Boolean));
}

/* ---------- the model of the picture: videos, advice, tree, placements ---------- */
function model() {
  const videos = new Map(), advice = new Map();
  const vidOf = (sid) => String(sid || "").replace(/^s:/, "");
  [...(D.sources?.values() || [])].sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id.localeCompare(b.id))
    .forEach((s) => videos.set(vidOf(s.id), { id: vidOf(s.id), title: s.title || s.id, date: s.date, state: s.read ? "read" : s.text || s.kind === "text" ? "waiting" : "listed" }));
  L.cv = colourVar();
  // the quote check is three-way: found, not found, or not checked (yet); only "not found" gets a red ring
  const okOf = (c) => (c === "ok" ? true : c == null || c === "unchecked" ? undefined : false);
  for (const x of D.allExcerpts?.values() || []) {
    const a = (D.byExcerpt?.get(x.id) || []).find((a) => a.primary !== false);
    advice.set(x.id, { id: x.id, video: vidOf(x.source), say: x.say || x.quote, quote: x.quote, ok: okOf(x.check), kind: L.cv ? valOf(L.cv.p, x) : x.attrs?.kind, code: a?.code, fit: a?.fit, at: x.at ? tms(x.at) : 0 });
  }
  // the running run adds what the file does not have yet
  const st = L.run?.step, watching = !!(L.live || L.replay), shown = (k) => !watching || L.shown.has(k);
  if (st === "assign" && watching) advice.forEach((a) => { a.code = undefined; a.fit = undefined; }); // a fresh pass: all wait for their batch
  if (st === "run" && watching) advice.forEach((a) => { a.code = undefined; a.fit = undefined; }); // a method run makes its own tree and places everything on it
  if ((st === "extract" || st === "run") && watching) { const vids = new Set([...L.tasks.values()].filter((t) => stepOf(t) === "extract" || (st === "extract")).map((t) => t.input?.sources?.[0] || t.id)); for (const [id, a] of advice) if (vids.has(a.video)) advice.delete(id); } // re-read videos start empty
  // answers apply in the order they arrived, so a later placement or tree wins
  const answered = [...L.tasks.values()].sort((a, b) => (a.resultAt || a.start || 0) - (b.resultAt || b.start || 0));
  for (const tk of answered) {
    const kindOf = stepOf(tk), vid = tk.input?.sources?.[0] || tk.id;
    if (kindOf === "extract") {
      if (!videos.has(vid)) videos.set(vid, { id: vid, title: tk.label, state: "wait" });
      const v = videos.get(vid);
      v.state = busy(tk) ? "reading" : tk.result ? "read" : tk.failedAt ? "failed" : v.state;
      (tk.result?.rows || []).forEach((r, i) => { const id = `x:${vid}#${i + 1}`; if (!shown(`${tk.id}#${i + 1}`)) return; const old = advice.get(id) || {}; advice.set(id, { ...old, id, video: vid, say: r.advice, quote: r.quote, ok: typeof r.quote_ok === "boolean" ? r.quote_ok : undefined, kind: r.kind, at: (tk.resultAt || 0) + i, fresh: true }); });
    }
    if (kindOf === "assign") {
      for (const r of tk.input?.rows || []) { const a = advice.get(`x:${r.key}`); if (a && busy(tk)) a.glow = true; }
      for (const r of tk.result?.rows || []) { const a = advice.get(`x:${r.key}`); if (a && shown(r.key)) { a.code = `c:${r.tag}`; a.fit = r.fit; a.glow = false; } }
    }
  }
  // with no declared category, the kinds the model returns colour the dots, when there are a handful of them
  if (!L.cv) {
    const kinds = [...new Set([...advice.values()].map((a) => a.kind).filter((k) => k != null && k !== ""))].map(String).sort();
    if (kinds.length >= 2 && kinds.length <= 8) L.cv = { p: null, hue: new Map(kinds.map((k, i) => [k, `var(--h${HUE_ORDER[i]})`])), levels: kinds.map((k) => ({ value: k, label: k })) };
  }
  // the tree: the file's codes, or the nodes a running tree or revise step has just returned
  let nodes = [...(D.codes?.values() || [])].map((c) => ({ id: c.id, parent: D.codes.has(c.parent) ? c.parent : null, name: c.label, def: c.def, order: c.order ?? 1e9 }));
  const treeTask = watching && ["tree", "revise", "run"].includes(st) && answered.filter((t) => t.result?.kind === "nodes").at(-1); // the newest tree
  if (treeTask) nodes = treeTask.result.rows.map((n, i) => ({ id: `c:${n.id}`, parent: n.parent ? `c:${n.parent}` : null, name: n.name, def: n.definition, order: i }));
  const liveLinks = watching && ["links", "run"].includes(st) && answered.find((t) => t.result?.kind === "links");
  const links = liveLinks ? liveLinks.result.rows.map((l) => ({ from: `c:${l.from}`, to: `c:${l.to}`, rel: l.rel })) : liveOf("link").map((l) => ({ from: l.from, to: l.to, rel: l.rel }));
  return { videos, advice, nodes, links };
}

/* ---------- detail: how much each picture shows ----------
   Auto (the default) picks from how much room the stage has and how much data there is. Less, balanced and more are
   the same pictures with fewer or more labels, rows and individual dots; what is left out is summed, never dropped. */
const DETAIL = { less: { labels: 3, rows: 4, pool: 60, nodes: 40 }, balanced: { labels: 5, rows: 7, pool: 180, nodes: 90 }, more: { labels: 99, rows: 99, pool: 1e9, nodes: 1e9 } };
const DETAIL_ORDER = ["auto", "less", "balanced", "more"];
L.detailPick = (() => { try { return localStorage.getItem("thematic.detail") || "auto"; } catch { return "auto"; } })();
L.expand = {};
function detailLevel(n) {
  if (L.detailPick !== "auto") return L.detailPick;
  const u = L.u || 1;
  if (n < 80) return "more";
  return u < 0.55 ? "less" : u < 0.85 ? "balanced" : "more";
}

/* ---------- layouts: where every dot, tile and node goes in each scene ---------- */
function gridIn(n, x0, y0, w, h, maxCell) {
  let cell = Math.min(maxCell, Math.sqrt((w * h) / Math.max(1, n)));
  let cols = Math.max(1, Math.floor(w / cell));
  while (cols * Math.floor(h / cell) < n && cell > 3) { cell *= 0.95; cols = Math.max(1, Math.floor(w / cell)); }
  const used = Math.min(n, cols) * cell, x1 = x0 + (w - used) / 2;
  return (i) => ({ x: x1 + (i % cols) * cell + cell / 2, y: y0 + Math.floor(i / cols) * cell + cell / 2, cell });
}

/* which tags to draw: a tree of any size or depth is drawn with as many tags as the room allows. It starts from the
   top-level branches and keeps opening the branch that holds the most evidence while its tags still fit; a branch left
   closed is drawn as one larger ringed dot that holds everything inside it. Evidence on a hidden tag sits on the
   nearest drawn tag above it, so nothing is lost, only gathered. */
function visibleTree(nodes, adv, budget) {
  const byId = new Map(nodes.map((n) => [n.id, n])), kids = new Map();
  nodes.forEach((n) => { const p = byId.has(n.parent) ? n.parent : null; (kids.get(p) || kids.set(p, []).get(p)).push(n); });
  const w = new Map();
  adv.forEach((a) => { let id = a.code, g = 0; while (id && byId.has(id) && g++ < 40) { w.set(id, (w.get(id) || 0) + 1); id = byId.get(id).parent; } });
  const size = new Map(), sizeOf = (id) => { if (size.has(id)) return size.get(id); let n = 1; (kids.get(id) || []).forEach((k) => (n += sizeOf(k.id))); size.set(id, n); return n; };
  const wt = (id) => w.get(id) || 0;
  if (nodes.length <= budget) return { nodes, rep: (id) => id, hidden: () => 0, wt, all: true };
  const vis = new Set((kids.get(null) || []).map((n) => n.id)), tried = new Set();
  for (;;) {
    const open = [...vis].filter((id) => !tried.has(id) && (kids.get(id) || []).some((k) => !vis.has(k.id))).sort((a, b) => wt(b) - wt(a) || sizeOf(b) - sizeOf(a));
    if (!open.length) break;
    const id = open[0], ks = kids.get(id); tried.add(id);
    if (vis.size + ks.length <= budget) ks.forEach((k) => vis.add(k.id));
  }
  const rep = (id) => { let x = id, g = 0; while (x && byId.has(x) && !vis.has(x) && g++ < 40) x = byId.get(x).parent; return x || id; };
  const hidden = (id) => ((kids.get(id) || []).some((k) => !vis.has(k.id)) ? sizeOf(id) - 1 : 0);
  return { nodes: nodes.filter((n) => vis.has(n.id)), rep, hidden, wt, all: false, shown: vis.size, total: nodes.length };
}
// a radial tree seen from above and tilted, so it reads as 2.5D; L.rot turns it. Room around the circle is shared by
// how much each tag holds (wt), so a big branch gets space and empty tags do not crowd the rim.
function treeLayout(nodes, cx = CX, R1 = 300, wt = null) {
  const kids = new Map(), byId = new Map(nodes.map((n) => [n.id, n]));
  nodes.forEach((n) => { const p = byId.has(n.parent) ? n.parent : null; (kids.get(p) || kids.set(p, []).get(p)).push(n); });
  kids.forEach((v) => v.sort((a, b) => a.order - b.order || String(a.name).localeCompare(String(b.name))));
  const leaves = [], depth = new Map(), top = new Map();
  const walk = (n, d, t) => { depth.set(n.id, d); top.set(n.id, t); const k = kids.get(n.id) || []; if (!k.length) leaves.push(n.id); k.forEach((c) => walk(c, d + 1, t)); };
  (kids.get(null) || []).forEach((r) => walk(r, 0, r.id));
  const maxD = Math.max(1, ...depth.values());
  const ang = new Map();
  const share = leaves.map((id) => 1 + (wt ? Math.sqrt(wt(id)) : 0)), tot = share.reduce((a, b) => a + b, 0) || 1;
  let acc = 0; leaves.forEach((id, i) => { ang.set(id, ((acc + share[i] / 2) / tot) * Math.PI * 2); acc += share[i]; });
  const angOf = (id) => { if (ang.has(id)) return ang.get(id); const k = kids.get(id) || []; let sx = 0, sy = 0; k.forEach((c) => { const a = angOf(c.id); sx += Math.cos(a); sy += Math.sin(a); }); const a = Math.atan2(sy, sx); ang.set(id, a); return a; };
  nodes.forEach((n) => angOf(n.id));
  const R0 = 46, pos = new Map();
  nodes.forEach((n) => {
    const d = depth.get(n.id) ?? 0, r = R0 + ((R1 - R0) * (d + 1)) / (maxD + 1), a = ang.get(n.id) + L.rot;
    pos.set(n.id, { x: cx + r * Math.cos(a), y: CY + r * Math.sin(a) * TILT, z: Math.sin(a), d, a, r, leaf: !(kids.get(n.id) || []).length });
  });
  return { pos, kids, depth, top, maxD, byId, R1, cx };
}
const hueOf = (id, T) => D.hue?.get(id) || D.hue?.get(T?.top.get(id)) || "var(--accent)";

function liveLayout(scene, M) {
  const z = L.zoom.at(-1);
  if (z && L.zoomScene === scene) { const out = zoomLayout(z, M); if (out) return out; L.zoom = []; } // what it pointed at has gone
  return sceneLayout(scene, M);
}
// the sources a search brought in: one tile per page, each fetched by its own call
const foundSources = () => (L.byStep.search ? [...(D.sources?.values() || [])].filter((v) => v.url || v.attrs?.url) : []); // links someone gave are not a search
// while a search runs (or is replayed), its pages come from the run's log: listed, being fetched, kept or dropped
function searchPages() {
  let finding = false, now = [];
  if (L.run?.step === "search" && L.tasks.size) {  // the search running (or replayed) now, from its log
    const find = L.tasks.get("find"), byUrl = new Map([...L.tasks.values()].filter((t) => t.input?.kind === "candidate").map((t) => [t.input.url, t]));
    finding = !find?.doneAt;
    now = (find?.result?.rows || []).map((c) => {
      const t = byUrl.get(c.url), r = t?.result, row = r?.rows?.[0] || {};
      const st = !t ? "listed" : r ? (r.kind === "gathered" ? "read" : "failed") : t.failedAt ? "failed" : "reading";
      const note = r?.kind === "gathered" ? `kept · ${row.lines} lines` : r?.kind === "dropped" ? `dropped · ${row.problem || ""}` : t?.failedAt ? "failed" : t ? "fetching…" : "waiting";
      return { ...c, st, note, startAt: t?.start || 0, doneAt: t?.resultAt || t?.failedAt || 0, file: row.file, lines: row.lines, sections: row.sections, language: row.language, problem: row.problem || t?.error };
    });
  }
  const seen = new Set(now.map((x) => x.url));  // and what the dataset already held before it
  const before = (L.pkg?.candidates || []).filter((c) => !seen.has(c.url)).map((c) => ({ url: c.url, site: c.site || "", title: c.title || "", variant: c.variant || "", earlier: true,
    st: c.status === "gathered" ? "read" : "failed", note: c.status === "gathered" ? "kept earlier" : `dropped earlier · ${c.problem || ""}`,
    file: c.file, language: c.language, problem: c.problem, fetched: c.fetched, why: c.why, facts: c.facts }));
  if (!now.length && !before.length && !finding) return null;
  return { finding, now, before, pages: [...before, ...now], kept: [...before, ...now].filter((x) => x.st === "read").length };
}
// the list beside the tiles, newest on top: pages being fetched, then what just finished, then what waits, then what
// earlier searches kept. A dropped page shows for a few seconds and then leaves, so the list keeps to what is kept.
function searchList(sp) {
  const t = Date.now(), by = (k) => (a, b) => b[k] - a[k], mark = (x) => ({ ...x, fresh: L.live && t - x.doneAt < 1600 });
  const fetching = sp.now.filter((x) => x.st === "reading").sort(by("startAt"));
  const done = sp.now.filter((x) => x.st === "read" || (x.st === "failed" && L.live && t - x.doneAt < 8000)).sort(by("doneAt")).map(mark);
  const waiting = sp.now.filter((x) => x.st === "listed");
  return [...fetching, ...done, ...waiting, ...sp.before.filter((x) => x.st === "read")];
}
function searchLayout(M) {
  const out = { dots: new Map(), tiles: [], nodes: [], edges: [], rows: [], arcs: [] };
  const sp = searchPages();
  if (sp) {
    const shown = sp.pages.filter((pg) => pg.st !== "failed" || (L.live && !pg.earlier));
    const g2 = gridIn(shown.length, 60, 110, 360, 400, 54);
    shown.forEach((pg, i) => { const q = g2(i); out.tiles.push({ id: pg.url, x: q.x, y: q.y, s: q.cell * 0.8, state: pg.st === "read" ? "kept" : pg.st, title: pg.title }); });
    out.search = sp;
    return out;
  }
  const vids = new Map([...M.videos.values()].map((v) => [v.id, v]));
  const found = foundSources(), g = gridIn(found.length, 70, 110, 860, 400, 54);
  found.forEach((v, i) => { const p = g(i); out.tiles.push({ id: v.id, x: p.x, y: p.y, s: p.cell * 0.8, state: vids.get(v.id)?.state || "read", title: `${v.title || v.id} · ${v.attrs?.site || ""}` }); });
  return out;
}
function sceneLayout(scene, M) {
  if (STEPS[scene]?.id === "search") return searchLayout(M);
  scene -= 1; // the scenes below are numbered from Sources, as they were before Search came first
  const out = { dots: new Map(), tiles: [], nodes: [], edges: [], rows: [], arcs: [] };
  const det = DETAIL[(out.level = detailLevel(M.advice.size))];
  const vids = [...M.videos.values()], tilePos = new Map(), tg = gridIn(vids.length, 70, 110, 860, 400, 54);
  vids.forEach((v, i) => tilePos.set(v.id, tg(i)));
  const byVideo = new Map(vids.map((v, i) => [v.id, i]));
  const adv0 = [...M.advice.values()].sort((a, b) => (byVideo.get(a.video) ?? 1e9) - (byVideo.get(b.video) ?? 1e9) || a.id.localeCompare(b.id));
  const VT = visibleTree(M.nodes, adv0, det.nodes);
  const adv = VT.all ? adv0 : adv0.map((a) => (a.code ? { ...a, code: VT.rep(a.code) } : a)); // gathered onto the tags that are drawn
  out.gathered = VT.all ? null : { shown: VT.shown, total: VT.total };
  const T = scene === 3 ? treeLayout(VT.nodes, CX, 300, VT.wt) : treeLayout(VT.nodes, 500, 245, VT.wt); // Tree and Links: centred and smaller, so labels fit both sides
  const color = (a) => (scene >= 2 && a.code && T.pos.has(a.code) ? hueOf(a.code, T) : kindHue(a));
  const cls = (a) => `${a.ok === false ? "bad" : ""} ${a.fit === "loose" && scene >= 3 ? "loose" : ""} ${a.glow ? "glow" : ""}`;

  if (scene === 0 || scene === 1) { // the videos as tiles; then the advice out of them, coloured by kind
    // beside the dots, the newest entries in words: what the model called each one, and the words it took it from
    if (scene === 1 && adv.length) out.feed = { x: 500, y: 60, w: 480, h: 490, rows: det.rows };
    // with the feed on the right, everything else keeps to the left half: the sources as a band on top, the dots below
    const band = out.feed ? gridIn(vids.length, 40, 70, 420, 100, 24) : null;
    vids.forEach((v, i) => { const p = band ? band(i) : tilePos.get(v.id); out.tiles.push({ id: v.id, x: p.x, y: p.y, s: p.cell * 0.8, state: v.state, title: v.title, faint: scene === 1 && !band }); });
    const g = out.feed ? gridIn(adv.length, 40, 190, 420, 350, 16) : gridIn(adv.length, 60, 100, 880, 420, 16);
    adv.forEach((a, i) => {
      if (scene === 0) { const p = tilePos.get(a.video) || { x: CX, y: CY }; out.dots.set(a.id, { x: p.x, y: p.y, r: 0, c: color(a), cls: cls(a) }); return; }
      const p = g(i); out.dots.set(a.id, { x: p.x, y: p.y, r: Math.max(1.6, p.cell * 0.34), c: color(a), cls: cls(a) });
    });
    if (scene === 1) out.legend = (L.cv?.levels || []).map((l) => [L.cv.hue.get(String(l.value)), l.label]);
    return out;
  }
  if (scene === 2 || scene === 3 || scene === 5) { // the tree; in Placed and Links the dots sit on their tags
    const placed = scene !== 2;
    [...T.pos.entries()].sort((a, b) => a[1].z - b[1].z).forEach(([id, p]) => {
      const n = T.byId.get(id), parent = T.pos.get(n.parent);
      if (parent) out.edges.push({ x1: parent.x, y1: parent.y, x2: p.x, y2: p.y, z: (p.z + parent.z) / 2, c: hueOf(id, T),
        // control points: leave the parent along its own direction, arrive at the child along the child's direction
        c1x: parent.x + (p.r - parent.r) * 0.5 * Math.cos(parent.a), c1y: parent.y + (p.r - parent.r) * 0.5 * Math.sin(parent.a) * TILT,
        c2x: p.x - (p.r - parent.r) * 0.5 * Math.cos(p.a), c2y: p.y - (p.r - parent.r) * 0.5 * Math.sin(p.a) * TILT });
      out.nodes.push({ id, x: p.x, y: p.y, z: p.z, r: p.leaf ? 2.5 : 4.5 - Math.min(2, p.d) * 0.6, c: hueOf(id, T), name: n.name, def: n.def, top: p.d === 0, a: p.a, hidden: VT.hidden(id) });
    });
    // tags grow with the advice they hold, counted through everything below them
    const held = new Map();
    if (placed) adv.forEach((a) => { if (!a.code || !T.pos.has(a.code)) return; let id = a.code; while (id) { held.set(id, (held.get(id) || 0) + 1); id = T.byId.get(id)?.parent; } });
    out.nodes.forEach((n) => { const k = held.get(n.id) || 0; if (placed) n.r = Math.min(10, 1.6 + Math.sqrt(k) * (n.top ? 0.55 : 0.8)); if (n.hidden) n.r = Math.max(n.r, 3.5); n.k = k; });
    if (placed && scene === 3) out.tally = [...(T.kids.get(null) || [])].map((n) => ({ id: n.id, name: n.name, k: held.get(n.id) || 0, c: hueOf(n.id, T) })).sort((a, b) => b.k - a.k);
    const pool = adv.filter((a) => !placed || !a.code || !T.pos.has(a.code));
    const cap = L.expand.pool ? 1e9 : det.pool, drawn = Math.min(pool.length, cap);
    const noTree = !VT.nodes.length, lowY = noTree && scene === 2 ? 525 : 470; // with no tree the waiting dots sit low, under the words
    const pg = scene === 2 ? gridIn(drawn + (pool.length > cap ? 1 : 0), 300, lowY, 400, noTree ? 50 : 90, 7) : gridIn(drawn + (pool.length > cap ? 1 : 0), 845, 470, 150, 120, drawn > 200 ? 6 : 9);
    const poolIdx = new Map(pool.map((a, i) => [a.id, i])), near = new Map();
    if (pool.length > cap) { const p = pg(drawn); out.more = { key: "pool", x: p.x, y: p.y, n: pool.length - cap }; }
    else if (L.expand.pool && pool.length > det.pool) { const p = pg(drawn - 1); out.more = { key: "pool", x: p.x + p.cell, y: p.y, n: 0 }; }
    adv.forEach((a) => {
      if (poolIdx.has(a.id)) {
        const i = poolIdx.get(a.id);
        if (i >= cap) { out.dots.set(a.id, { x: out.more.x, y: out.more.y, r: 0, c: color(a), cls: "" }); return; } // summed into +N
        const p = pg(i); out.dots.set(a.id, { x: p.x, y: p.y, r: Math.max(1.5, p.cell * 0.32), c: color(a), cls: cls(a), op: scene === 5 ? 0.25 : 1 }); return;
      }
      const p = T.pos.get(a.code), k = near.get(a.code) || 0; near.set(a.code, k + 1);
      const ga = k * 2.399963, rr = 3 + 2.1 * Math.sqrt(k);
      out.dots.set(a.id, { x: p.x + rr * Math.cos(ga), y: p.y + rr * Math.sin(ga) * TILT * 1.6, r: 1.7 + (p.z + 1) * 0.35, c: color(a), cls: cls(a), op: scene === 5 ? 0.22 : 0.5 + (p.z + 1) * 0.25 });
    });
    const waiting = scene === 2 || (scene === 3 && workingSteps().has("assign"));
    if (pool.length) out.bin = { x: scene === 2 ? 300 : 845, y: scene === 2 ? lowY - 10 : 458, n: pool.length, label: noTree ? "Not in a tree yet" : waiting ? "Waiting to be placed" : "Fits nowhere" };
    // no tree yet: the stage shows what there is, the model's own words for each entry so far
    if (noTree && adv.length && scene !== 5) out.feed = { x: scene === 2 ? 300 : 250, y: 60, w: 400, h: (scene === 2 ? lowY - 10 : 440) - 30 - 60, rows: Math.min(8, det.rows + 2), head: `No tree yet. What the model has written so far` };
    // branch labels in two columns beside the tree, spaced so they never overlap, each with a leader line to its
    // branch. In Placed the live tally names the branches instead, so the tree carries no words at all.
    out.labels = [];
    if (!(placed && scene === 3)) {
      const u = L.u || 1, fontPx = 12 * Math.max(0.72, u), charW = (fontPx * 0.56) / u, lineH = (fontPx * 1.7) / u; // in drawing units
      const colL = T.cx - T.R1 - 24, colR = T.cx + T.R1 + 24, gap = Math.max(19, lineH);
      const fit = (name, room) => { const n = Math.max(6, Math.floor(room / charW)); return name.length > n ? name.slice(0, n - 1).trimEnd() + "…" : name; };
      // name only the largest branches: five at full size, three when the drawing is small
      const sizeOf = (id) => [...T.pos.keys()].filter((q) => T.top.get(q) === id).length;
      const named = new Set([...(T.kids.get(null) || [])].sort((a, b) => sizeOf(b.id) - sizeOf(a.id)).slice(0, det.labels).map((n) => n.id));
      const sides = { l: [], r: [] };
      (T.kids.get(null) || []).filter((n) => named.has(n.id)).forEach((n) => { const p = T.pos.get(n.id); sides[Math.cos(p.a) < 0 ? "l" : "r"].push({ n, p }); });
      for (const side of ["l", "r"]) {
        const items = sides[side].sort((a, b) => a.p.y - b.p.y);
        let y = -Infinity;
        items.forEach(({ n, p }) => { y = Math.max(p.y, y + gap); out.labels.push({ x: side === "l" ? colL : colR, y, nx: p.x, ny: p.y, z: p.z, side, name: fit(n.name, side === "l" ? colL - 6 : VW - colR - 6), full: n.name, c: hueOf(n.id, T) }); });
        // pull the column back up if it ran off the bottom of the stage
        const over = (out.labels.filter((l) => l.side === side).at(-1)?.y || 0) - (VH - 40);
        if (over > 0) out.labels.filter((l) => l.side === side).forEach((l) => (l.y -= over));
      }
    }
    if (scene === 5) { // arrows to hidden tags start and end at the dot that holds them; arrows inside one dot are left out
      const seen = new Set();
      M.links.forEach((l) => { const f = VT.rep(l.from), t = VT.rep(l.to), a = T.pos.get(f), b = T.pos.get(t), k = `${f}>${t}`;
        if (a && b && f !== t && !seen.has(k)) { seen.add(k); out.arcs.push({ a, b, rel: l.rel, c: hueOf(f, T) }); } });
    }
    out.rotatable = true;
    return out;
  }
  if (scene === 4) { // fit: a ladder of branches, as in Tosi's concern ladder
    const tops = [...(T.kids.get(null) || [])].map((n) => ({ n, items: adv.filter((a) => a.code && T.top.get(a.code) === n.id) })).sort((a, b) => b.items.length - a.items.length);
    const none = adv.filter((a) => !a.code || !T.pos.has(a.code));
    const keep = tops.slice(0, det.rows), rest = tops.slice(det.rows);
    const rows = [...keep.map((t) => ({ id: t.n.id, name: t.n.name, def: t.n.def, items: t.items, c: hueOf(t.n.id, T) })),
      ...(rest.length ? [{ name: `${rest.length} smaller branches`, def: rest.map((t) => t.n.name).join(", "), items: rest.flatMap((t) => t.items), c: "var(--ink3)" }] : []),
      { name: "Fits nowhere", def: `${Cap(term("excerpt"))} no ${term("code", false)} covers, the evidence for the next revision.`, items: none, c: "var(--ink3)" }];
    const cell = 8.2, x0 = 400, perLine = Math.floor(540 / cell);
    let y = 60;
    rows.forEach((row) => {
      const lines = Math.max(1, Math.ceil(row.items.length / perLine)), h = Math.max(40, lines * cell + 16);
      out.rows.push({ id: row.id, y, h, name: row.name, n: row.items.length, good: row.items.filter((a) => a.fit === "good").length, def: row.def, c: row.c });
      row.items.sort((a, b) => (a.fit === "good" ? 0 : 1) - (b.fit === "good" ? 0 : 1)).forEach((a, i) => out.dots.set(a.id, { x: x0 + (i % perLine) * cell + cell / 2, y: y + 8 + Math.floor(i / perLine) * cell, r: 2.6, c: row.c, cls: cls(a) }));
      y += h + 4;
    });
    // fit the ladder to the stage by moving rows closer, in the layout itself, so dots and their labels share coordinates
    const s = Math.min(1, (VH - 30) / y), sy = (v) => 60 + (v - 60) * s;
    out.rows.forEach((r) => (r.y = sy(r.y)));
    out.dots.forEach((d) => (d.y = sy(d.y)));
    return out;
  }
  if (scene === 7) { // overview: every dot gathers into a waffle, one block per branch, biggest first
    const tops = [...(T.kids.get(null) || [])].map((n) => ({ n, items: adv.filter((a) => a.code && T.pos.has(a.code) && T.top.get(a.code) === n.id) })).sort((a, b) => b.items.length - a.items.length);
    const none = adv.filter((a) => !a.code || !T.pos.has(a.code));
    // with no tree yet the waffle is one compact block and the entries themselves, in words, fill the room under it
    const noTree = !T.pos.size, cell = noTree ? Math.max(4, Math.min(9, Math.sqrt((480 * 120) / Math.max(1, adv.length)))) : 9, cols = Math.floor((noTree ? 480 : 306) / cell), x0 = 480;
    let i = 0; const blocks = [];
    for (const g of [...tops.map((t) => ({ id: t.n.id, items: t.items, c: hueOf(t.n.id, T), name: t.n.name })), { items: none, c: "var(--ink3)", name: noTree ? "Not in a tree yet" : "Fits nowhere" }]) {
      const start = i;
      g.items.forEach((a) => { out.dots.set(a.id, { x: x0 + (i % cols) * cell, y: 90 + Math.floor(i / cols) * cell, r: noTree ? cell * 0.36 : 3.3, c: noTree ? kindHue(a) : g.c, cls: `${a.fit === "loose" ? "loose" : ""} ${a.ok === false ? "bad" : ""}` }); i++; });
      if (g.items.length && !noTree) blocks.push({ id: g.id, name: g.name, n: g.items.length, c: g.c, y: 90 + Math.floor(start / cols) * cell });
    }
    if (noTree && adv.length) { const y = 90 + Math.ceil(i / cols) * cell + 24; out.feed = { x: x0 - 10, y, w: 500, h: Math.max(160, 570 - y), head: `Newest ${term("excerpt")} first · no tree yet` }; }
    out.overview = { blocks, tops, none: none.length };
    return out;
  }
  // file: the dots settle into the lines of one document
  const g = gridIn(adv.length, 335, 115, 330, 390, 14);
  adv.forEach((a, i) => { const p = g(i); out.dots.set(a.id, { x: p.x, y: p.y, r: Math.max(1.4, p.cell * 0.28), c: color(a), cls: "" }); });
  out.file = { x: 310, y: 95, w: 380, h: 430 };
  return out;
}

/* ---------- going deeper: overview first, then zoom and filter, then details on demand ----------
   Clicking a thing on any scene opens it as a sub-step: scene 4 becomes 4.1 (a branch), 4.2 (a tag inside it, or one
   piece of advice), and so on. Every view, a scene or a sub-step, places the same dots by the same ids, so going from
   any view to any other is one movement of the same objects. What a view does not show folds up into the breadcrumb
   at the top left, where the way back is. See "Moving between views" in docs/guides/viewer.md for the full table. */
L.zoom = []; L.zoomScene = 0;
L.railShut = (() => { try { return localStorage.getItem("thematic.liveRail") === "shut"; } catch { return false; } })();
function foldRail() { L.railShut = !L.railShut; try { localStorage.setItem("thematic.liveRail", L.railShut ? "shut" : "open"); } catch {} drawRail(); requestAnimationFrame(fitArt); setTimeout(() => draw(), 260); }
const CRUMB = { x: 24, y: 14 };
const zpathOf = (code, M) => { const by = new Map(M.nodes.map((n) => [n.id, n])), out = []; let id = code, g = 0; while (by.has(id) && g++ < 20) { out.unshift(by.get(id)); id = by.get(id).parent; } return out; };
const studyName = () => (S.file || "").replace(/\.(thematic|sift)\.jsonl$/, "");
const pageOf = (url) => { const sp = searchPages(); if (!sp) return null; const pg = sp.pages.find((x) => x.url === url); if (!pg) return null;
  const c = (L.pkg?.candidates || []).find((x) => x.url === url) || {}; return { ...c, ...Object.fromEntries(Object.entries(pg).filter(([, v]) => v != null && v !== "")) }; };
// the words a gathered page was copied into, fetched once from the package
L.pageText = new Map();
function pageText(pg) {
  if (!pg?.file || !L.runsUrl) return null;
  if (!L.pageText.has(pg.file)) {
    L.pageText.set(pg.file, "");
    fetch(new URL(`../packages/${encodeURIComponent(studyName())}/sources/${encodeURIComponent(pg.file)}`, L.runsUrl), { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : "")).then((t) => { L.pageText.set(pg.file, t); L.dirty = true; draw(); }).catch(() => {});
  }
  return L.pageText.get(pg.file);
}
function zoomLayout(z, M) {
  const out = { dots: new Map(), tiles: [], nodes: [], edges: [], rows: [], arcs: [], zoom: z };
  if (z.kind === "page") {
    const pg = pageOf(z.id); if (!pg) return null;
    out.tiles.push({ id: pg.url, x: 170, y: CY, s: 150, state: pg.st === "read" ? "kept" : pg.st, title: pg.title, big: true });
    out.page = pg;
    return out;
  }
  out.level = detailLevel(M.advice.size); const det = DETAIL[out.level];
  const adv = [...M.advice.values()];
  const kindC = (a) => kindHue(a);
  const fold = (a) => out.dots.set(a.id, { x: CRUMB.x, y: CRUMB.y, r: 0, c: kindC(a), cls: "", op: 0 }); // context folds into the breadcrumb
  const cls = (a) => `${a.ok === false ? "bad" : ""} ${a.fit === "loose" ? "loose" : ""}`;
  if (z.kind === "tag") {
    const by = new Map(M.nodes.map((n) => [n.id, n])); if (!by.has(z.id)) return null;
    const root = by.get(z.id), under = new Set([z.id]); let grew = true;
    while (grew) { grew = false; for (const n of M.nodes) if (n.parent && under.has(n.parent) && !under.has(n.id)) { under.add(n.id); grew = true; } }
    // the branch as its own small world: the tag in the middle, what is inside it around it
    const sub = M.nodes.filter((n) => under.has(n.id) && n.id !== z.id).map((n) => ({ ...n, parent: n.parent === z.id ? null : n.parent }));
    const VZ = visibleTree(sub, adv.filter((a) => a.code && under.has(a.code)), det.nodes);
    const T = treeLayout(VZ.nodes, 330, 250, VZ.wt), c = hueOf(z.id, { top: new Map() }) || "var(--accent)";
    const P = new Map(T.pos); P.set(z.id, { x: 330, y: CY, z: 0, d: -1, a: 0, r: 0 });
    const hue = D.hue?.get(z.id) || D.hue?.get(zpathOf(z.id, M)[0]?.id) || "var(--accent)";
    out.nodes.push({ id: z.id, x: 330, y: CY, z: 1, r: 7, c: hue, name: root.name, def: root.def, top: true, a: 0 });
    [...T.pos.entries()].sort((a, b) => a[1].z - b[1].z).forEach(([id, p]) => {
      const n = T.byId.get(id), parent = n.parent ? T.pos.get(n.parent) : P.get(z.id);
      out.edges.push({ x1: parent.x, y1: parent.y, x2: p.x, y2: p.y, z: p.z, c: hue, c1x: (parent.x + p.x) / 2, c1y: parent.y, c2x: (parent.x + p.x) / 2, c2y: p.y });
      out.nodes.push({ id, x: p.x, y: p.y, z: p.z, r: VZ.hidden(id) ? 5 : p.leaf ? 3 : 4.5, c: hue, name: n.name, def: n.def, top: false, a: p.a, hidden: VZ.hidden(id) });
    });
    const mine = adv.filter((a) => a.code && under.has(a.code)), near = new Map();
    adv.forEach((a) => {
      if (!(a.code && under.has(a.code))) return fold(a);
      const rc = VZ.rep(a.code), p = P.get(rc) || P.get(z.id), k = near.get(rc) || 0; near.set(rc, k + 1);
      const ga = k * 2.399963, rr = 6 + 3 * Math.sqrt(k);
      out.dots.set(a.id, { x: p.x + rr * Math.cos(ga), y: p.y + rr * Math.sin(ga) * TILT * 1.6, r: 2.6, c: hue, cls: cls(a), op: 0.55 + ((p.z ?? 0) + 1) * 0.22 });
    });
    const held = (id) => mine.filter((a) => a.code === id || zpathOf(a.code, M).some((n) => n.id === id)).length;
    const kids = M.nodes.filter((n) => n.parent === z.id).map((n) => ({ id: n.id, name: n.name, k: held(n.id) })).sort((a, b) => b.k - a.k);
    out.panel = { kind: "tag", id: z.id, name: root.name, def: root.def, hue, n: mine.length, good: mine.filter((a) => a.fit === "good").length, kids, items: mine, path: zpathOf(z.id, M) };
    out.rotatable = true;
    return out;
  }
  if (z.kind === "video") {
    const v = M.videos.get(z.id); if (!v) return null;
    const mine = adv.filter((a) => a.video === z.id);
    const cap = L.expand.list ? 1e9 : det.rows * 2, step = Math.min(34, 470 / Math.max(1, Math.min(mine.length, cap)));
    adv.forEach((a) => { if (a.video !== z.id) return fold(a); });
    // the picture follows what there is: a few lines sit in the middle, not at the top; nothing at all shows the video itself
    const shown = Math.min(mine.length, cap) + (mine.length > cap ? 1 : 0), y0 = Math.max(80, CY - ((shown - 1) * step) / 2);
    mine.forEach((a, i) => out.dots.set(a.id, i < cap ? { x: 70, y: y0 + i * step, r: 4, c: kindC(a), cls: cls(a) } : { x: 70, y: y0 + cap * step, r: 0, c: kindC(a), cls: "" }));
    if (!mine.length) out.tiles.push({ id: v.id, x: 300, y: CY, s: 180, state: v.state, title: v.title, big: true });
    out.panel = { kind: "video", id: z.id, v, items: mine, cap, step, y0, empty: !mine.length };
    return out;
  }
  if (z.kind === "dot") {
    const a = M.advice.get(z.id); if (!a) return null;
    const sibs = adv.filter((b) => b.id !== a.id && a.code && b.code === a.code), cap = Math.min(sibs.length, det.pool > 1e6 ? 60 : det.rows * 3);
    const hue = a.code ? D.hue?.get(a.code) || D.hue?.get(zpathOf(a.code, M)[0]?.id) || kindC(a) : kindC(a);
    adv.forEach((b) => { if (b.id !== a.id && !(a.code && b.code === a.code)) fold(b); });
    out.dots.set(a.id, { x: 230, y: 290, r: 16, c: hue, cls: cls(a) });
    sibs.forEach((b, i) => { const t = (i / Math.max(1, cap)) * Math.PI * 2 - Math.PI / 2, R = 120 + (i % 2) * 22;
      out.dots.set(b.id, i < cap ? { x: 230 + R * Math.cos(t), y: 290 + R * Math.sin(t), r: 3.2, c: hue, cls: cls(b), op: 0.7 } : { x: 230, y: 290, r: 0, c: hue, cls: "" }); });
    out.panel = { kind: "dot", id: a.id, a, hue, v: M.videos.get(a.video), path: a.code ? zpathOf(a.code, M) : [], sibs: sibs.length };
    return out;
  }
  return null;
}
// the panel of words beside a sub-step, laid out at the drawing's scale like the overview
function zoomPanel(P) {
  const pct = (x, y) => `left:${(x / VW) * 100}%;top:${(y / VH) * 100}%`;
  const quote = (a) => `<li data-zoomdot="${esc(a.id)}" style="--hue:${kindHue(a)}"><i class="${a.ok === false ? "bad" : ""} ${a.fit === "loose" ? "loose" : ""}"></i><span>${esc(a.say || a.quote || "")}</span></li>`;
  const lvl = DETAIL[L.lastLayout?.level || "balanced"], more = (n, key) => (n > 0 ? `<li class="zmore" data-more="${key}">+${fmtNum(n)} more</li>` : L.expand[key] ? `<li class="zmore" data-more="${key}">show fewer</li>` : "");
  if (P.kind === "tag") {
    const cap = L.expand.list ? 1e9 : lvl.rows * 2, items = [...P.items].sort((a, b) => (a.fit === "good" ? 0 : 1) - (b.fit === "good" ? 0 : 1));
    return `<div class="lzp" style="${pct(600, 50)};--hue:${P.hue}"><div class="zh"><i></i>${esc(P.name)}</div>
      <small class="zsub">${fmtNum(P.n)} ${term("excerpt")} · ${Math.round((P.good / Math.max(1, P.n)) * 100)}% fit well</small>
      ${P.def ? `<p class="zdef">${esc(P.def)}</p>` : ""}
      ${P.kids.length ? `<div class="zlab">Inside it</div><ul class="zkids">${P.kids.slice(0, L.expand.kids ? 1e9 : lvl.rows).map((k) => `<li data-zoom="${esc(k.id)}"><span>${esc(k.name)}</span><b>${k.k}</b></li>`).join("")}${more(P.kids.length - (L.expand.kids ? 1e9 : lvl.rows), "kids")}</ul>` : ""}
      <div class="zlab">${Cap(term("excerpt"))}</div><ul class="zq">${items.slice(0, cap).map(quote).join("")}${more(items.length - cap, "list")}</ul></div>`;
  }
  if (P.kind === "video") {
    const rows = P.items.slice(0, P.cap).map((a, i) => `<div class="zline" data-zoomdot="${esc(a.id)}" style="${pct(86, P.y0 + i * P.step)}">${esc(a.say || "")}</div>`).join("");
    // how far this one has got, as four steps
    const at = { listed: 0, waiting: 1, reading: 1, read: 2 }[P.v.state] ?? 2, placed = P.items.length && P.items.every((a) => a.code);
    const stage = ["found", "text ready", "read", "placed"].map((w, k) => `<span class="${k <= at || (k === 3 && placed) ? "done" : ""} ${k === at + 1 && !(k === 3 && placed) ? "next" : ""}">${w}</span>`).join("");
    const sub = [P.v.date, `${fmtNum(P.items.length)} ${P.items.length === 1 ? term("excerpt", false) : term("excerpt")}`].filter(Boolean).join(" · ");
    const why = P.items.length ? "" : `<p class="zdef">${P.v.state === "read" ? `Read in full; nothing was taken from it.` : P.v.state === "waiting" ? "Its text is ready. It is read the next time the reading step runs." : "It is on the list, but its text has not been made yet."}</p>`;
    // with nothing beside it, the panel sits next to the video in the middle; with a list, beside the list's top
    const where = P.empty ? `${pct(430, CY)}` : `${pct(640, Math.max(50, P.y0 - 30))}`;
    return rows + (P.items.length > P.cap || L.expand.list ? `<div class="lmoredot" data-more="list" style="${pct(70, P.y0 + P.cap * P.step)}">${P.items.length > P.cap ? `+${P.items.length - P.cap}` : "−"}</div>` : "") +
      `<div class="lzp ${P.empty ? "mid" : ""}" style="${where}"><div class="zh">${esc(P.v.title || P.v.id)}</div><small class="zsub">${esc(sub)}</small><div class="zstage" title="How far this ${esc(term("source", false))} has got">${stage}</div>${why}</div>`;
  }
  const a = P.a;
  return `<div class="lzp" style="${pct(420, 60)};--hue:${P.hue}"><div class="zh"><i></i>${esc(a.say || "")}</div>
    ${a.quote ? `<blockquote class="${a.ok === false ? "bad" : ""}">${esc(a.quote)}</blockquote><small class="zsub">${a.ok === false ? "This quote was not found word for word in the source's text." : a.ok ? "Found word for word in the source's text." : "Not checked against the source's text yet."}</small>` : ""}
    <div class="zlab">From</div><p class="zdef" data-zoomvid="${esc(a.video)}">${esc(P.v?.title || a.video)}${P.v?.date ? ` · ${esc(P.v.date)}` : ""}</p>
    <div class="zlab">Tagged</div><p class="zpath">${P.path.length ? P.path.map((n) => `<span data-zoom="${esc(n.id)}">${esc(n.name)}</span>`).join(" › ") : "not placed yet"}${a.fit ? ` · ${a.fit === "loose" ? "loose fit" : "fits well"}` : ""}</p>
    ${P.sibs ? `<small class="zsub">The ring around it: ${P.sibs} other pieces with the same tag. Click one to move to it.</small>` : ""}
    <p class="zopen" data-open="${esc(a.id)}">Open in the outline</p></div>`;
}
/* a list kept in place: items are matched by key, so an update adds, moves or removes rows and never redraws the
   rest; rows that arrive after the first fill slide in. Scrolling and reading are never interrupted. */
function keyedList(box, items, max = 400) {
  const have = new Map([...box.children].filter((c) => c.dataset.k).map((c) => [c.dataset.k, c])), first = !have.size, keep = new Set();
  items.slice(0, max).forEach((it, i) => {
    let el = have.get(it.k);
    if (!el) { el = document.createElement("div"); el.dataset.k = it.k; if (!first) { el.classList.add("new"); setTimeout(() => el.classList.remove("new"), 2400); } }
    if (el.dataset.sig !== it.sig) { el.dataset.sig = it.sig; el.innerHTML = it.html; }
    el.className = `${it.cls || ""}${el.classList.contains("new") ? " new" : ""}`;
    for (const [a, v] of Object.entries(it.attrs || {})) if (el.getAttribute(a) !== v) el.setAttribute(a, v);
    keep.add(it.k);
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
  for (const [k, el] of have) if (!keep.has(k)) el.remove();
}
// one entry of the feed: the model's words for it, the quote they came from, and where
function feedItem(a, M, Lo) {
  const v = M.videos.get(a.video), c = Lo?.dots.get(a.id)?.c || kindHue(a), tag = a.code && M.nodes.find((n) => n.id === a.code)?.name;
  const q = a.quote && a.quote !== a.say ? `<q>${esc(a.quote)}</q>` : "";
  const html = `<b><i></i>${esc(a.say || a.quote || "")}</b>${q}<small>${esc(v?.title || a.video || "")}${tag ? ` · <span>${esc(tag)}</span>` : ""}${a.ok === false ? ` · <em>quote not found</em>` : ""}</small>`;
  return { k: a.id, sig: c + html, html, cls: `lfi ${a.ok === false ? "bad" : ""}`, attrs: { "data-zoomdot": a.id, role: "button", tabindex: "0", style: `--hue:${c}`, title: `Open this ${term("excerpt", false)}` } };
}
// the feed beside the stage: every entry, newest first, in a list that scrolls
function drawFeed(M, Lo) {
  const box = document.getElementById("lfeedbox"); if (!box) return;
  const F = !Lo.panel && Lo.feed;
  box.classList.toggle("off", !F);
  if (!F) return;
  box.style.left = `${(F.x / VW) * 100}%`; box.style.top = `${(F.y / VH) * 100}%`; box.style.width = `${(F.w / VW) * 100}%`; box.style.height = `${(F.h / VH) * 100}%`;
  const all = [...M.advice.values()].sort((a, b) => (b.at || 0) - (a.at || 0) || b.id.localeCompare(a.id));
  const head = `${esc(F.head || `Newest ${term("excerpt")} first`)}<span>${fmtNum(all.length)}</span>`, h = box.querySelector(".lfh2");
  if (h.dataset.h !== head) { h.dataset.h = head; h.innerHTML = head; }
  keyedList(box.querySelector(".lfl"), all.map((a) => feedItem(a, M, Lo)));
}
function crumbs() {
  const el = document.getElementById("lcrumb"); if (!el) return;
  const M = L.lastModel, n = L.zoomScene + 1;
  const name = (z) => z.kind === "page" ? (pageOf(z.id)?.site || z.id).replace(/^www\./, "") : z.kind === "tag" ? D.codes?.get(z.id)?.label || M?.nodes.find((x) => x.id === z.id)?.name || z.id : z.kind === "video" ? M?.videos.get(z.id)?.title || z.id : (M?.advice.get(z.id)?.say || "advice").slice(0, 40);
  const html = !L.zoom.length ? "" : `<span data-crumb="0"><b>${n}</b>${stepLabel(STEPS[L.zoomScene])}</span>` +
    L.zoom.map((z, i) => `<span data-crumb="${i + 1}" class="${i === L.zoom.length - 1 ? "here" : ""}"><b>${n}.${i + 1}</b>${esc(name(z).length > 34 ? name(z).slice(0, 33) + "…" : name(z))}</span>`).join("");
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}
// one way to change view, so every pair of views moves the same way: the dots travel, the words leave first and the
// new words arrive once the dots are on their way, from the right when going deeper and from the left when coming back
function setView(scene, zoom) {
  const deeper = zoom.length > (L.zoomScene === scene ? L.zoom.length : 0);
  const ov = document.getElementById("lover"); if (ov) ov.dataset.dir = deeper ? "in" : "out";
  if (scene !== L.zoomScene && L.zoom.length) { // leave the sub-step first, then change scene: the way back is the way you came
    L.zoom = []; L.expand = {}; draw();
    clearTimeout(L.leg); L.leg = setTimeout(() => { L.leg = null; L.zoomScene = L.scene; L.zoom = L.scene === scene ? zoom : []; draw(); }, 420); // the reader may have moved on meanwhile
    return;
  }
  L.zoomScene = scene; L.zoom = zoom; L.expand = {}; showTarget(null); draw();
}
const drill = (z) => { const top = L.zoom.at(-1); if (top && top.kind === z.kind && top.id === z.id) return; setView(L.scene, top && top.kind === "dot" && z.kind === "dot" ? [...L.zoom.slice(0, -1), z] : [...L.zoom, z]); }; // a sibling replaces, never stacks
const back = (depth = L.zoom.length - 1) => setView(L.scene, L.zoom.slice(0, Math.max(0, depth)));

/* ---------- drawing ---------- */
function viewLive() {
  return `<div id="live" class="lv">
    <div class="lsticky">
      <nav class="lrail" id="lrail" aria-label="Steps"></nav>
      <div class="lstagecol">
        <nav class="lcrumb" id="lcrumb" aria-label="Where you are"></nav>
        <div class="lclock" id="lclock"></div>
        <span class="ldet" id="ldet" role="button" tabindex="0"></span>
        <div class="lstage" id="lstage">
          <div class="lcorner" id="lcorner"></div>
          <aside class="lfocus" id="lfocus" aria-live="polite"></aside>
          <div class="lartwrap" id="lartwrap"><div class="lart" id="lart">
            <svg id="lsv" viewBox="0 0 ${VW} ${VH}" aria-label="The study, one dot per excerpt">
              <defs><marker id="larr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1.5L9,5L0,8.5L2.2,5z" class="larrow"/></marker>
                <filter id="lpencil" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter>
                <filter id="link" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="1" seed="7"/><feDisplacementMap in="SourceGraphic" scale="0.9"/></filter></defs>
              <g id="lfile"></g><g id="ltiles"></g><g id="ledges"></g><g id="lleads"></g><g id="larcs"></g><g id="lnodes"></g><g id="ldots"></g><circle id="lhalo" r="0"/></svg>
            <div class="lover" id="lover"></div>
            <div class="lfeed off" id="lfeedbox" aria-live="polite"><div class="lfh2"></div><div class="lfl fade-y"></div></div>
          </div></div>
          <div class="ltip" id="ltip" hidden></div>
        </div>
        <div class="lcap" id="lcap"></div>
        <input class="lsay" id="lsay" placeholder="Say something to this run" aria-label="Message to the running step" autocomplete="off" hidden>
      </div>
    </div>
    <div style="height:${(STEPS.length - 1) * 100}vh"></div>
  </div>`;
}

const svgEl = (tag, attrs) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

// the drawing keeps its proportions inside the stage; its words are placed in the same box
function fitArt() {
  const st = document.getElementById("lartwrap"), art = document.getElementById("lart");
  if (!st || !art) return;
  const w = Math.min(st.clientWidth, (st.clientHeight * VW) / VH), h = (w * VH) / VW;
  art.style.width = `${w}px`; art.style.height = `${h}px`; art.style.top = `${Math.max(0, (st.clientHeight - h) / 2)}px`;
  art.style.setProperty("--u", (w / VW).toFixed(3)); L.u = w / VW; // the words on the stage scale with the drawing they label
}
addEventListener("resize", () => { if (S.route !== "live") return; fitArt(); const ov = document.getElementById("lover"); if (ov) ov.dataset.h = ""; L.dirty = true; }); // the words are fitted again to the new room

function draw() {
  if (!document.getElementById("live")) return;
  if (!D.sources) { // the file is still loading: a skeleton shaped like the stage
    const ov = document.getElementById("lover");
    if (ov && !ov.dataset.sk) { ov.dataset.sk = "1"; ov.innerHTML = `<div class="lskgrid">${Array.from({ length: 120 }, () => "<i class='sk'></i>").join("")}</div>`; }
    return;
  }
  fitArt();
  const M = model(), sc = L.scene, Lo = liveLayout(sc, M);
  L.lastLayout = Lo; L.lastModel = M;
  document.getElementById("ltiles").innerHTML = Lo.tiles.map((t) => `<rect class="ltile ${t.state} ${t.faint ? "faint" : ""}" data-v="${esc(t.id)}" x="${t.x - t.s / 2}" y="${t.y - t.s / 2}" width="${t.s}" height="${t.s}" rx="${Math.min(6, t.s / 5)}"/>`).join("");
  const f = (v) => v.toFixed(1);
  document.getElementById("ledges").innerHTML = Lo.edges.map((e) => `<path d="M${f(e.x1)},${f(e.y1)} C${f(e.c1x)},${f(e.c1y)} ${f(e.c2x)},${f(e.c2y)} ${f(e.x2)},${f(e.y2)}" style="stroke:${e.c};opacity:${(0.14 + (e.z + 1) * 0.14).toFixed(2)};stroke-width:${(0.6 + (e.z + 1) * 0.35).toFixed(2)}"/>`).join("");
  document.getElementById("lnodes").innerHTML = Lo.nodes.map((n) => `<circle class="lnode ${n.hidden ? "bundle" : ""}" data-n="${esc(n.id)}" cx="${n.x}" cy="${n.y}" r="${(n.r * (0.8 + (n.z + 1) * 0.2)).toFixed(2)}" style="fill:${n.c};opacity:${(0.45 + (n.z + 1) * 0.27).toFixed(2)}"/>`).join("");
  document.getElementById("lleads").innerHTML = (Lo.labels || []).map((l) => { const ex = l.side === "l" ? l.x + 4 : l.x - 4, mx = (l.nx + ex) / 2;
    return `<path d="M${f(l.nx)},${f(l.ny)} C${f(mx)},${f(l.ny)} ${f(mx)},${f(l.y)} ${f(ex)},${f(l.y)}" style="stroke:${l.c}"/>`; }).join("");
  document.getElementById("larcs").innerHTML = Lo.arcs.map((a) => {
    const d = Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y), lift = 26 + d * 0.32, z = (a.a.z + a.b.z) / 2;
    const c1 = [a.a.x + (a.b.x - a.a.x) * 0.25, a.a.y + (a.b.y - a.a.y) * 0.25], c2 = [a.a.x + (a.b.x - a.a.x) * 0.75, a.a.y + (a.b.y - a.a.y) * 0.75];
    const shadow = `M${f(a.a.x)},${f(a.a.y)} C${f(c1[0])},${f(c1[1] + 6)} ${f(c2[0])},${f(c2[1] + 6)} ${f(a.b.x)},${f(a.b.y)}`;
    const arc = `M${f(a.a.x)},${f(a.a.y)} C${f(c1[0])},${f(c1[1] - lift)} ${f(c2[0])},${f(c2[1] - lift)} ${f(a.b.x)},${f(a.b.y)}`;
    return `<path class="lshadow" d="${shadow}"/><path class="larc" d="${arc}" style="stroke:${a.c};stroke-width:${(0.9 + (z + 1) * 0.5).toFixed(2)};opacity:${(0.45 + (z + 1) * 0.25).toFixed(2)}" marker-end="url(#larr)"><title>${esc(a.rel)}</title></path>`; }).join("");
  document.getElementById("lfile").innerHTML = Lo.file ? `<rect class="lfilecard" x="${Lo.file.x}" y="${Lo.file.y}" width="${Lo.file.w}" height="${Lo.file.h}" rx="16"/>` : "";
  // dots: the same elements across scenes, so they travel from one picture to the next
  const g = document.getElementById("ldots");
  for (const [id, d] of Lo.dots) {
    let c = L.dots.get(id);
    if (!c) { c = svgEl("circle", { "data-d": id }); c.style.transform = `translate(${d.x}px,${d.y}px)`; c.style.r = "0px"; g.appendChild(c); L.dots.set(id, c); }
    c.style.transform = `translate(${d.x}px,${d.y}px)`; c.style.r = `${d.r}px`; c.style.fill = d.c; c.style.stroke = d.c;
    c.style.opacity = d.op ?? 1; c.setAttribute("class", `ldot ${d.cls || ""}`);
  }
  for (const [id, c] of L.dots) if (!Lo.dots.has(id)) { c.remove(); L.dots.delete(id); }
  // words over the stage, placed in viewBox percentages
  const pct = (x, y) => `left:${(x / VW) * 100}%;top:${(y / VH) * 100}%`;
  let over = "";
  if (STEPS[sc]?.id === "fit") over = Lo.rows.map((r) => `<div class="lrow" ${r.id ? `data-zoom="${esc(r.id)}"` : ""} style="${pct(60, r.y)};--hue:${r.c}"><b><i></i>${esc(r.name)}<span class="n">${r.n}</span></b><small>${r.n ? `${r.good} fit well · ` : ""}${esc(r.def || "")}</small></div>`).join("");
  if (Lo.rotatable) over = (Lo.labels || []).map((n) => `<div class="ltop" style="${pct(n.x, n.y)};--hue:${n.c}" data-side="${n.side}" title="${esc(n.full)}">${esc(n.name)}</div>`).join("") +
    (Lo.bin ? `<div class="lbin" style="${pct(Lo.bin.x, Lo.bin.y)}"><b>${esc(Lo.bin.label)}</b> ${Lo.bin.n}</div>` : "") +
    (Lo.tally ? `<div class="ltally" style="${pct(765, 70)}">${Lo.tally.slice(0, DETAIL[Lo.level].rows).map((t) => { const mx = Math.max(1, Lo.tally[0].k); return `<div style="--hue:${t.c}" data-zoom="${esc(t.id)}"><span title="${esc(t.name)}">${esc(t.name)}</span><i style="width:${(t.k / mx) * 100}%"></i><b>${t.k}</b></div>`; }).join("")}${Lo.tally.length > DETAIL[Lo.level].rows ? `<div style="--hue:var(--ink3)" class="others"><span>${Lo.tally.length - DETAIL[Lo.level].rows} smaller branches</span><i style="width:0"></i><b>${Lo.tally.slice(DETAIL[Lo.level].rows).reduce((a, t) => a + t.k, 0)}</b></div>` : ""}</div>` : "") +
    (Lo.more ? `<div class="lmoredot" data-more="${Lo.more.key}" style="${pct(Lo.more.x, Lo.more.y)}" title="${Lo.more.n ? `${Lo.more.n} more not drawn. Click to show them all` : "Click to show fewer"}">${Lo.more.n ? `+${fmtNum(Lo.more.n)}` : "−"}</div>` : "") +
    (STEPS[sc]?.id === "tree" && !Lo.nodes.length && !Lo.feed ? `<div class="lwait" style="${pct(CX, CY)}"><span class="sk line" style="width:160px"></span><span class="sk line" style="width:110px"></span></div>` : "");
  if (Lo.page) {
    const pg = Lo.page, txt = pageText(pg), secs = pg.doneAt && pg.startAt ? Math.round((pg.doneAt - pg.startAt) / 1000) : null;
    const facts = [["Status", pg.st === "read" ? "Kept" : pg.st === "failed" ? "Dropped" : pg.st === "reading" ? "Being fetched now" : "Waiting to be fetched"],
      ["Site", pg.site], ["Style", pg.variant], ["Copied", pg.lines ? `${pg.lines} lines${pg.sections ? ` in ${pg.sections} sections` : ""}` : txt ? `${txt.split("\n").filter((l) => l.trim()).length} lines` : ""],
      ["Language", pg.language], ["Fetched", (pg.fetched || "").replace("T", " ").slice(0, 16)], ["Took", secs != null ? `${secs} s` : ""],
      ["Why it was listed", pg.why], ["Why it was dropped", pg.st === "failed" ? pg.problem : ""]].filter(([, v]) => v);
    over += `<div class="lpagecard" style="${pct(300, 50)}"><b class="lpt">${esc(pg.title || pg.url)}</b><a href="${esc(pg.url)}" target="_blank" rel="noopener">${esc(pg.url)}</a>
      <dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      ${pg.file ? `<div class="lpx"><small>What was copied, word for word</small><div><pre class="fade-y">${txt ? esc(txt.split("\n").slice(0, 80).join("\n")) : "Loading…"}</pre></div></div>` : ""}</div>`;
  }
  if (Lo.search) over += Lo.search.finding && !Lo.search.pages.length
    ? `<div class="lwait" style="${pct(CX, CY)}"><b>Searching the web</b><span class="sk line" style="width:160px"></span><span class="sk line" style="width:110px"></span></div>`
    : `<div class="lsrch fade-y" style="${pct(470, 60)}">${searchList(Lo.search).map((pg) => `<div class="${pg.st}${pg.earlier ? " earlier" : ""}${pg.fresh ? " fresh" : ""}" data-zoompage="${esc(pg.url)}" role="button" tabindex="0" title="${esc(`${pg.title}\n${pg.url}${pg.variant ? `\n${pg.variant}` : ""}\n${pg.note}`)}"><i></i><b>${esc(pg.site.replace(/^www\./, ""))}</b><span>${esc(pg.st === "read" || pg.st === "failed" ? pg.note : pg.variant || pg.title)}</span></div>`).join("")}</div>`;
  if (Lo.overview) {
    const M = L.lastModel, adv = [...M.advice.values()], n = adv.length, ok = adv.filter((a) => a.ok).length, good = adv.filter((a) => a.fit === "good").length;
    const loose = adv.filter((a) => a.fit === "loose").length, vids = [...M.videos.values()].filter((v) => v.state === "read").length, runs = L.runs.slice(0, Lo.level === "more" ? 3 : 2);
    // every number is a way in: it takes you to the scene that shows what it counts
    const sc = (id) => STEPS.findIndex((x) => x.id === id), to = (id) => `data-go="${sc(id)}" role="button" tabindex="0" title="Show ${esc(stepLabel(STEPS[sc(id)]))}"`;
    const card = (num, lab, sub, go) => `<div class="ovc" ${go ? to(go) : ""}><b>${num}</b><span>${lab}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
    over = `<div class="lov" style="${pct(40, 36)}"><div class="ovh">Where the study stands</div>
      <div class="ovcards">${card(fmtNum(vids), `${term("source")} read`, "", "videos")}${card(fmtNum(n), term("excerpt"), (() => { const ch = adv.filter((a) => a.ok !== undefined).length; return ch ? `${Math.round((ok / ch) * 100)}% of ${ch < n ? `${fmtNum(ch)} checked ` : ""}quotes found word for word` : "quotes not checked yet"; })(), "advice")}${card(fmtNum(M.nodes.length), "tags", `${Lo.overview.tops.length} branches`, "tree")}${card(`${Math.round((good / Math.max(1, n)) * 100)}%`, "fit well", `${M.nodes.length ? `${fmtNum(loose)} loose · ${fmtNum(Lo.overview.none)} fit nowhere` : "no tree to fit yet"}`, "fit")}</div>
      ${(() => { const P = progressOf(M), nw = newest(M), mxv = Math.max(1, P.vids);
        const bar = (lab, done, of, pend, unit, go) => `<div class="ovp" ${to(go)}><span>${lab}</span><i><em style="width:${(done / Math.max(1, of)) * 100}%"></em></i><b>${fmtNum(done)}</b><small>${pend ? `${fmtNum(pend)} ${unit}` : "all done"}</small></div>`;
        return `<div class="ovh sm">Done and still to do</div><div class="ovprog">
          ${bar("Read", P.read, mxv, P.waiting + P.listed + P.reading, "to go", "videos")}
          ${bar("Placed", P.placed, Math.max(1, P.adv), P.adv - P.placed, M.nodes.length ? "unplaced" : "wait for a tree", "placed")}</div>
          ${nw ? `<div class="ovnew ${nw.live ? "live" : ""}" ${nw.id ? `data-zoomdot="${esc(nw.id)}" role="button" tabindex="0" title="Open this ${esc(term("excerpt", false))}"` : ""}><i></i><span><small>${L.live ? "Processing now · newest entry" : "Newest entry"} · ${ago(nw.at)}</small><b>${esc((nw.text || "").slice(0, 90))}</b>${nw.where ? `<small>${esc(nw.where.slice(0, 60))}</small>` : ""}</span></div>` : ""}`; })()}
      ${methodHtml()}
      <div class="ovh sm">Latest runs</div><div class="ovruns">${runs.map((r) => `<div ${sc(STEPS.find((x) => x.run === r.step)?.id) >= 0 ? `data-go="${STEPS.findIndex((x) => x.run === r.step)}" role="button" tabindex="0" title="Show the ${esc(r.step)} step"` : ""}><i class="${esc(r.status)}"></i><b>${esc(r.step)}</b><span>${esc(r.started.replace("T", " ").slice(5, 16))}</span><span>${L.live?.id === r.id && L.tasks.size ? `${fmtNum([...L.tasks.values()].filter((t) => t.doneAt).length)} of ${fmtNum(L.tasks.size)} tasks` : `${fmtNum(r.done ?? 0)} tasks`}${r.input_tokens ? ` · ${kTok((r.input_tokens || 0) + (r.output_tokens || 0))} tokens` : ""}</span></div>`).join("") || `<span class="muted">No runs recorded yet</span>`}</div></div>` +
      (() => { // name the blocks big enough to name, on the waffle's right; sum the small ones into one line
        const big = Lo.overview.blocks.filter((b) => b.n >= 40), small = Lo.overview.blocks.filter((b) => b.n < 40);
        let last = -99; const rows = [];
        big.forEach((b) => { const y = Math.max(b.y + 4, last + 20); last = y; rows.push(`<div class="ovb" data-zoom="${esc(b.id || "")}" style="${pct(800, y)};--hue:${b.c}"><b>${b.n}</b>${esc(b.name.length > 26 ? b.name.slice(0, 25) + "…" : b.name)}</div>`); });
        if (small.length) { const y = Math.max(small[0].y + 4, last + 20); rows.push(`<div class="ovb" style="${pct(800, y)};--hue:var(--ink3)"><b>${small.reduce((a, b) => a + b.n, 0)}</b>in ${small.length} smaller groups</div>`); }
        return rows.join("");
      })();
  }
  if (Lo.panel) over = zoomPanel(Lo.panel);
  if (Lo.file) over = `<div class="lfilelab" style="${pct(CX, 545)}"><b>${esc(S.file || "the file")}</b> · ${fmtNum(S.lines?.length)} lines</div>`;
  if (Lo.legend) over = `<div class="llegend" style="${pct(60, 548)}">${Lo.legend.map(([c, l]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join("")}${[...L.lastModel.advice.values()].some((a) => a.ok === false) ? `<span><i class="badi"></i>Quote not found</span>` : ""}</div>`;
  const ov = document.getElementById("lover");
  // the words fade in when the view changes (another scene, or deeper or back), never when the data under them does
  const view = `${sc}|${L.zoom.map((z) => z.kind + z.id).join("/")}`;
  if (ov.dataset.view !== view) { ov.dataset.view = view; ov.classList.remove("enter"); void ov.offsetWidth; ov.classList.add("enter"); clearTimeout(L.enterT); L.enterT = setTimeout(() => ov.classList.remove("enter"), 900); ov.dataset.h = ""; }
  if (ov.dataset.h !== over) { ov.dataset.h = over; ov.innerHTML = over; fadeAll(ov); }
  drawFeed(M, Lo);
  document.getElementById("lsv").classList.toggle("rot", !!Lo.rotatable);
  drawRail(); drawCorner(); drawCaption(M); drawClock(); drawDetail(Lo.level); crumbs();
  document.getElementById("live")?.classList.toggle("zoomed", !!L.zoom.length);
}

function stepState(i) {
  const s = STEPS[i], r = s.run && L.byStep[s.run];
  if (L.live && (s.run === L.live.step || workingSteps().has(s.run))) return "live";
  if (r) return r.status === "done" ? "done" : r.status;
  const have = { search: foundSources().length, videos: D.sources?.size, advice: D.allExcerpts?.size, tree: D.codes?.size, placed: D.byExcerpt?.size, fit: D.byExcerpt?.size, links: liveOf("link").length, file: S.lines?.length, overview: S.lines?.length }[s.id];
  return have ? "done" : "next";
}
const liveJob = () => (typeof E !== "undefined" ? E.jobs?.find((j) => j.runs?.includes(L.live?.id) && j.status === "running") : null);
function drawRail() {
  const tot = [...L.tasks.values()], done = tot.filter((t) => t.doneAt || t.failedAt || t.skippedAt).length, frac = tot.length ? done / tot.length : 0, job = liveJob();
  const html = STEPS.map((s, i) => {
    const st = stepState(i), on = i === L.scene;
    const ring = st === "live" ? `<svg class="lring ${job?.paused ? "paused" : ""}" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><circle class="p" cx="10" cy="10" r="8" style="stroke-dasharray:${(Math.max(0.04, frac) * 50.3).toFixed(1)} 60"/></svg>` : "";
    const can = st !== "live" && s.run && s.run !== "search" ? "can" : ""; // a search needs its question and brief, so it starts from the command line
    const about = { search: "Where the sources came from: found on the web, then each page fetched by its own call and copied word for word", videos: `Every ${term("source", false)}, and whether it has been read`, advice: `What was taken from the ${term("source")}, one dot each`, tree: "The tags the evidence is sorted into, as a tree",
      placed: `Each ${term("excerpt", false)} on the tag it was placed on`, fit: "How well each one fits its tag, branch by branch", links: "Arrows between branches that lead to or depend on each other",
      file: "The one file that records all of this, line by line", overview: "Where the study stands now" }[s.id] || "";
    const title = st === "live" ? (job?.paused ? "Paused. Click to resume, hold to stop" : "Running. Click to pause, hold to stop") : `${stepLabel(s)}: ${about}${can ? (s.run === "run" ? ". Hold to run the study's whole method, stage by stage" : ". Hold to run this step again") : ""}`;
    return `<a class="lstep ${st} ${on ? "on" : ""} ${can}" data-step="${i}" title="${title}${st === "live" || can ? " (keyboard: Enter goes there, Shift+Enter acts)" : ""}" tabindex="0" role="button" aria-current="${on ? "step" : "false"}"><span class="ic">${ring || icon(s.icon)}</span><span class="label">${stepLabel(s)}</span></a>`;
  }).join("");
  const fold = `<a class="lfold" role="button" tabindex="0" title="${L.railShut ? "Show the step names" : "Fold the steps to icons"}" aria-label="${L.railShut ? "Show the step names" : "Fold the steps to icons"}">${icon(L.railShut ? "chevron-right" : "chevron-left")}</a>`;
  const rail = document.getElementById("lrail"); if (rail && rail.dataset.h !== fold + html) { rail.dataset.h = fold + html; rail.innerHTML = fold + html; }
  document.querySelector(".lsticky")?.classList.toggle("shut", !!L.railShut);
}
function drawCorner() {
  const el = document.getElementById("lcorner"); if (!el) return;
  const busyT = [...L.tasks.values()].filter(busy), now = Date.now();
  let html;
  const home = L.fq.length ? homeOf(L.fq[0]) : -1;
  const waitingNote = (L.live || L.replay) && L.fq.length && L.scene !== home ? `<div class="ltilecard replay lnew" data-go="${home}"><span class="lci">${icon("tower-broadcast")}</span><span><b>${L.fq.length} new ${L.fq.length === 1 ? "entry" : "entries"}</b><small>in ${esc(STEPS[home] ? stepLabel(STEPS[home]) : "")} · click to watch</small></span></div>` : "";
  if (busyT.length) {
    html = waitingNote + busyT.slice(0, 3).map((tk) => {
      const think = tk.sent && !tk.answerAt, lab = tk.label.length > 30 ? tk.label.slice(0, 29) + "…" : tk.label;
      return `<div class="ltilecard ${think ? "thinking" : ""}"><span class="lci">${icon(think ? "brain" : "paper-plane")}</span><span><b>${esc(lab)}</b><small>${think ? `thinking ${fmtDur(now - tk.sent)}` : tk.sent ? "answered" : "reading"}${tk.promptChars ? ` · ≈${kTok(Math.round(tk.promptChars / 4))} tokens in` : ""}</small></span></div>`;
    }).join("") + (busyT.length > 3 ? `<div class="lmore">+${busyT.length - 3} more at work</div>` : "");
  } else if (waitingNote) html = waitingNote;
  else {
    const kb = S.text ? new Blob([S.text]).size / 1024 : 0;
    const name = (S.file || "No file").replace(/\.(thematic|sift)\.jsonl$/, "");
    const last = L.byStep[STEPS[L.scene]?.run];
    if (last) html = `<div class="ltilecard replay" title="Replay this step's latest run from its log (no model is called)"><span class="lci">${icon("play")}</span><span><b>Replay ${esc(last.step)}</b><small>${esc(last.started.replace("T", " ").slice(5, 16))} · ${fmtNum(last.done ?? 0)} tasks</small></span></div>`;
    else html = `<div class="ltilecard file" title="${esc(S.file || "")}"><span class="lci">${icon("file-lines")}</span><span><b>${esc(name)}</b><small>${fmtNum(S.lines?.length)} lines · ${kb > 1024 ? (kb / 1024).toFixed(1) + " MB" : Math.round(kb) + " KB"}</small></span></div>`;
  }
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}
// each scene makes one point, worked out from the data, and says where the claim comes from
function insights(M) {
  const adv = [...M.advice.values()], n = Math.max(1, adv.length);
  const parent = new Map(M.nodes.map((x) => [x.id, x.parent])), name = new Map(M.nodes.map((x) => [x.id, x.name]));
  const topOf = (id) => { let t = id, g = 0; while (parent.get(t) && g++ < 20) t = parent.get(t); return t; };
  const byTop = new Map(), looseTop = new Map();
  adv.forEach((a) => { if (!a.code || !name.has(a.code)) return; const t = topOf(a.code); byTop.set(t, (byTop.get(t) || 0) + 1); if (a.fit === "loose") looseTop.set(t, (looseTop.get(t) || 0) + 1); });
  const tops = [...byTop.entries()].sort((a, b) => b[1] - a[1]);
  const kinds = new Map(); adv.forEach((a) => a.kind && kinds.set(a.kind, (kinds.get(a.kind) || 0) + 1));
  const topKind = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0];
  const withAdvice = new Set(adv.map((a) => a.video)).size;
  const deg = new Map(); M.links.forEach((l) => { const a = topOf(l.from), b = topOf(l.to); deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1); });
  const hub = [...deg.entries()].sort((a, b) => b[1] - a[1])[0];
  const loosest = [...looseTop.entries()].sort((a, b) => b[1] - a[1])[0];
  return { adv, n, tops, name, topKind, withAdvice, hub, loosest, pct: (x) => `${Math.round((x / n) * 100)}%` };
}
function progressOf(M) {
  const vids = [...M.videos.values()], read = vids.filter((v) => v.state === "read").length;
  const waiting = vids.filter((v) => v.state === "waiting").length, listed = vids.filter((v) => v.state === "listed").length, reading = vids.filter((v) => v.state === "reading").length;
  const adv = [...M.advice.values()], codes = new Set(M.nodes.map((x) => x.id)), placed = adv.filter((a) => a.code && codes.has(a.code)).length;
  return { vids: vids.length, read, waiting, listed, reading, adv: adv.length, placed, known: !!L.prog };
}
// the newest entry: the one that just landed in a run being watched, else the newest excerpt in the file
function newest(M) {
  if (L.live) { // the latest answer of the running step, as soon as it is in the log
    let best = null; for (const t of L.tasks.values()) if (t.result?.rows?.length && (!best || t.resultAt > best.resultAt)) best = t;
    if (best && (!L.landed || best.resultAt > L.landed.at)) { const r = best.result.rows.at(-1), k = best.result.kind;
      return { id: k === "quotes" ? `x:${best.input?.sources?.[0] || best.id}#${best.result.rows.length}` : k === "placements" ? `x:${r.key}` : null, text: r.advice || r.name || `${r.from_name || r.from} → ${r.to_name || r.to}`, where: best.label, at: best.resultAt, live: true }; }
    const busyT = [...L.tasks.values()].filter(busy).sort((a, b) => b.start - a.start)[0];
    if (busyT && !best) return { id: null, text: `Reading ${busyT.label}`, where: "", at: busyT.start, live: true };
  }
  if (L.landed && Date.now() - L.landed.at < 30 * 60e3) return { id: L.landed.id, text: L.landed.text, where: L.landed.label || L.landed.where, at: L.landed.at, live: !!L.live };
  let best = null; for (const x of D.allExcerpts?.values() || []) if (x.at && (!best || x.at > best.at)) best = x;
  return best ? { id: best.id, text: best.say || best.quote, where: D.sources?.get(best.source)?.title || "", at: Date.parse(best.at), live: false } : null;
}
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
function drawCaption(M) {
  const I = insights(M), adv = I.adv, n = adv.length, s = STEPS[L.scene];
  const ok = adv.filter((a) => a.ok).length, checked = adv.filter((a) => a.ok !== undefined).length, codes = new Set(M.nodes.map((x) => x.id)), placed = adv.filter((a) => a.code && codes.has(a.code)).length, good = adv.filter((a) => a.fit === "good").length;
  const vids = [...M.videos.values()], reading = vids.filter((v) => v.state === "reading").length;
  const run = L.byStep[s.run], src = run ? ` · ${run.model || ""}, ${run.effort || ""} effort` : "";
  const t1 = I.tops[0], t2 = I.tops[1], two = t1 && t2 ? Math.round(((t1[1] + t2[1]) / Math.max(1, placed)) * 100) : 0;
  const C = {
    search: (() => { const f = foundSources().length, r = L.byStep.search, sp = searchPages();
      if (sp) { const ds = (S.file || "").replace(/\.(thematic|sift)\.jsonl$/, ""), n = sp.now.length, done = sp.now.filter((x) => x.st === "read" || x.st === "failed").length, keptNow = sp.now.filter((x) => x.st === "read").length;
        const total = `${fmtNum(sp.kept)} ${term("source")} in ${ds}`;
        if (sp.finding && !n) return [total, `Searching the web for more: one call reads the question and the brief, and lists pages that have not been tried yet.`, L.run?.model || ""];
        return [total, n && L.live ? `This search: ${fmtNum(done)} of ${fmtNum(n)} pages fetched, ${fmtNum(keptNow)} kept. Each page is fetched by its own call that sees only that page.` : `${fmtNum(sp.pages.length)} pages tried over ${fmtNum(L.runs.filter((x) => x.step === "search").length)} searches; each was fetched by its own call and copied word for word.`, L.run?.model || ""]; }
      if (!r && !f) return ["The sources were given", `This study started from ${term("source")} someone provided, so nothing was searched.`, D.project?.origin?.from || ""];
      const runs = L.runs.filter((x) => x.step === "search"), failed = runs.reduce((k, x) => k + (x.failed || 0), 0);
      const tried = runs.reduce((k, x) => k + Math.max(0, (x.tasks || 1) - 1), 0) || f, dropped = Math.max(0, tried - f - failed); // every search run: one find, then one call per page
      return [`${fmtNum(f)} ${term("source")} found on the web`, `${fmtNum(tried)} pages were tried, each fetched by its own call and copied word for word${dropped ? `; ${fmtNum(dropped)} did not hold one and were dropped` : ""}${failed ? `; ${fmtNum(failed)} failed` : ""}${runs.length > 1 ? `, over ${runs.length} searches` : ""}.`, r ? `${r.model || ""}` : ""]; })(),
    videos: (() => { const P = progressOf(M), pend = P.waiting + P.listed, src = term("source"), ex = term("excerpt");
      const from = [D.project?.origin?.from, promptOf("source")].filter(Boolean).join(" · ");
      if (reading) return [`${reading} being read now`, `${fmtNum(P.read)} of ${fmtNum(P.vids)} ${src} read so far`, from];
      if (pend) return [`${fmtNum(P.read)} of ${fmtNum(P.vids)} ${src} read`, `${P.waiting ? `${fmtNum(P.waiting)} with text ready` : ""}${P.waiting && P.listed ? ", " : ""}${P.listed ? `${fmtNum(P.listed)} with no text yet` : ""}. Pale tiles are still to come.`, from];
      return [`${fmtNum(I.withAdvice)} of ${fmtNum(P.read)} ${src} gave ${ex}`, P.read > I.withAdvice ? `the other ${fmtNum(P.read - I.withAdvice)} were read in full and gave none` : `every one gave at least one`, from]; })(),
    advice: !n ? [`No ${term("excerpt")} yet`, `${fmtNum(progressOf(M).read)} of ${fmtNum(M.videos.size)} ${term("source")} have been read.`, ""] : [checked ? `${Math.round((ok / checked) * 100)}% of quotes were found word for word` : `${fmtNum(n)} ${term("excerpt")} so far`, `${checked ? `in ${fmtNum(checked)} checked${checked < n ? ` of ${fmtNum(n)}` : ""} ${term("excerpt")}` : "Their quotes have not been checked against the text yet"}${I.topKind && L.cv ? `; most are "${esc(L.cv.levels.find((l) => String(l.value) === String(I.topKind[0]))?.label ?? I.topKind[0])}" (${I.pct(I.topKind[1])})` : ""}.${checked > ok ? " Red rings are the quotes that were not." : ""}`, `${promptOf("excerpt")}${src}`],
    tree: !M.nodes.length && n ? [`No tree yet`, `${fmtNum(n)} ${term("excerpt")} so far, each with the model's own words for it. The tree is built from them in the next step.`, `${promptOf("excerpt")}${src}`] : L.lastLayout?.gathered ? [`${fmtNum(L.lastLayout.gathered.shown)} of ${fmtNum(L.lastLayout.gathered.total)} tags drawn`, `The branches holding the most are opened first; each ringed dot holds the tags inside it. Click one to open it, or raise the detail to draw them all.`, `${promptOf("code")}${src}`] : [t1 && t2 ? `Two branches hold ${two}% of the ${term("excerpt")}` : `${fmtNum(M.nodes.length)} tags`, t1 && t2 ? `${esc(I.name.get(t1[0]) || "")} and ${esc(I.name.get(t2[0]) || "")}, out of ${(L.lastLayout?.nodes || []).filter((x) => x.top).length} branches and ${fmtNum(M.nodes.length)} tags. Drag to turn it.` : "Drag to turn it.", `${promptOf("code")}${src}`],
    placed: !M.nodes.length && n ? [`Nothing placed yet`, `${fmtNum(n)} ${term("excerpt")} wait for a tree to be placed on. Here is what the model has written so far.`, `${promptOf("excerpt")}${src}`] : workingSteps().has("assign") ? [`${fmtNum(placed)} of ${fmtNum(n)} placed so far`, `${fmtNum(n - placed)} waiting for their batch`, `${promptOf("assign")}${src}`]
      : [t1 ? `${esc(I.name.get(t1[0]) || "")} gathers ${Math.round((t1[1] / Math.max(1, placed)) * 100)}% of the ${term("excerpt")}` : `${fmtNum(placed)} placed`, `${fmtNum(placed)} of ${fmtNum(n)} found a tag; ${fmtNum(n - placed)} fit none`, `${promptOf("assign")}${run ? src : ""}`],
    fit: [`${I.pct(good)} fit their tag well`, I.loosest ? `loose fits gather in ${esc(I.name.get(I.loosest[0]) || "")} (${I.loosest[1]}): the first place to revise` : "", `${promptOf("code", true)}${src}`],
    links: [I.hub ? `${esc(I.name.get(I.hub[0]) || "")} connects the most` : `${fmtNum(M.links.length)} arrows`, I.hub ? `${I.hub[1]} of ${fmtNum(M.links.length)} arrows start or end there` : "between branches", `${promptOf("link")}${src}`],
    file: [`${fmtNum(S.lines?.length)} signed lines`, "Every judgement above is one line saying who made it and from what. Click the file to read it as an outline.", S.file || ""],
    overview: !n ? ["This is where the study stands", `${fmtNum(M.videos.size)} ${term("source")}, none read yet. When a run starts, the page goes back to the top and shows each new entry being read.`, S.file || ""] : ["This is where the study stands", `${fmtNum(n)} ${term("excerpt")}, ${M.nodes.length ? `${I.pct(good)} fitting well` : "no tree yet"}. When a new run starts, the page goes back to the top and shows each new entry being read.`, S.file || ""],
  }[s.id];
  const html = `<div><b>${C[0]}</b> <span>${C[1]}</span></div><small>${esc(C[2])}</small>`;
  const el = document.getElementById("lcap"); if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  document.getElementById("lsay").hidden = !liveJob();
}
function drawDetail(level) {
  const el = document.getElementById("ldet"); if (!el) return;
  const n = { less: 1, balanced: 2, more: 3 }[level] || 2, auto = L.detailPick === "auto";
  const html = `<i class="${n >= 1 ? "on" : ""}"></i><i class="${n >= 2 ? "on" : ""}"></i><i class="${n >= 3 ? "on" : ""}"></i>${auto ? "<b>A</b>" : ""}`;
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  el.title = `Detail: ${auto ? `auto (showing ${level})` : level}. Click to change.`; el.setAttribute("aria-label", el.title);
}
function cycleDetail() {
  L.detailPick = DETAIL_ORDER[(DETAIL_ORDER.indexOf(L.detailPick) + 1) % DETAIL_ORDER.length];
  try { localStorage.setItem("thematic.detail", L.detailPick); } catch {}
  L.expand = {}; draw(); toast(`Detail: ${L.detailPick}`);
}
function drawClock() {
  const el = document.getElementById("lclock"); if (!el) return;
  const job = liveJob(), eng = typeof E !== "undefined" && E.server ? E.engines.find((x) => x.id === engineInUse())?.name || "" : "";
  const txt = L.live && L.run ? `${esc(L.run.model || "")} <b>${job?.paused ? "paused" : fmtDur(Date.now() - L.run.at)}</b>` : esc(eng);
  if (el.dataset.h !== txt) { el.dataset.h = txt; el.innerHTML = txt; }
}

/* ---------- scrolling between scenes ---------- */
function sceneFromScroll() {
  const box = document.getElementById("live"); if (!box) return 0;
  const top = box.getBoundingClientRect().top + scrollY;
  return Math.max(0, Math.min(STEPS.length - 1, Math.round((scrollY - top) / innerHeight)));
}
function liveGoTo(i) {
  if (i < 0) return;
  const box = document.getElementById("live"); if (!box) { L.scene = i; return; }
  const top = box.getBoundingClientRect().top + scrollY;
  window.scrollTo({ top: top + i * innerHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
addEventListener("scroll", () => { if (S.route !== "live") return; const i = sceneFromScroll(); if (i !== L.scene) { L.scene = i; showTarget(null); if (L.zoom.length) setView(i, []); else { L.zoomScene = i; L.dirty = true; } } }, { passive: true });
for (const ev of ["wheel", "touchmove"]) addEventListener(ev, () => { if (S.route === "live") L.follow = false; }, { passive: true });

/* ---------- the controls are the picture ----------
   Steps: a short press goes to the step's scene; a press held 700 ms runs it (or, on a running step, stops it); a
   short press on a running step pauses or resumes it. Sliding off the step, a second pointer, a right button or a
   cancelled pointer abandons the hold, so nothing runs by accident. Keyboard: Enter goes to the scene, Shift+Enter
   does what holding does, Space pauses a running step.
   Stage: the nearest dot, tag or video within 18 px is the target, for pointing and for clicking, so small dots are
   easy to hit. Dragging turns the tree only after the pointer has moved 4 px; a click never turns it. The arrow keys
   turn it too, and Escape lets go of a selection. */
const ASSIST_PX = 18, SLOP_PX = 4, HOLD_MS = 700;
let hold = null, press = null;

function cancelHold() { if (!hold) return; clearTimeout(hold.t); hold.el.classList.remove("holding"); hold = null; }
function stepPress(st, viaKey) {
  const i = +st.dataset.step, state = stepState(i);
  if (L.zoom.length && i === L.zoomScene) { L.follow = false; return back(0); } // inside something opened from this step: the step takes you back to it, and never pauses
  if (state === "live") return liveAct("pause");
  liveGoTo(i); L.follow = false;
}
function stepHold(st) { const i = +st.dataset.step, state = stepState(i); if (state === "live" || st.classList.contains("can")) holdAct(i, state); }

// pointer position in drawing units, and the nearest target within the assist radius
function stagePoint(e) {
  const art = document.getElementById("lart"); if (!art) return null;
  const r = art.getBoundingClientRect();
  if (e.clientX < r.left - ASSIST_PX || e.clientX > r.right + ASSIST_PX || e.clientY < r.top - ASSIST_PX || e.clientY > r.bottom + ASSIST_PX) return null;
  return { x: ((e.clientX - r.left) / r.width) * VW, y: ((e.clientY - r.top) / r.height) * VH, k: r.width / VW, r };
}
function nearest(p) {
  const Lo = L.lastLayout; if (!Lo || !p) return null;
  const reach = ASSIST_PX / p.k;
  let best = null;
  // the nearest centre wins, with half of a target's size taken off so a big tag is a little easier to reach
  const consider = (kind, id, x, y, rad) => { const c = Math.hypot(p.x - x, p.y - y), d = c - rad * 0.5; if (c - rad <= reach && (!best || d < best.d)) best = { kind, id, x, y, rad, d }; };
  for (const n of Lo.nodes) consider("node", n.id, n.x, n.y, n.r || 3);
  for (const [id, d] of Lo.dots) if (d.r > 0 && (d.op ?? 1) > 0.3) consider("dot", id, d.x, d.y, d.r);
  for (const t of Lo.tiles) if (!t.faint) consider("tile", t.id, t.x, t.y, t.s / 2);
  return best;
}
function tipFor(t) {
  const M = L.lastModel; if (!t || !M) return "";
  if (t.kind === "dot") { const a = M.advice.get(t.id); return a ? `<b>${esc(a.say || "")}</b>${a.quote ? `<q>${esc(a.quote)}</q>` : ""}<small>${a.code ? esc(D.codes?.get(a.code)?.label || a.code.replace(/^c:/, "")) + (a.fit === "loose" ? " · loose fit" : "") : "not placed yet"}${a.ok === false ? " · quote not found" : ""} · click to open</small>` : ""; }
  if (t.kind === "node") { const n = L.lastLayout.nodes.find((x) => x.id === t.id); return n ? `<b>${esc(n.name)}</b>${n.hidden ? `<small>${n.hidden} more ${n.hidden === 1 ? "tag" : "tags"} inside, gathered into this dot to keep the picture readable. Click to open it.</small>` : ""}<small>${n.k != null ? `${n.k} ${n.k === 1 ? term("excerpt", false) : term("excerpt")} · ` : ""}${esc(n.def || "")}</small>` : ""; }
  if (STEPS[L.scene]?.id === "search") { const pg = pageOf(t.id); return pg ? `<b>${esc(pg.title || pg.url)}</b><small>${esc(pg.site || "")} · ${esc(pg.note || "")}</small>` : ""; }
  const v = M.videos.get(t.id); return v ? `<b>${esc(v.title || v.id)}</b><small>${esc(v.date || "")} · ${esc(v.state)}</small>` : "";
}
// show the target: a ring around it, its tooltip beside it, and what belongs with it brightened
function showTarget(t, p) {
  const tip = document.getElementById("ltip"), ring = document.getElementById("lhalo"), sv = document.getElementById("lsv");
  if (!tip || !ring) return;
  sv.classList.toggle("assist", !!t);
  document.querySelectorAll(".ldot.rel, .lnode.rel").forEach((x) => x.classList.remove("rel"));
  if (!t) { tip.hidden = true; ring.setAttribute("r", 0); L.target = null; return; }
  L.target = t;
  ring.setAttribute("cx", t.x); ring.setAttribute("cy", t.y); ring.setAttribute("r", t.rad + 4);
  if (t.kind === "node") { // its advice lights up
    const T = L.lastLayout; const under = new Set([t.id]); let grew = true;
    while (grew) { grew = false; for (const n of T.nodes) { const parent = L.lastModel.nodes.find((m) => m.id === n.id)?.parent; if (parent && under.has(parent) && !under.has(n.id)) { under.add(n.id); grew = true; } } }
    for (const [id, a] of L.lastModel.advice) if (a.code && under.has(a.code)) L.dots.get(id)?.classList.add("rel");
  }
  if (t.kind === "dot") { const a = L.lastModel.advice.get(t.id); if (a?.code) document.querySelector(`.lnode[data-n="${CSS.escape(a.code)}"]`)?.classList.add("rel"); }
  tip.innerHTML = tipFor(t); tip.hidden = !tip.innerHTML;
  const st = document.getElementById("lstage").getBoundingClientRect(), sx = p.r.left - st.left + t.x * p.k, sy = p.r.top - st.top + t.y * p.k;
  const w = 300, left = sx + 16 + w > st.width ? sx - 16 - w : sx + 16;
  tip.style.left = `${Math.max(4, left)}px`; tip.style.top = `${Math.max(4, sy - 12)}px`;
}

document.addEventListener("pointerdown", (e) => {
  if (S.route !== "live" || (e.pointerType === "mouse" && e.button !== 0)) return;
  const st = e.target.closest(".lstep");
  if (st) {
    if (hold) return cancelHold(); // a second finger or button abandons the hold
    const i = +st.dataset.step, state = stepState(i);
    hold = { el: st, i, state, x: e.clientX, y: e.clientY, fired: false, id: e.pointerId };
    if (state === "live" || st.classList.contains("can")) { st.classList.add("holding"); hold.t = setTimeout(() => { hold.fired = true; st.classList.remove("holding"); stepHold(st); }, HOLD_MS); }
    return;
  }
  const p = stagePoint(e);
  if (p) { press = { x: e.clientX, y: e.clientY, rot: L.rot, id: e.pointerId, turning: false, rotatable: document.getElementById("lsv")?.classList.contains("rot") }; }
});
document.addEventListener("pointermove", (e) => {
  if (S.route !== "live") return;
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10 && !hold.el.contains(document.elementFromPoint(e.clientX, e.clientY))) cancelHold(); // slid off
  if (press) {
    const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (!press.turning && moved > SLOP_PX && press.rotatable) { press.turning = true; L.dragging = true; document.getElementById("lsv").classList.add("turning"); showTarget(null); }
    if (press.turning) { L.rot = press.rot + (e.clientX - press.x) / 260; draw(); return; }
  }
  const p = stagePoint(e);
  const t = p ? nearest(p) : null;
  if (t?.id !== L.target?.id || t?.kind !== L.target?.kind) showTarget(t, p);
});
function endPress(e, cancelled) {
  if (hold && (!e || e.pointerId === hold.id)) {
    const h = hold; clearTimeout(h.t); h.el.classList.remove("holding"); hold = null;
    if (!cancelled && !h.fired && h.el.contains(document.elementFromPoint(e.clientX, e.clientY))) stepPress(h.el); // release on the step: a press
  }
  if (press) {
    const pr = press; press = null;
    if (pr.turning) { L.dragging = false; document.getElementById("lsv")?.classList.remove("turning"); return; }
    if (cancelled) return;
    const t = nearest(stagePoint(e)); // a click selects the assisted target
    if (e.target.closest?.("[data-crumb], [data-zoom], [data-zoomdot], [data-zoomvid], [data-zoompage], .lpagecard, [data-open], [data-more], [data-go], .lnew, #ldet")) return; // words handle their own clicks
    if (t?.kind === "dot") drill({ kind: "dot", id: t.id });
    else if (t?.kind === "node") drill({ kind: "tag", id: t.id });
    else if (t?.kind === "tile") drill({ kind: STEPS[L.scene]?.id === "search" ? "page" : "video", id: t.id });
    else if (e.target.closest?.(".lfilecard, .lfilelab")) location.hash = "#/outline";
  }
}
document.addEventListener("pointerup", (e) => S.route === "live" && endPress(e, false));
document.addEventListener("pointercancel", (e) => S.route === "live" && endPress(e, true));
addEventListener("blur", () => { cancelHold(); if (press?.turning) { L.dragging = false; document.getElementById("lsv")?.classList.remove("turning"); } press = null; });
document.addEventListener("contextmenu", (e) => { if (S.route === "live" && e.target.closest(".lstep")) e.preventDefault(); }); // a long touch on a step is a hold, not a menu
document.addEventListener("pointerleave", () => S.route === "live" && showTarget(null));
document.addEventListener("keydown", (e) => {
  if (S.route !== "live" || e.target.closest?.("input, textarea")) return;
  const st = e.target.closest?.(".lstep");
  if (st && e.key === "Enter") { e.preventDefault(); return e.shiftKey ? stepHold(st) : stepPress(st, true); }
  if (st && e.key === " " && stepState(+st.dataset.step) === "live") { e.preventDefault(); return liveAct("pause"); }
  if (document.getElementById("lsv")?.classList.contains("rot") && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !st) { e.preventDefault(); L.rot += e.key === "ArrowLeft" ? -0.15 : 0.15; draw(); }
  if (e.key === "Escape") { if (L.target) showTarget(null); else if (L.zoom.length) back(); }
  if (e.target.id === "ldet" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); cycleDetail(); }
  if (e.target.closest?.(".lfold") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); foldRail(); }
  const way = e.target.closest?.(".lov [data-go], .lov [data-zoomdot]"); if (way && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); way.click(); }
  if (e.key === "[" && !e.metaKey && !e.ctrlKey) { /* the app's [ folds the main sidebar; the rail keeps its own chevron */ }
});
function liveCreator() {
  const name = (S.file || "").replace(/\.(thematic|sift)\.jsonl$/, "");
  return typeof E !== "undefined" && E.creators?.includes(name) ? name : null;
}
function holdAct(i, state) {
  if (state === "live") return liveAct("stop");
  if (!(typeof E !== "undefined" && E.server)) return toast("Steps run from the local server: python3 thematic/server.py");
  const creator = liveCreator();
  if (!creator) return toast("This file was not made by the pipeline, so there is no step to run for it");
  L.follow = true;
  engStart({ pipeline: { step: STEPS[i].run, creator, redo: STEPS[i].run === "assign" } }); // how many at once is the method's choice
  toast(`Starting ${stepLabel(STEPS[i]).toLowerCase()}`);
}
function liveAct(what) {
  const job = liveJob();
  if (!job) return toast("This run was not started from this server, so it cannot be steered from here");
  if (what === "stop") { toast(!job.stops ? "Stopping: running tasks finish and the rest are skipped. Hold again to end it now." : "Ending it now"); return engAct(job.id, "stop"); }
  engAct(job.id, job.paused ? "resume" : "pause");
}
document.addEventListener("keydown", (e) => {
  if (e.target.id !== "lsay" || e.key !== "Enter") return;
  const text = e.target.value.trim(), job = liveJob();
  if (!text || !job) return;
  engAct(job.id, "message", { text }); e.target.value = ""; toast("Sent. The run records it within a second.");
});

/* ---------- focus: one task at a time, its picks shown one by one ----------
   The model answers a task whole. Its answer is then played back at a readable pace: in a transcript, each quote it
   picked lights up and a dot flies from it into the picture; in a batch, each piece of advice shows the tag it was
   given and flies onto that tag. Several answers waiting play faster. Nothing moves in the picture until its pick has
   been shown, so the panel and the picture always agree. */
function focusQueue() {
  if (!(L.live || L.replay) || !L.run) return;
  const done = [...L.tasks.values()].filter((t) => t.result && !L.queued.has(`${L.run.run || L.run.id}|${t.id}`)).sort((a, b) => a.resultAt - b.resultAt);
  for (const t of done) {
    L.queued.add(`${L.run.run || L.run.id}|${t.id}`);
    if (!["quotes", "placements"].includes(t.result.kind)) { L.dirty = true; continue; } // a tree or links appear at once
    L.fq.push(t);
    // away from the task's own scene, nothing waits for its playback: the picture is current wherever you look
    if (L.scene !== homeOf(t)) { (t.result.rows || []).forEach((r, i) => L.shown.add(t.result.kind === "quotes" ? `${t.id}#${i + 1}` : r.key)); L.dirty = true; }
  }
  // answers seen elsewhere need no playback; the rest play where they belong, in the order they came
  L.fq = L.fq.filter((t) => L.scene === homeOf(t) || !(t.result.rows || []).every((r, i) => L.shown.has(t.result.kind === "quotes" ? `${t.id}#${i + 1}` : r.key)));
  const k = L.fq.findIndex((t) => homeOf(t) === L.scene);
  if (!L.focus && k >= 0) { L.fq.unshift(...L.fq.splice(k, 1)); focusNext(); }
}
function focusNext() {
  const k = L.fq.findIndex((t) => homeOf(t) === L.scene), tk = k >= 0 ? L.fq.splice(k, 1)[0] : null; // only what belongs here plays here
  if (!tk) { L.focus = null; setTimeout(() => { if (!L.focus) { document.getElementById("lstage")?.classList.remove("focusing"); if (L.replay && !L.fq.length) { L.replay = null; L.dirty = true; } fitArt(); } }, 2200); return; }
  const kind = tk.result.kind, rows = tk.result.rows || [];
  L.focus = { tk, kind, rows, i: 0 };
  const el = document.getElementById("lfocus"), st = document.getElementById("lstage");
  if (!el) return;
  st.classList.add("focusing"); fitArt();
  const inp = tk.input || {};
  let body = "";
  if (kind === "quotes") {
    // the transcript with every pick marked but not yet shown
    const marks = new Map();
    rows.forEach((r, i) => { for (let n = r.from; n <= r.to; n++) (marks.get(n) || marks.set(n, []).get(n)).push(i); });
    const segHtml = (sg) => {
      let t = esc(sg.text);
      for (const i of marks.get(sg.n) || []) { const q = esc(rows[i].quote || ""), at = q ? t.toLowerCase().indexOf(q.toLowerCase().slice(0, 30)) : -1; if (at >= 0) t = `${t.slice(0, at)}<mark data-i="${i}">${t.slice(at, at + q.length)}</mark>${t.slice(at + q.length)}`; }
      return `<p data-n="${sg.n}"><span>${sg.n}</span>${t}</p>`;
    };
    body = `<div class="lbook"><div class="lpage"><i class="lscan"></i>${(inp.segments || []).map(segHtml).join("") || `<p>${esc(inp.caption || "")}</p>`}</div></div>`;
  } else if (kind === "placements") {
    const byKey = new Map(rows.map((r, i) => [r.key, i]));
    body = `<div class="lbook"><div class="lpage rows"><i class="lscan"></i>${(inp.rows || rows).map((r) => `<p data-i="${byKey.get(r.key) ?? -1}"><span class="adv">${esc(r.advice)}</span><em></em></p>`).join("")}</div></div>`;
  } else body = `<div class="lbook"><div class="lpage"><p class="muted">${fmtNum(rows.length)} ${kind === "nodes" ? "nodes" : "arrows"} returned.</p></div></div>`;
  const what = kind === "quotes" ? "Reading" : kind === "placements" ? "Placing" : "Answer";
  el.innerHTML = `<div class="lfh"><small>${what}${L.replay ? " · replay" : ""}</small><b title="${esc(tk.label)}">${esc(tk.label)}</b><small class="lfnote">The model answered whole; its picks are shown one by one.</small></div>${body}`;
  focusPick();
}
// the reader crawls the page line by line to the next pick, the words peel off the surface, lift, and fly
function focusPick() {
  const f = L.focus; if (!f) return;
  if (f.i >= f.rows.length) { setTimeout(focusNext, 900); return; }
  const r = f.rows[f.i], i = f.i, tk = f.tk, panel = document.getElementById("lfocus"), page = panel?.querySelector(".lpage");
  const quick = L.fq.length > 0 || f.rows.length > 20, perLine = quick ? 18 : 55, liftMs = quick ? 160 : 420, flyMs = quick ? 420 : 700;
  let target = null, key = null, label = "", text = "";
  if (f.kind === "quotes") { key = `${tk.id}#${i + 1}`; target = panel?.querySelector(`mark[data-i="${i}"]`); text = r.quote || r.advice; }
  else if (f.kind === "placements") { key = r.key; target = panel?.querySelector(`p[data-i="${i}"] .adv`); text = r.advice; label = r.tag_name || r.tag; }
  if (!target || !page) { if (key) { L.shown.add(key); draw(); } f.i++; return setTimeout(focusPick, 60); }
  // crawl: the reader passes over each line between where it is and the pick
  const lines = [...page.querySelectorAll("p")], to = lines.indexOf(target.closest("p")), fromLine = Math.max(0, Math.min(f.line ?? 0, to));
  const scan = page.querySelector(".lscan");
  let n = fromLine;
  const crawl = () => {
    const line = lines[n];
    if (line && scan) { scan.style.transform = `translateY(${line.offsetTop}px)`; scan.style.height = `${line.offsetHeight}px`; line.classList.add("read");
      page.scrollTo({ top: Math.max(0, line.offsetTop - page.clientHeight * 0.4), behavior: quick ? "auto" : "smooth" }); } // only the page scrolls, never the window
    if (n < to) { n++; return setTimeout(crawl, perLine); }
    f.line = to; peel();
  };
  // peel: a copy of the words lifts off the page, its shadow grows, then it flies to where it lands
  const peel = () => {
    target.classList.add("on"); if (f.kind === "quotes" && !r.quote_ok) target.classList.add("bad");
    if (f.kind === "placements") { const em = target.parentElement.querySelector("em"); if (em) em.textContent = `→ ${label}`; target.parentElement.classList.add("on"); }
    const st = document.getElementById("lstage"), s0 = st.getBoundingClientRect(), tr = target.getBoundingClientRect();
    const chip = document.createElement("div"); chip.className = "lpeel"; chip.textContent = text.length > 90 ? text.slice(0, 89) + "…" : text;
    chip.style.left = `${tr.left - s0.left}px`; chip.style.top = `${tr.top - s0.top}px`; chip.style.maxWidth = `${Math.max(120, tr.width)}px`;
    st.appendChild(chip);
    requestAnimationFrame(() => chip.classList.add("lifted"));
    setTimeout(() => {
      if (key) { L.shown.add(key); L.landed = { id: `x:${f.kind === "quotes" ? `${tk.input?.sources?.[0] || tk.id}#${i + 1}` : key}`, text, label, where: tk.label, at: Date.now(), step: stepOf(tk) }; draw(); }
      const dot = key && L.lastLayout?.dots.get(L.landed.id), art = document.getElementById("lart");
      if (!dot || !art) { chip.remove(); f.i++; return setTimeout(focusPick, 40); }
      const a = art.getBoundingClientRect(), kk = a.width / VW, x1 = a.left - s0.left + dot.x * kk, y1 = a.top - s0.top + dot.y * kk;
      chip.style.setProperty("--fx", `${x1 - (tr.left - s0.left)}px`); chip.style.setProperty("--fy", `${y1 - (tr.top - s0.top)}px`); chip.style.setProperty("--fc", dot.c);
      chip.style.transition = `transform ${flyMs}ms cubic-bezier(.5,0,.2,1), opacity ${flyMs}ms, box-shadow ${flyMs}ms`;
      chip.classList.add("flying");
      setTimeout(() => { chip.remove(); if (label) pop(label, x1, y1, dot.c); }, flyMs);
      f.i++; setTimeout(focusPick, quick ? 60 : 260);
    }, liftMs);
  };
  crawl();
}
// the tag that just received a piece of advice says so, briefly
function pop(text, x, y, c) {
  const st = document.getElementById("lstage"); if (!st) return;
  const p = document.createElement("div"); p.className = "lpop"; p.style.cssText = `left:${x}px;top:${y}px;--hue:${c}`; p.textContent = `+1 ${text.length > 32 ? text.slice(0, 31) + "…" : text}`;
  st.appendChild(p); setTimeout(() => p.remove(), 1400);
}
// replay the latest finished run of the scene's step from its log; no model is called
async function replayLatest() {
  const step = STEPS[L.scene]?.run, run = step && L.byStep[step];
  if (!run || L.live) return toast(L.live ? "A run is going; watch it live" : "No run of this step has been recorded yet");
  try {
    const t = await (await fetch(L.runsUrl + run.events, { cache: "no-store" })).text();
    L.replay = run; L.shown = new Set(); L.queued = new Set(); L.fq = []; L.focus = null; ingest(t); L.dirty = true; draw();
    toast(`Replaying ${run.step} from ${run.started.replace("T", " ").slice(0, 16)}`);
  } catch { toast("That run's log could not be read"); }
}

document.addEventListener("click", (e) => {
  if (S.route !== "live") return;
  const go = e.target.closest(".lnew, [data-go]"); if (go && go.closest("#live")) { liveGoTo(+go.dataset.go); L.follow = true; return; }
  if (e.target.closest("#ldet")) return cycleDetail();
  const cr = e.target.closest("[data-crumb]"); if (cr) return back(+cr.dataset.crumb);
  const zt = e.target.closest("[data-zoom]"); if (zt && zt.dataset.zoom) return drill({ kind: "tag", id: zt.dataset.zoom });
  const zd = e.target.closest("[data-zoomdot]"); if (zd) return drill({ kind: "dot", id: zd.dataset.zoomdot });
  const zv = e.target.closest("[data-zoomvid]"); if (zv) return drill({ kind: "video", id: zv.dataset.zoomvid });
  const zp = e.target.closest("[data-zoompage]"); if (zp) return drill({ kind: "page", id: zp.dataset.zoompage });
  const op = e.target.closest("[data-open]"); if (op) { // the outline, zoomed to its tag, with this excerpt open in place
    const id = op.dataset.open, code = (D.byExcerpt?.get(id) || [])[0]?.code;
    S.inl.add(id); S.sel = id; S.ofocus = code && D.codes.has(code) ? code : ""; location.hash = "#/outline"; return; }
  if (e.target.closest(".lfold")) return foldRail();
  const more = e.target.closest("[data-more]"); if (more) { L.expand[more.dataset.more] = !L.expand[more.dataset.more]; return draw(); }
  if (e.target.closest(".ltilecard.replay")) replayLatest();
});

// the study's method in words: one line per stage, saying what one call works on, what it sees and how many run at once
function methodHtml() {
  const m = D.project?.method; if (!m?.stages?.length) return "";
  const src = term("source", false), unit = { source: `one call per ${src}`, batch: "one call per batch", all: "one call over everything" };
  const what = { project: "the question", source: `the ${src} only`, excerpt: term("excerpt"), code: "the tree", assign: "placements", link: "links", note: "notes" };
  const rows = m.stages.map((st, i) => {
    const sees = (st.sees || []).map((k) => what[k] || k).join(", ");
    const when = st.with ? `as ${st.with} goes` : st.early ? `after ${st.early} ${term("source")}` : "";
    const on = workingSteps().has(DOES_STEP[st.does]) && L.run?.step === "run";
    return `<div class="${on ? "on" : ""}" title="${esc(`${st.id}: ${st.does}. ${unit[st.unit] || st.unit}; sees ${sees || "nothing listed"}; ${st.context === "shared" ? "calls share one conversation" : "every call starts fresh"}; at most ${st.parallel || 1} at once${when ? `; starts ${when}` : ""}.`)}"><i>${i + 1}</i><b>${esc(st.id)}</b><span>${esc(unit[st.unit] || st.unit || "")} · sees ${esc(sees || "nothing listed")}${(st.parallel || 1) > 1 ? ` · ${st.parallel} at once` : ""}${when ? ` · ${esc(when)}` : ""}</span></div>`;
  }).join("");
  return `<div class="ovh sm" title="${esc(m.about || "")}">How it is worked · ${esc(m.name || "the method")}</div><div class="ovmeth">${rows}</div>`;
}
/* ---------- the loop ---------- */
// in a method run, the page moves to each stage as it begins, unless the reader has scrolled away on their own
function followStage() {
  const a = L.live && L.activeStage; if (!a) return;
  const key = `${L.live.id}|${a.seq}`;
  if (L.followed === key) return;
  L.followed = key;
  const i = STEPS.findIndex((x) => x.run === DOES_STEP[a.does]);
  if (L.follow && i >= 0 && i !== L.scene) liveGoTo(i);
}
function liveTick() {
  if (S.route !== "live") return liveStop();
  if (L.fresh) { L.fresh = false; ingest(L.raw); L.dirty = true; }
  followStage();
  focusQueue();
  if (Date.now() - L.lastPoll > 2000) { L.lastPoll = Date.now(); livePoll(); }
  if (L.dirty && !L.dragging) { L.dirty = false; draw(); }
  else { drawCorner(); drawClock(); drawRail(); }
}
function liveStart() { L.dots = new Map(); L.dirty = true; livePoll(); clearInterval(L.timer); L.timer = setInterval(liveTick, 400); requestAnimationFrame(() => { L.scene = sceneFromScroll(); draw(); }); }
function liveStop() { clearInterval(L.timer); L.timer = null; L.es?.close(); L.es = null; L.esRun = null; }
function renderLive() { L.dirty = true; }
function liveGo(runId) { const r = L.runs.find((x) => x.id === runId); if (r) liveGoTo(STEPS.findIndex((s) => s.run === r.step)); }

/* ---------- History: what the running step is doing, above the file's own lines ----------
   The file gains lines when a step writes them; the step's log has its answers as soon as the model gives them. So
   while a step runs, History opens with its answers, newest first: each new code with the words it came from, each
   placement, each tag. Rows are kept in place as the log grows, so the list can be read and scrolled while it fills. */
function historyRows() {
  const rows = [], model = L.run?.model || L.live?.model || "";
  const when = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  for (const t of L.tasks.values()) {
    if (busy(t)) rows.push({ at: t.sent || t.start, k: `busy|${t.id}`, ty: "Reading", text: t.label, sub: t.sent && !t.answerAt ? `thinking ${fmtDur(Date.now() - t.sent)}` : "sending", busy: true });
    if (t.failedAt) rows.push({ at: t.failedAt, k: `fail|${t.id}`, ty: "Failed", text: t.label, sub: String(t.error || "").slice(0, 140) });
    const k = t.result?.kind;
    (t.result?.rows || []).forEach((r, i) => {
      const at = (t.resultAt || 0) + i / 1000;
      if (k === "quotes") rows.push({ at, k: `q|${t.id}|${i}`, ty: "Code", text: r.advice || "", quote: r.quote, sub: `${t.label}${r.quote_ok === false ? " · quote not found" : ""}`, kind: r.kind });
      else if (k === "placements") rows.push({ at, k: `p|${r.key}`, ty: "Placed", text: r.advice || r.key, to: r.tag_name || r.tag, sub: r.fit ? `${r.fit === "loose" ? "loose fit" : "fits well"}` : "" });
      else if (k === "nodes") rows.push({ at, k: `n|${r.id}`, ty: "Tag", text: r.name || r.id, sub: r.definition || "" });
      else if (k === "links") rows.push({ at, k: `l|${i}`, ty: "Link", text: `${r.from_name || r.from} ${r.rel || "→"} ${r.to_name || r.to}`, sub: r.why || "" });
    });
  }
  rows.sort((a, b) => (b.busy ? 1 : 0) - (a.busy ? 1 : 0) || b.at - a.at);
  return rows.map((r) => {
    const html = `<span class="muted">${esc(when(r.at))}</span><span class="ag">${esc(model)}</span><span class="ty">${esc(r.ty)}</span><span class="hs"><b>${esc(r.text)}</b>${r.to ? ` <span class="to">→ ${esc(r.to)}</span>` : ""}${r.quote ? `<q>${esc(r.quote)}</q>` : ""}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span>`;
    return { k: r.k, sig: html, html, cls: `hrow hlive ${r.busy ? "busy" : ""}` };
  });
}
function historyNowDraw() {
  const box = document.getElementById("histnow"); if (!box) return;
  const on = !!(L.live && L.run);
  box.hidden = !on; if (!on) return;
  const tasks = [...L.tasks.values()], done = tasks.filter((t) => t.doneAt).length, codes = tasks.reduce((n, t) => n + (t.result?.rows?.length || 0), 0);
  const head = `<i></i><b>Running now · ${esc(L.run.step)}</b><span>${esc(L.run.model || "")} · ${fmtNum(done)} of ${fmtNum(tasks.length)} tasks · ${fmtNum(codes)} answers · ${fmtDur(Date.now() - L.run.at)}</span><a href="#/live">Watch live</a>`;
  const h = box.querySelector(".hnh"); if (h.dataset.h !== head) { h.dataset.h = head; h.innerHTML = head; }
  keyedList(box.querySelector(".hnl"), historyRows(), 300);
}
function historyNowTick() {
  if (S.route !== "history") { clearInterval(L.htimer); L.htimer = null; return; }
  if (L.fresh) { L.fresh = false; ingest(L.raw); }
  if (Date.now() - L.lastPoll > 2000) { L.lastPoll = Date.now(); livePoll().then(historyNowDraw); }
  historyNowDraw();
}
function historyNowStart() { if (!L.htimer) L.htimer = setInterval(historyNowTick, 1000); L.lastPoll = 0; historyNowTick(); }
