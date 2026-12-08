// Thematic viewer: reads a .thematic.jsonl file, folds it (later lines merge into earlier ones), and offers views.
// Every edit appends a line stamped with who made it and when; nothing earlier is ever changed.
"use strict";

const STORE = "thematic";
const store = {
  get(k, d) { try { return localStorage.getItem(`${STORE}.${k}`) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`${STORE}.${k}`, v); } catch {} },
};
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (n) => { const i = ICONS[n]; return i ? `<svg viewBox="${i[0]}" aria-hidden="true"><path d="${i[1]}"/></svg>` : ""; };
const HIDDEN = new Set(["retired", "rejected"]);
// themes.json, put here by build.py: the themes, their palettes and the fonts each one needs
const THEME_SET = /*THEMES_JSON*/;
const THEMES = THEME_SET.themes;
const themeOf = (id) => THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === THEME_SET.default);
const paletteOf = (id) => { const v = store.get(`palette.${id}`, ""); return (themeOf(id).palettes || []).some(([p]) => p === v) ? v : ""; };
const loadFont = (key, q) => {
  if (!q || document.getElementById(`font-${key}`)) return;
  const l = document.createElement("link"); l.id = `font-${key}`; l.rel = "stylesheet"; l.href = `https://fonts.googleapis.com/css2?${q}&display=swap`; document.head.append(l);
};
// a theme sets data-theme (and data-palette) on <html>, loads its fonts, and says whether the page is dark
function applyTheme(id) {
  const t = themeOf(id), p = paletteOf(t.id), root = document.documentElement, key = `${t.id}:${p}`;
  root.dataset.theme = t.id;
  if (p) root.dataset.palette = p; else delete root.dataset.palette;
  loadFont(t.id, t.fonts);
  root.classList.toggle("dark", THEME_SET.flipsDark.includes(key) || (t.mode === "dark" && !THEME_SET.flipsLight.includes(key)));
}
applyTheme(document.documentElement.dataset.theme);
// scroll bars appear only while their box scrolls (see style.css): mark the box, and unmark it once scrolling stops
addEventListener("scroll", (e) => {
  const el = e.target === document ? document.documentElement : e.target;
  if (!el?.classList) return;
  el.classList.add("is-scrolling"); clearTimeout(el._scrollT); el._scrollT = setTimeout(() => el.classList.remove("is-scrolling"), 900);
  if (el.classList.contains("fade-y")) fadeEdges(el);
}, { capture: true, passive: true });
// a .fade-y box fades at the top once scrolled and at the bottom while there is more below (see style.css)
function fadeEdges(el) {
  el.classList.toggle("scrolled", el.scrollTop > 2);
  el.classList.toggle("at-end", el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
}
const fadeAll = (root = document) => root.querySelectorAll(".fade-y").forEach(fadeEdges);
const NAV = [
  { route: "new", label: "New", icon: "plus" }, { route: "tree", label: "Tree", icon: "sitemap" }, { route: "live", label: "Live", icon: "tower-broadcast" },
  { route: "outline", label: "Outline", icon: "list" }, { route: "flow", label: "Flow", icon: "diagram-project" },
  { route: "sources", label: "Sources", icon: "file-lines" }, { route: "history", label: "History", icon: "clock-rotate-left" },
];

function nowISO() {
  const d = new Date(), o = -d.getTimezoneOffset(), p = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o >= 0 ? "+" : "-"}${p(o / 60)}:${p(o % 60)}`;
}
const shortTime = (at) => (at || "").replace("T", " ").slice(0, 16);
const rid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/* ---------- state ---------- */
const S = {
  lines: [], saved: 0, file: null, handle: null, loading: false,
  rec: new Map(), hist: new Map(),
  sel: null, inl: new Set(), flowPick: null, open: new Set(JSON.parse(store.get("open", "[]"))), q: "",
  route: "tree", quotes: store.get("quotes", "1") === "1", flowDepth: null, flowMode: "links", flowLabels: false, flowLayout: store.get("flowLayout", "lanes"),
  srcPage: 30, histPage: 200, histAgent: null,
  filters: {}, showFilters: store.get("filters", "0") === "1",
  ofocus: "", oopen: new Set(JSON.parse(store.get("oopen", "null") || "null") || []), oopenSeeded: store.get("oopen", null) != null, omore: new Set(), oprint: false,
};
const D = {}; // derived indices, rebuilt after every change

/* SHA-256 (synchronous, so every line's rev is known at once). A line's rev = first 12 hex of SHA-256 of the line as stored. */
const SHA_K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
function sha256hex(str) {
  const msg = new TextEncoder().encode(str), len = msg.length, nb = ((len + 9 + 63) >> 6) << 6, buf = new Uint8Array(nb);
  buf.set(msg); buf[len] = 0x80; const dv = new DataView(buf.buffer); dv.setUint32(nb - 4, len * 8); dv.setUint32(nb - 8, Math.floor(len / 0x20000000));
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), W = new Uint32Array(64);
  const ror = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < nb; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = W[i - 15], b = W[i - 2]; W[i] = (W[i - 16] + (ror(a, 7) ^ ror(a, 18) ^ (a >>> 3)) + W[i - 7] + (ror(b, 17) ^ ror(b, 19) ^ (b >>> 10))) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + W[i]) >>> 0, t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}
const revOf = (raw) => sha256hex(raw).slice(0, 12);

function parse(text) {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const s = line.trim();
    if (!s || s.startsWith("//")) return;
    try { out.push({ n: i + 1, r: JSON.parse(s), raw: s, rev: revOf(s) }); } catch { out.push({ n: i + 1, r: null, bad: s.slice(0, 80) }); }
  });
  return out;
}

const META = new Set(["type", "id", "by", "at", "inputs", "why", "base", "resolves"]);
function fold() {
  S.rec = new Map(); S.hist = new Map(); S.revIdx = new Map();
  S.lines.forEach((ln, i) => {
    const r = ln.r; if (!r || !r.id || S.revIdx.has(ln.rev)) return; // duplicates from a merge are skipped
    S.revIdx.set(ln.rev, i);
    if (!S.hist.has(r.id)) S.hist.set(r.id, []);
    S.hist.get(r.id).push(i);
    const cur = S.rec.get(r.id);
    if (!cur) { const c = {}; for (const [k, v] of Object.entries(r)) if (v !== null) c[k] = v; S.rec.set(r.id, c); }
    else for (const [k, v] of Object.entries(r)) { if (v === null) delete cur[k]; else cur[k] = v; }
  });
  S.conflicts = findConflicts();
  derive();
}
function findConflicts() { // same base, same field, different values; closed by a later line listing both revs in resolves
  const out = [];
  for (const [id, idxs] of S.hist) {
    const groups = new Map(), resolved = [];
    for (const i of idxs) { const r = S.lines[i].r; if (r.base) { if (!groups.has(r.base)) groups.set(r.base, []); groups.get(r.base).push(i); } if (r.resolves) resolved.push(new Set(r.resolves)); }
    for (const g of groups.values()) for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) {
      const A = S.lines[g[x]], B = S.lines[g[y]];
      const fields = Object.keys(A.r).filter((k) => !META.has(k) && k in B.r && JSON.stringify(A.r[k]) !== JSON.stringify(B.r[k]));
      if (fields.length) out.push({ id, fields, a: g[x], b: g[y], open: !resolved.some((s) => s.has(A.rev) && s.has(B.rev)) });
    }
  }
  return out;
}

const liveOf = (t) => [...S.rec.values()].filter((r) => r.type === t && !HIDDEN.has(r.status));

function derive() {
  D.project = liveOf("project")[0] || { name: "Untitled" };
  D.agents = new Map(liveOf("agent").map((a) => [a.id, a]));
  D.codes = new Map(liveOf("code").map((c) => [c.id, c]));
  D.allExcerpts = new Map(liveOf("excerpt").map((x) => [x.id, x]));
  D.sources = new Map(liveOf("source").map((s) => [s.id, s]));
  D.params = paramsOf();
  const act = activeFilters();
  D.filtered = act.length > 0;
  D.excerpts = D.filtered ? new Map([...D.allExcerpts].filter(([, x]) => passAll(x, act))) : D.allExcerpts;
  D.srcOk = D.filtered ? sourcesPassing(act) : null;
  D.links = liveOf("link"); D.notes = liveOf("note");
  // the report: blocks under their parents, in order (spec: report)
  D.report = liveOf("report"); D.rkids = new Map();
  for (const b of D.report) { const k = b.parent || null; if (!D.rkids.has(k)) D.rkids.set(k, []); D.rkids.get(k).push(b); }
  for (const v of D.rkids.values()) v.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9));
  D.children = new Map();
  for (const c of D.codes.values()) {
    const p = D.codes.has(c.parent) ? c.parent : null;
    if (!D.children.has(p)) D.children.set(p, []);
    D.children.get(p).push(c);
  }
  for (const v of D.children.values()) v.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || String(a.label).localeCompare(b.label));
  D.roots = D.children.get(null) || [];
  D.byCode = new Map(); D.byExcerpt = new Map();
  for (const a of liveOf("assign")) {
    if (!D.allExcerpts.has(a.excerpt) || !D.codes.has(a.code)) continue;
    if (D.excerpts.has(a.excerpt)) { if (!D.byCode.has(a.code)) D.byCode.set(a.code, []); D.byCode.get(a.code).push(a); }
    if (!D.byExcerpt.has(a.excerpt)) D.byExcerpt.set(a.excerpt, []);
    D.byExcerpt.get(a.excerpt).push(a);
  }
  const primaryOnly = (D.project.counting || "primary") === "primary";
  D.count = new Map(); D.maxDepth = 0;
  D.depth = new Map(); D.hue = new Map();
  const walk = (c, d, hue) => {
    D.depth.set(c.id, d); D.hue.set(c.id, hue); D.maxDepth = Math.max(D.maxDepth, d);
    const set = new Set((D.byCode.get(c.id) || []).filter((a) => a.primary !== false || !primaryOnly).map((a) => a.excerpt));
    for (const k of D.children.get(c.id) || []) for (const x of walk(k, d + 1, hue)) set.add(x);
    D.count.set(c.id, { n: set.size, s: new Set([...set].map((x) => D.excerpts.get(x).source)).size, set });
    return set;
  };
  D.roots.forEach((r, i) => walk(r, 0, `var(--h${(i % 8) + 1})`));
  D.total = Math.max(1, ...D.roots.map((r) => D.count.get(r.id).n));
  D.levels = D.project.levels || [];
}

const me = () => `human:${(store.get("name", "me") || "me").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "me"}`;
const latestRev = (id) => { const h = S.hist.get(id); return h?.length ? S.lines[h[h.length - 1]].rev : null; };
function pushLine(r) { const raw = JSON.stringify(r); S.lines.push({ r, raw, rev: revOf(raw) }); }
function append(rec, { quiet = false } = {}) {
  const by = me();
  if (!S.rec.has(by)) pushLine({ type: "agent", id: by, kind: "human", name: store.get("name", "me"), by, at: nowISO() });
  const base = S.rec.has(rec.id) && rec.base === undefined ? latestRev(rec.id) : rec.base; // every update says which version it edited
  pushLine({ ...rec, ...(base ? { base } : {}), by, at: nowISO() });
  fold();
  if (!quiet) render();
}
function resolveConflict(c, keep) { // keep: "a" or "b"; writes the kept values for the contested fields and closes the conflict
  const A = S.lines[c.a], B = S.lines[c.b], K = keep === "a" ? A : B;
  const fields = Object.fromEntries(c.fields.map((f) => [f, K.r[f]]));
  append({ type: S.rec.get(c.id).type, id: c.id, ...fields, resolves: [A.rev, B.rev], why: `Kept ${D.agents.get(K.r.by)?.name || K.r.by}'s ${c.fields.join(", ")}` });
  toast("Conflict resolved");
}
function undo() {
  if (S.lines.length <= S.saved) return;
  const last = S.lines.pop();
  if (S.lines.length > S.saved && S.lines[S.lines.length - 1].r?.type === "agent" && S.lines[S.lines.length - 1].r.id === me() && !S.lines.slice(S.saved, -1).some((l) => l.r?.by === me() && l.r.type !== "agent")) S.lines.pop();
  fold(); toast(`Undid ${last.r.type} change`); render();
}

/* ---------- loading and saving ---------- */
function load(text, name, handle = null, base = null) {
  const parsed = parse(text);
  const records = parsed.filter(({ r }) => r && typeof r.id === "string" && typeof r.type === "string");
  if (!records.some(({ r }) => r.type === "project" && r.id === "project")) throw new Error(`${name} has no Thematic project record.`);
  S.text = text.endsWith("\n") || !text ? text : text + "\n"; S.base = base;
  S.lines = records; S.file = name; S.handle = handle; S.loading = false;
  const bad = parsed.length - records.length;
  S.saved = S.lines.length;
  fold();
  if (!D.roots.some((r) => S.open.has(r.id))) D.roots.forEach((r) => S.open.add(r.id));
  if (!S.oopenSeeded) { D.roots.forEach((r) => S.oopen.add(r.id)); S.oopenSeeded = true; }
  S.sel = null;
  if (bad) toast(`${bad} line${bad > 1 ? "s" : ""} could not be read and were skipped`);
  if (!location.hash || location.hash === "#/") location.hash = "#/tree"; else render();
}
/* a zip, read in the browser: the central directory lists the entries; stored ones are read as they are and deflated
   ones through the browser's own DecompressionStream. Nothing leaves this computer. */
async function readZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer), td = new TextDecoder();
  let e = buf.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(`${file.name} is not a zip file`);
  const entries = []; let p = dv.getUint32(e + 16, true);
  for (let i = 0, n = dv.getUint16(e + 10, true); i < n && dv.getUint32(p, true) === 0x02014b50; i++) {
    const nlen = dv.getUint16(p + 28, true);
    entries.push({ name: td.decode(buf.subarray(p + 46, p + 46 + nlen)), method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
    p += 46 + nlen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  const read = async (en) => {
    const start = en.off + 30 + dv.getUint16(en.off + 26, true) + dv.getUint16(en.off + 28, true), data = buf.subarray(start, start + en.size);
    if (en.method === 0) return td.decode(data);
    if (en.method === 8) return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    throw new Error(`${en.name} uses a kind of compression this page cannot read`);
  };
  return { entries, read };
}
// a chosen or dropped file: a Thematic file opens as it is; a zip opens the Thematic file inside it
const isStudyFile = (name) => /\.(jsonl|thematic|sift|zip)$/i.test(name);
async function openAny(f, handle = null) {
  if (!isStudyFile(f.name)) throw new Error(`${f.name} is not a Thematic file. Open a .thematic.jsonl file or a ZIP that contains one.`);
  if (/\.zip$/i.test(f.name)) {
    const z = await readZip(f);
    const en = z.entries.filter((x) => !/(^|\/)(__MACOSX|\._)/.test(x.name)).find((x) => /\.(thematic|sift)\.jsonl$/i.test(x.name));
    if (!en) throw new Error(`${f.name} holds no .thematic.jsonl. A package of sources becomes a study with thematic/importer.py first.`);
    return load(await z.read(en), en.name.split("/").pop());
  }
  return load(await f.text(), f.name, handle);
}
async function openFile() {
  if (window.showOpenFilePicker) {
    try {
      const [h] = await showOpenFilePicker({ types: [{ description: "Thematic files", accept: { "application/x-ndjson": [".jsonl", ".thematic", ".sift"], "application/zip": [".zip"] } }] });
      const f = await h.getFile(); return openAny(f, h).catch((er) => toast(er.message));
    } catch (e) { if (e.name === "AbortError") return; }
  }
  $("#filein").click();
}
async function save() {
  // Never rewrite lines: the file as loaded, byte for byte, then this session's new lines.
  const mine = S.lines.slice(S.saved);
  let text = S.text + mine.map((l) => l.raw + "\n").join("");
  try {
    if (S.handle?.createWritable) {
      // Re-read first: if someone else appended since we loaded, keep their lines and add ours after them.
      const now = await (await S.handle.getFile()).text(), cur = now.endsWith("\n") || !now ? now : now + "\n";
      let theirs = 0;
      if (cur !== S.text) {
        const have = new Set(parse(cur).map((l) => l.rev));
        theirs = parse(cur).length - S.saved;
        text = cur + mine.filter((l) => !have.has(l.rev)).map((l) => l.raw + "\n").join("");
      }
      const w = await S.handle.createWritable(); await w.write(text); await w.close();
      const sel = S.sel; load(text, S.file, S.handle, S.base); S.sel = sel;
      const open = S.conflicts.filter((c) => c.open).length;
      toast(theirs > 0 ? `Saved, and merged ${theirs} new line${theirs > 1 ? "s" : ""} from others${open ? `: ${open} conflict${open > 1 ? "s" : ""} to resolve` : ""}` : `Saved ${S.file}`); render(); return;
    }
  } catch (e) { /* fall back to a download */ }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/x-ndjson" }));
  a.download = S.file || "analysis.thematic.jsonl"; a.click(); URL.revokeObjectURL(a.href);
  S.text = text; S.saved = S.lines.length; toast("Downloaded the updated file"); render();
}
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }

/* ---------- edits ---------- */
const isBelow = (id, anc) => { for (let c = D.codes.get(id); c; c = D.codes.get(c.parent)) if (c.parent === anc) return true; return false; };
function moveCode(id, target, zone) {
  if (id === target || isBelow(target, id)) return toast("A tag cannot move inside itself");
  const node = D.codes.get(id), tgt = D.codes.get(target);
  let parent, order;
  if (zone === "in") {
    parent = target; const kids = (D.children.get(target) || []).filter((c) => c.id !== id);
    order = kids.length ? (kids[kids.length - 1].order ?? kids.length) + 1 : 1;
    S.open.add(target);
  } else {
    parent = D.codes.has(tgt.parent) ? tgt.parent : null;
    const sib = (D.children.get(parent) || []).filter((c) => c.id !== id);
    const i = sib.findIndex((c) => c.id === target), o = (c, j) => c?.order ?? j + 1;
    const t = o(tgt, i);
    if (zone === "before") { const prev = sib[i - 1]; order = prev ? (o(prev, i - 1) + t) / 2 : t - 1; }
    else { const next = sib[i + 1]; order = next ? (t + o(next, i + 1)) / 2 : t + 1; }
  }
  const where = zone === "in" ? `into ${tgt.label}` : `${zone} ${tgt.label}`;
  append({ type: "code", id, parent, order, why: `Moved ${where}` });
  S.sel = id; toast(`Moved ${node.label} ${where}`);
}
function mergeCode(id, target) {
  if (id === target || isBelow(target, id)) return toast("Cannot merge a tag into itself");
  const src = D.codes.get(id), tgt = D.codes.get(target);
  for (const k of D.children.get(id) || []) append({ type: "code", id: k.id, parent: target, why: `Parent merged into ${tgt.label}` }, { quiet: true });
  for (const a of D.byCode.get(id) || []) {
    append({ type: "assign", id: a.id, status: "retired", why: `Tag merged into ${tgt.label}` }, { quiet: true });
    append({ type: "assign", id: rid("a:"), excerpt: a.excerpt, code: target, primary: a.primary !== false, inputs: [a.excerpt, target, a.id], why: `Moved from ${src.label} by merge` }, { quiet: true });
  }
  append({ type: "code", id, status: "retired", why: `Merged into ${tgt.label}` });
  S.sel = target; toast(`Merged ${src.label} into ${tgt.label}`);
}
function retireCode(id) {
  const c = D.codes.get(id);
  if (D.codes.has(c.parent)) return mergeCode(id, c.parent);
  if ((D.children.get(id) || []).length || (D.byCode.get(id) || []).length) return toast("Move or merge its contents first: a top-level tag with contents cannot be removed");
  append({ type: "code", id, status: "retired", why: "Removed in viewer" }); S.sel = null;
}
/* ---------- making something new: one question at a time, full screen ----------
   Anything new (a tag, a saved view) is asked for step by step on a quiet full screen with one field in the middle,
   like a phone's first-run screens, instead of a form with everything at once. Enter goes on, Shift+Enter makes a new
   line in a longer answer, the arrow at the top left goes back, Escape leaves without writing anything. Nothing is
   written until the last step. */
function ask({ title, steps, done, opener }) {
  const answers = Object.fromEntries(steps.map((st) => [st.key, st.value ?? ""]));
  let i = 0, dir = 1, hi = 0;
  const box = document.createElement("div");
  box.className = "wiz"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", title);
  document.body.appendChild(box); document.body.classList.add("wizzing");
  const close = () => { box.remove(); document.body.classList.remove("wizzing"); opener?.focus?.(); };
  const optsFor = (st) => { // with nothing typed, the current choice comes first so it is always in view
    const f = String(answers[`${st.key}__q`] || "").toLowerCase(), cur = String(answers[st.key] ?? "");
    let list = st.options.filter((o) => !f || o.label.toLowerCase().includes(f) || (o.sub || "").toLowerCase().includes(f));
    if (!f && cur) { const c = list.find((o) => String(o.value) === cur); if (c) list = [c, ...list.filter((o) => o !== c)]; }
    return list.slice(0, 60);
  };
  const draw = () => {
    const st = steps[i], last = i === steps.length - 1;
    let field;
    if (st.kind === "pick") {
      const opts = optsFor(st); hi = Math.max(0, Math.min(hi, opts.length - 1));
      field = `<input class="wizin sm" id="wizq" placeholder="Type to find" value="${esc(answers[`${st.key}__q`] || "")}" aria-label="Find" autocomplete="off">
        <div class="wizopts" role="listbox" aria-label="${esc(st.q)}">${opts.map((o, k) => `<div role="option" class="${k === hi ? "hi" : ""} ${String(o.value) === String(answers[st.key]) ? "on" : ""}" data-wopt="${esc(o.value)}" aria-selected="${String(o.value) === String(answers[st.key])}"><b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</div>`).join("") || `<p class="muted">Nothing matches.</p>`}</div>`;
    } else if (st.kind === "long") field = `<textarea class="wizin" id="wizf" rows="3" placeholder="${esc(st.placeholder || "")}" aria-label="${esc(st.q)}">${esc(answers[st.key])}</textarea>`;
    else field = `<input class="wizin" id="wizf" value="${esc(answers[st.key])}" placeholder="${esc(st.placeholder || "")}" aria-label="${esc(st.q)}" autocomplete="off">`;
    box.innerHTML = `<div class="wiztop">${i ? `<button class="icob" data-wback title="Back" aria-label="Back">${icon("chevron-left")}</button>` : "<span></span>"}
        <div class="wizdots" aria-label="Step ${i + 1} of ${steps.length}">${steps.map((_, k) => `<i class="${k < i ? "done" : k === i ? "on" : ""}"></i>`).join("")}</div>
        <button class="icob" data-wclose title="Leave without adding (Escape)" aria-label="Close">${icon("xmark")}</button></div>
      <div class="wizstep ${dir > 0 ? "fwd" : "bwd"}"><small class="wizk">${esc(title)}</small><h2 id="wizh">${esc(st.q)}</h2>${st.hint ? `<p class="wizhint">${esc(st.hint)}</p>` : ""}
        ${field}<p class="wizerr" id="wizerr" aria-live="polite"></p>
        <div class="wizgo"><button class="btn primary" data-wnext>${icon(last ? "check" : "arrow-right")}<span class="t">${esc(last ? st.finish || "Add" : "Next")}</span></button><span class="muted">${st.kind === "long" ? "Enter to go on · Shift+Enter for a new line" : st.kind === "pick" ? "↑ ↓ to choose · Enter" : "or press Enter"}${st.optional ? " · you can leave this empty" : ""}</span></div></div>`;
    (box.querySelector("#wizf") || box.querySelector("#wizq"))?.focus();
    const f = box.querySelector("#wizf"); if (f && f.setSelectionRange) { const n = f.value.length; f.setSelectionRange(n, n); }
  };
  const next = () => {
    const st = steps[i];
    if (st.kind !== "pick") answers[st.key] = box.querySelector("#wizf").value.trim();
    else { const opts = optsFor(st); if (opts[hi]) answers[st.key] = opts[hi].value; }
    const bad = st.required && !String(answers[st.key] ?? "").trim() ? st.required : st.check?.(answers[st.key], answers);
    if (bad) { const e = box.querySelector("#wizerr"); e.textContent = bad; box.querySelector(".wizin")?.classList.remove("shake"); void box.offsetWidth; box.querySelector(".wizin")?.classList.add("shake"); return; }
    if (i === steps.length - 1) { close(); return done(answers); }
    i++; dir = 1; pickStart(); draw();
  };
  // a list starts on what is already chosen, so Enter keeps it
  const pickStart = () => { const st = steps[i]; if (st.kind === "pick") hi = Math.max(0, optsFor(st).findIndex((o) => String(o.value) === String(answers[st.key]))); };
  const back = () => { if (!i) return; const st = steps[i]; if (st.kind !== "pick") answers[st.key] = box.querySelector("#wizf").value; i--; dir = -1; pickStart(); draw(); };
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-wclose]")) return close();
    if (e.target.closest("[data-wback]")) return back();
    if (e.target.closest("[data-wnext]")) return next();
    const o = e.target.closest("[data-wopt]"); if (o) { const opts = optsFor(steps[i]); hi = opts.findIndex((x) => String(x.value) === o.dataset.wopt); return next(); }
  });
  box.addEventListener("input", (e) => { if (e.target.id === "wizq") { answers[`${steps[i].key}__q`] = e.target.value; hi = 0; const pos = e.target.selectionStart; draw(); const q = box.querySelector("#wizq"); q.setSelectionRange(pos, pos); } else box.querySelector("#wizerr").textContent = ""; });
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); return close(); }
    if (e.key === "Enter" && !(e.shiftKey && steps[i].kind === "long")) { e.preventDefault(); return next(); }
    if (steps[i].kind === "pick" && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); hi += e.key === "ArrowDown" ? 1 : -1; const q = box.querySelector("#wizq")?.value; draw(); box.querySelector(".wizopts .hi")?.scrollIntoView({ block: "nearest" }); return; }
    if (e.key === "Tab") { const f = [...box.querySelectorAll("button, input, textarea, [data-wopt]")]; if (f.length) { const k = f.indexOf(document.activeElement); if (e.shiftKey && k <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && k === f.length - 1) { e.preventDefault(); f[0].focus(); } } } // focus stays in the dialog
  });
  pickStart(); draw();
}
// a new tag: its name, then what belongs in it, then where it goes; it opens once it is made
function addChild(parent, opener) {
  const name = (c) => pathOf(c.id).map((p) => p.label).join(" › ");
  ask({
    title: "New tag", opener,
    steps: [
      { key: "label", q: "What is the new tag called?", hint: "A short name for one idea, in the study's own words.", placeholder: "For example: Callbacks", required: "A tag needs a name.",
        check: (v, a) => [...D.codes.values()].some((c) => c.label.trim().toLowerCase() === v.trim().toLowerCase() && (c.parent || null) === (a.parent || null)) ? "There is already a tag with this name in that place." : "" },
      { key: "def", q: "What belongs here?", hint: "One sentence, as a rule someone else could apply. It can be written later.", kind: "long", optional: true, placeholder: "Advice that…" },
      { key: "parent", q: "Where does it go?", hint: "Inside another tag, or at the top of the tree.", kind: "pick", value: parent || "", finish: "Add the tag",
        options: [{ value: "", label: "At the top", sub: "A new branch of its own" }, ...[...D.codes.values()].sort((a, b) => name(a).localeCompare(name(b))).map((c) => ({ value: c.id, label: c.label, sub: name(c) }))] },
    ],
    done: (a) => {
      const p = a.parent || null, kids = D.children.get(p) || [], id = rid("c:");
      append({ type: "code", id, label: a.label, parent: p, order: kids.length ? (kids[kids.length - 1].order ?? kids.length) + 1 : 1, def: a.def || "", why: "Added in viewer" });
      if (p) S.open.add(p);
      toast(`Added “${a.label}”`); goFocus(id);
    },
  });
}
function reassign(xid, code) {
  const prim = (D.byExcerpt.get(xid) || []).filter((a) => a.primary !== false);
  if (prim.some((a) => a.code === code)) return;
  for (const a of prim) append({ type: "assign", id: a.id, status: "retired", why: `Moved to ${D.codes.get(code).label}` }, { quiet: true });
  append({ type: "assign", id: rid("a:"), excerpt: xid, code, primary: true, inputs: [xid, code], why: "Placed by drag in viewer" });
  toast(`Placed on ${D.codes.get(code).label}`);
}
function startRename(id) {
  const row = S.tfocus === id ? document.querySelector(".ttitle") : document.querySelector(`.trow[data-id="${CSS.escape(id)}"] .tl`);
  if (!row) return;
  const c = D.codes.get(id), inp = document.createElement("input");
  inp.value = c.label || ""; row.replaceChildren(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== c.label) append({ type: "code", id, label: v, why: "Renamed in viewer" }); else render();
  };
  inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
  inp.addEventListener("blur", () => finish(true));
}

/* ---------- shared bits ---------- */
const pathOf = (id) => { const p = []; for (let c = D.codes.get(id); c; c = D.codes.get(c.parent)) p.unshift(c); return p; };
const levelName = (id) => { const k = D.levels[D.depth.get(id)] || D.codes.get(id)?.kind || "Code"; return k[0].toUpperCase() + k.slice(1); };
const hl = (s) => { const t = esc(s); if (!S.q) return t; const q = S.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return t.replace(new RegExp(q, "ig"), (m) => `<mark>${m}</mark>`); };
const matches = (...xs) => !S.q || xs.some((x) => String(x || "").toLowerCase().includes(S.q.toLowerCase()));
/* ---------- plain words ----------
   The file's own names (def, assign, nominal, sha256) stay in the file. On screen each gets a plain word, and anything
   abstract explains itself when pointed at. */
const FIELD_WORDS = { label: "name", def: "definition", parent: "place in the tree", order: "position", kind: "type", status: "status", code: "tag", excerpt: "excerpt",
  say: "summary", quote: "quote", check: "quote check", fit: "fit", primary: "main tag", attrs: "variables", source: "source", text: "text", file: "file", read: "read",
  title: "title", date: "date", url: "link", from: "from", to: "to", rel: "relation", why: "reason", note: "note", on: "about", levels: "level names", terms: "words", layout: "arrangement", filter: "filters" };
const fieldWords = (keys) => keys.map((k) => FIELD_WORDS[k] || k.replace(/_/g, " ")).join(", ");
const TYPE_WORDS = { assign: "placed", code: "tag", excerpt: "excerpt", source: "source", link: "link", note: "note", param: "variable", view: "view", agent: "who", project: "study" };
const TYPE_ABOUT = { assign: "An excerpt placed on a tag", code: "A tag in the tree, or a change to one", excerpt: "A piece of evidence taken from a source", source: "A case that was read, such as a video or an interview",
  link: "A relation drawn between two tags", note: "A memo about something", param: "A variable: something measured or counted", view: "A saved way of looking, such as filters or an arrangement", agent: "Someone or something that writes lines: a person, a model or a tool", project: "The study's name and question" };
// what a kind of variable is, in a word, and what that means, for pointing at
const KIND_WORDS = { binary: ["yes or no", "One of two values"], nominal: ["categories", "Names with no order between them"], multi: ["several labels", "Each record can have more than one value"],
  ordinal: ["ordered levels", "Levels in an order, like disagree to agree, without equal steps between them"], rank: ["rank", "A position in a list, 1 being first"],
  count: ["count", "A whole number of things, from zero up"], ratio: ["number", "A number with a true zero, so twice as much means something"], interval: ["number", "A number where differences matter but zero is arbitrary"],
  proportion: ["share", "A part of a whole, between 0 and 100%"], duration: ["duration", "A length of time"], date: ["date", "A day"], datetime: ["date and time", "A moment in time"], text: ["text", "Free text, only searchable"] };
const kindWord = (k) => (KIND_WORDS[k] || [k])[0];
const kindAbout = (k) => `${(KIND_WORDS[k] || [k, ""])[1]}. In the file this kind is called "${k}".`;
// what an agent did, in a sentence: its own "about" when the file gives one, otherwise worked out from what it is
function agentAbout(a) {
  if (!a) return "";
  if (a.about) return a.about;
  if (a.kind === "human") return `${a.name || "A person"}: a person who made or changed these lines by hand.`;
  if (a.kind === "model") return `${a.name || "A step"}: a language model${a.model ? ` (${a.model}${a.effort ? `, ${a.effort} effort` : ""})` : ""}${a.prompt?.path ? `, given the instructions in ${a.prompt.path}` : ""}. It wrote these lines; a person can review or change them.`;
  return `${a.name || "A tool"}: a program${a.tool ? ` (${a.tool})` : ""} that wrote these lines without judgement of its own.`;
}

function agentLabel(id, short = false) {
  const a = D.agents.get(id) || S.rec.get(id);
  if (!a) return esc(id);
  const ic = a.kind === "human" ? "user" : a.kind === "model" ? "robot" : "wrench";
  const extra = a.model ? ` · ${a.model}${a.effort ? " " + a.effort : ""}` : "";
  return `<button class="chip" data-sel="${esc(id)}" title="${esc(agentAbout(a))}">${icon(ic)}<span class="t1">${esc(a.name || id)}</span>${short ? "" : `<span class="muted">${esc(extra)}</span>`}</button>`;
}
function chipFor(id) {
  const r = S.rec.get(id);
  if (!r) return `<span class="chip muted">${esc(id)}</span>`;
  if (r.type === "code") return `<button class="chip" data-sel="${esc(id)}" style="--hue:${D.hue.get(id) || "var(--ink3)"}"><span class="sw"></span>${esc(r.label)}</button>`;
  if (r.type === "excerpt") return `<button class="chip" data-sel="${esc(id)}">${icon("quote-left")}${esc((r.say || r.quote || "").slice(0, 60))}${(r.say || r.quote || "").length > 60 ? "…" : ""}</button>`;
  if (r.type === "source") return `<button class="chip" data-sel="${esc(id)}">${icon("file-lines")}${esc((r.title || id).slice(0, 50))}</button>`;
  if (r.type === "agent") return agentLabel(id);
  return `<button class="chip" data-sel="${esc(id)}">${esc(r.type)} ${esc(id)}</button>`;
}
const clock = (s) => s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/* Locators and deep links (SPEC: Locators and deep links). Relative file paths resolve against the Thematic file's location. */
const firstLoc = (loc) => (Array.isArray(loc) ? loc[0] : loc) || {};
function fileUrl(src) {
  const f = src?.file || {}, u = src?.url || f.url || f.path;
  if (!u) return null;
  if (/^[a-z]+:/i.test(u)) return u;
  return S.base ? new URL(u, S.base).href : null; // a file opened from disk cannot reach its neighbours
}
function srcKind(src) {
  const k = (src?.kind || "").toLowerCase(), m = src?.file?.mime || "", u = (src?.file?.path || src?.url || "").toLowerCase();
  if (k === "pdf" || m === "application/pdf" || u.endsWith(".pdf")) return "pdf";
  if (k === "image" || m.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/.test(u)) return "image";
  if (k === "video" || m.startsWith("video/") || /\.(mp4|webm|mov)$/.test(u)) return "video";
  if (k === "audio" || m.startsWith("audio/") || /\.(mp3|wav|m4a|ogg)$/.test(u)) return "audio";
  if (/youtube\.com|youtu\.be/.test(u)) return "youtube";
  return /^https?:/.test(u) ? "web" : "text";
}
function deepLink(src, loc0) {
  const loc = firstLoc(loc0), u = fileUrl(src); if (!u) return null;
  const k = srcKind(src);
  if (k === "youtube") return loc.start != null ? u + (u.includes("?") ? "&" : "?") + `t=${Math.floor(loc.start)}` : u;
  if (k === "pdf" && loc.page) return `${u}#page=${loc.page}`;
  if (k === "image" && loc.box) return `${u}#xywh=percent:${loc.box.map((v) => +(v * 100).toFixed(2)).join(",")}`;
  if ((k === "video" || k === "audio") && loc.start != null) return `${u}#t=${loc.start}${loc.end != null ? "," + loc.end : ""}`;
  if (k === "web" && loc.quote) return `${u}#:~:text=${encodeURIComponent(loc.quote)}`;
  if (loc.lines) return `${u}#line=${loc.lines[0]},${loc.lines[1]}`;
  if (loc.line && k === "text") return `${u}#line=${loc.line}`;
  return u;
}
function whereText(loc0) {
  const locs = Array.isArray(loc0) ? loc0 : [loc0 || {}];
  return locs.map((loc) => [loc.page != null && `page ${loc.page}`, loc.line != null && `line ${loc.line}`, loc.lines && `lines ${loc.lines[0]}–${loc.lines[1]}`,
    loc.start != null && clock(loc.start) + (loc.end != null ? `–${clock(loc.end)}` : ""), loc.box && "region", loc.poly && "region", loc.sheet && `${loc.sheet}!${loc.cells || ""}`,
    loc.seg && `segments ${loc.seg.join("–")}`, loc.field].filter(Boolean).join(", ")).filter(Boolean).join("; ");
}
function sourceLink(src, loc) {
  const href = deepLink(src, loc), w = whereText(loc), label = [src?.date, w].filter(Boolean).join(" · ") || src?.title || "source";
  return href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>` : `<span>${esc(label)}</span>`;
}
function preview(src, loc0) { // show the evidence itself where the browser can
  const u = fileUrl(src), loc = firstLoc(loc0), k = srcKind(src);
  if (!u) return "";
  if (k === "image") {
    const box = loc.box ? `<span class="rbox" style="left:${loc.box[0] * 100}%;top:${loc.box[1] * 100}%;width:${loc.box[2] * 100}%;height:${loc.box[3] * 100}%"></span>` : "";
    return `<div class="pv"><div class="imgwrap"><img src="${esc(u)}" alt="${esc(src.title || "source image")}" loading="lazy">${box}</div></div>`;
  }
  if (k === "pdf") return `<div class="pv"><iframe class="pdf" src="${esc(u)}#page=${loc.page || 1}&view=FitH" title="${esc(src.title || "PDF")}, page ${loc.page || 1}"></iframe>${loc.box ? `<div class="muted pvn">The marked region is ${esc(whereText(loc))}; PDF viewers cannot draw it, so it is described here.</div>` : ""}</div>`;
  if (k === "video") return `<div class="pv"><video controls preload="metadata" src="${esc(deepLink(src, loc))}"></video></div>`;
  if (k === "audio") return `<div class="pv"><audio controls preload="metadata" src="${esc(deepLink(src, loc))}"></audio></div>`;
  return "";
}
function excerptCard(x, opts = {}) { return excerptCardBase(x, opts) + (S.inl.has(x.id) ? excerptMore(x) : ""); }
function excerptCardBase(x, { drag = true, showCodes = true, via = null } = {}) {
  const src = D.sources.get(x.source);
  const codes = showCodes ? (D.byExcerpt.get(x.id) || []).map((a) => chipFor(a.code) + (a.primary === false ? '<span class="muted">also</span>' : "")).join(" ") : "";
  return `<div class="card" ${drag ? 'draggable="true"' : ""} data-x="${esc(x.id)}">
    <div class="say" data-sel="${esc(x.id)}">${hl(x.say || x.quote)}</div>
    ${S.quotes && x.quote && x.say ? `<q>${hl(x.quote)}</q>` : ""}
    <div class="meta">${sourceLink(src, x.loc)}${x.check && x.check !== "ok" ? `<span class="flag">${icon("triangle-exclamation")} quote ${esc(x.check)}</span>` : ""}${via ? `<span>via ${chipFor(via)}</span>` : ""}${codes}</div>
  </div>`;
}

/* ---------- views ---------- */
function viewTree() {
  if (S.tfocus && D.codes.has(S.tfocus)) return viewTagFocus(D.codes.get(S.tfocus));
  const rows = [];
  const want = new Set();
  if (S.q) { // keep matching codes and their ancestors
    for (const c of D.codes.values()) if (matches(c.label, c.def)) pathOf(c.id).forEach((p) => want.add(p.id));
  }
  const walk = (c, d) => {
    if (S.q && !want.has(c.id)) return;
    const kids = D.children.get(c.id) || [], open = S.open.has(c.id) || (S.q && kids.some((k) => want.has(k.id)));
    const ct = D.count.get(c.id);
    rows.push(`<div class="trow ${S.sel === c.id ? "on" : ""}" role="treeitem" aria-expanded="${kids.length ? open : ""}" aria-level="${d + 1}" draggable="true" data-id="${esc(c.id)}" data-depth="${d}" style="--d:${d};--hue:${D.hue.get(c.id)}" tabindex="${S.sel === c.id ? 0 : -1}">
      <button class="chev ${open ? "open" : ""} ${kids.length ? "" : "leaf"}" data-tog="${esc(c.id)}" aria-label="${open ? "Collapse" : "Expand"}" tabindex="-1">${icon("chevron-right")}</button>
      <span class="tl" title="${esc(c.def || "")}" ${S.vtFrom === c.id ? 'style="view-transition-name:tfocus"' : ""}>${hl(c.label)}</span>
      <span class="racts"><button class="icob" data-tedit="${esc(c.id)}" title="Edit" aria-label="Edit ${esc(c.label)}">${icon("pen")}</button><button class="icob" data-add="${esc(c.id)}" title="Add a tag inside" aria-label="Add a tag inside">${icon("plus")}</button><button class="icob" data-del="${esc(c.id)}" title="${D.codes.has(c.parent) ? "Remove (contents move to the parent)" : "Remove"}" aria-label="Remove">${icon("trash")}</button></span>
      <span class="bar-mini" aria-hidden="true"><i style="width:${Math.round((ct.n / D.total) * 100)}%"></i></span>
      <span class="cnt" title="${ct.n} excerpts from ${ct.s} sources, counting everything inside this tag"><b>${ct.n}</b> · ${ct.s}</span>
    </div>`);
    if (open) kids.forEach((k) => walk(k, d + 1));
  };
  D.roots.forEach((r) => walk(r, 0));
  const lv = D.levels.length ? D.levels.join(" › ") : "";
  return `<div class="tools">
      ${foldAllBtn(S.open, "expand", "collapse")}
      <button class="icob" data-add="" title="Add a top-level tag" aria-label="Add a top-level tag">${icon("plus")}</button>
      ${lv ? `<span class="levels">${esc(lv)}</span>` : ""}<span class="grow"></span>
      <span>${D.codes.size} tags · ${D.filtered ? `<b>${D.excerpts.size}</b> of ${D.allExcerpts.size}` : D.excerpts.size} excerpts · ${D.filtered ? `<b>${D.srcOk.size}</b> of ${D.sources.size}` : D.sources.size} sources</span>
    </div>
    <div class="tree" role="tree" aria-label="Tag tree">${qRows()}${rows.join("") || `<p class="muted">${S.q ? "No tags match." : "No tags yet. Add one with the plus button above, or let a model build a tree."}</p>`}${varRows()}</div>
    ${D.codes.size ? `<p class="hint" title="Keys: ↑ ↓ move, ← → fold, Enter opens, E or F2 edits, ⌘Z undoes. Hold Alt while dropping a tag to merge it into another. The two numbers on each row are excerpts and sources, counting everything inside.">Click a tag to open it, or its arrow to fold it open here. Drag a tag onto another to nest it, and an excerpt onto a tag to place it there.</p>` : ""}`;
}

// one button folds everything open or shut: it shows what it will do next
function foldAllBtn(set, open, shut) {
  const any = [...set].some((id) => (D.children.get(id) || []).length);
  return `<button class="icob" data-act="${any ? shut : open}" title="${any ? "Close everything" : "Open everything"}" aria-label="${any ? "Close everything" : "Open everything"}">${icon(any ? "compress" : "expand")}</button>`;
}

/* ---------- one tag in focus ----------
   Clicking a tag opens it as the page: its name moves from the row up into the heading, and below it come its
   definition, its numbers, what is inside it (rows that open and fold like the tree), how its records compare with
   the whole study on each variable, its evidence and who made it. The path above it is the way back; Escape goes up
   one level. The address holds the tag (#/tree/<id>), so the browser's back button works too. */
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function goFocus(id, fromEl) {
  const to = id ? `#/tree/${encodeURIComponent(id)}` : "#/tree";
  if (location.hash === to) return;
  if (id) pathOf(id).slice(0, -1).forEach((p) => S.open.add(p.id));
  const prev = S.tfocus; S.tedit = false;
  if (prev) pathOf(prev).slice(0, -1).forEach((p) => S.open.add(p.id)); // so the tag you leave is visible to land on
  const swap = () => { document.querySelectorAll(".vtghost").forEach((g) => g.remove()); history.pushState(null, "", to); render(); window.scrollTo(0, 0); };
  if (!document.startViewTransition || reduceMotion()) return swap();
  document.querySelectorAll("[style*='view-transition-name']").forEach((n) => n.style.removeProperty("view-transition-name"));
  if (fromEl instanceof SVGElement) { // SVG parts cannot morph themselves: an HTML stand-in in the same place does it for them
    const b = fromEl.getBoundingClientRect(), g = document.createElement("div");
    g.className = "vtghost"; g.textContent = D.codes.get(id)?.label || ""; g.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px`;
    document.body.appendChild(g); fromEl = g;
  }
  if (fromEl) fromEl.style.viewTransitionName = "tfocus";
  S.vtFrom = prev && (!id || isBelow(prev, id)) ? prev : null; // going up: the tag you leave lands on its row
  const vt = document.startViewTransition(swap);
  vt.ready.catch(() => {}); // a hidden tab skips the animation; the change itself still happens
  vt.finished.catch(() => {}).finally(() => { S.vtFrom = null; });
}
addEventListener("popstate", render);
/* ---------- pictures that suit the amount of data ----------
   A handful of values is shown as the values themselves: one dot per record, named on hover. A few dozen are stacked
   dots, so every record can still be counted. Only many values become a histogram. Summaries follow the same rule:
   below five values a median or a "middle half" says less than the values do, so the values are listed instead. */
const SCARCE = 12, FEW = 60;
const shapeFor = (n) => (n <= SCARCE ? "dots" : n <= FEW ? "stack" : "hist");
const recName = (r) => r?.title || r?.say || r?.quote || r?.id || "";
const numRecs = (p, recs) => recs.map((r) => ({ r, n: numOf(p, valOf(p, r)) })).filter((x) => !isNaN(x.n) && !(p.kind === "ordinal" && x.n < 0)).sort((a, b) => a.n - b.n);
// one dot per record, stacked where values coincide (dots) or share a bin (stack); positions in % so dots stay round
function dotPlot(p, items, sc, { shape = shapeFor(items.length), hue = "var(--accent)", on = null, labels = false, size } = {}) {
  const nb = shape === "dots" ? 200 : 36, d = size || (shape === "dots" ? 10 : 8), cols = new Map();
  for (const it of items) { const t = Math.max(0, Math.min(1, sc.t(it.n))), b = Math.min(nb - 1, Math.floor(t * nb)); (cols.get(b) || cols.set(b, []).get(b)).push({ ...it, t: shape === "dots" ? t : (b + 0.5) / nb }); }
  const tall = Math.max(1, ...[...cols.values()].map((c) => c.length)), step = Math.min(d + 2, 90 / tall);
  const dots = [...cols.values()].flatMap((c) => c.map((it, k) => `<i class="${on && !on.has(it.r) ? "off" : ""}" style="left:${(it.t * 100).toFixed(2)}%;bottom:${(k * step).toFixed(1)}px;--d:${d}px;--c:${hue}" title="${esc(recName(it.r))}: ${esc(fmt(p, it.n))}"></i>`));
  // write the values under the dots when there are few and they have room
  const xs = [...new Set(items.map((it) => sc.t(it.n).toFixed(3)))].map(Number).sort((a, b) => a - b);
  const roomy = labels && xs.length <= 6 && xs.every((x, i) => !i || x - xs[i - 1] > 0.09);
  const labs = roomy ? [...new Map(items.map((it) => [sc.t(it.n).toFixed(3), it])).values()].map((it) => `<em style="left:${(sc.t(it.n) * 100).toFixed(2)}%">${esc(fmt(p, it.n))}</em>`).join("") : "";
  return `<div class="vdots ${roomy ? "lab" : ""}" style="height:${(tall - 1) * step + d + (roomy ? 18 : 0) + 2}px;--d:${d}px">${dots.join("")}${labs}</div>`;
}
// the summary a number of values can bear
function numStats(p, nums) {
  const n = nums.length, out = [];
  if (n >= 5) out.push(["Median", fmt(p, q(nums, 0.5))], ["Middle half", `${fmt(p, q(nums, 0.25))} – ${fmt(p, q(nums, 0.75))}`]);
  if (n <= 6) out.push([n === 1 ? "Value" : "Values", nums.map((x) => fmt(p, x)).join(", ")]);
  if (n >= 3) out.push(["Range", `${fmt(p, nums[0])} – ${fmt(p, nums.at(-1))}`]);
  return out;
}

function compareVars(xs) { // this tag's records against the whole study, one line per variable
  const ps = (D.params || []).slice(0, 8); if (!ps.length || !xs.length) return "";
  const srcs = [...new Set(xs.map((x) => x.source))].map((id) => D.sources.get(id)).filter(Boolean);
  const rows = ps.map((p) => {
    const here = p.of === "excerpt" ? xs : srcs, all = allRecords(p);
    if (RANGE_KINDS.has(p.kind)) {
      const num = (recs) => recs.map((r) => numOf(p, valOf(p, r))).filter((n) => !isNaN(n) && !(p.kind === "ordinal" && n < 0)).sort((a, b) => a - b);
      const h = num(here), a = num(all); if (!h.length || !a.length) return "";
      const [lo, hi] = domainOf(p), sc = scaleOf(p, lo, hi), X = (n) => (sc.t(n) * 200).toFixed(1);
      if (h.length < 5) { // too few for a median: the values themselves, over the study's middle half when it has one
        const band = a.length >= 5 ? `<b class="cmpband" style="left:${(sc.t(q(a, 0.25)) * 100).toFixed(1)}%;width:${Math.max(1, (sc.t(q(a, 0.75)) - sc.t(q(a, 0.25))) * 100).toFixed(1)}%"></b>` : "";
        return `<div title="${esc(p.about || "")}"><span>${esc(p.label || p.key)}</span><span class="cmpdots">${band}${numRecs(p, here).map((it) => `<i style="left:${(sc.t(it.n) * 100).toFixed(1)}%" title="${esc(recName(it.r))}: ${esc(fmt(p, it.n))}"></i>`).join("")}</span><b>${h.length === 1 ? esc(fmt(p, h[0])) : `${h.length} values`}</b><small>${a.length >= 5 ? `study ${esc(fmt(p, q(a, 0.5)))}` : `${a.length} in study`}</small></div>`;
      }
      return `<div title="${esc(p.about || "")}"><span>${esc(p.label || p.key)}</span><svg viewBox="0 0 200 14" preserveAspectRatio="none"><line x1="0" x2="200" y1="7" y2="7" class="vaxis"/><rect x="${X(q(a, 0.25))}" width="${Math.max(2, X(q(a, 0.75)) - X(q(a, 0.25)))}" y="4" height="6" rx="3" class="cmp-all"/><rect x="${X(q(h, 0.25))}" width="${Math.max(2, X(q(h, 0.75)) - X(q(h, 0.25)))}" y="4" height="6" rx="3" class="cmp-here"/><circle cx="${X(q(h, 0.5))}" cy="7" r="3.4" class="cmp-dot"/></svg><b>${esc(fmt(p, q(h, 0.5)))}</b><small>study ${esc(fmt(p, q(a, 0.5)))}</small></div>`;
    }
    if (p.kind === "multi") return "";
    const h = catCounts(p, here), a = new Map(catCounts(p, all)); if (!h.length) return "";
    const tot = h.reduce((x, [, n]) => x + n, 0), atot = [...a.values()].reduce((x, n) => x + n, 0) || 1, [v, n] = h[0];
    const lab = levelList(p).find((l) => String(l.value) === v)?.label ?? v;
    if (tot < 5) { // a handful: one dot per record, coloured by its value, instead of a share
      const order = catCounts(p, all).map(([k]) => k), hueOf = (k) => `var(--h${(order.indexOf(k) % 6) + 1})`, lb = (k) => levelList(p).find((l) => String(l.value) === k)?.label ?? k;
      return `<div><span>${esc(p.label || p.key)}</span><span class="cdots">${here.flatMap((r) => [].concat(valOf(p, r) ?? []).map(String).filter(hasVal).map((k) => `<i style="--c:${hueOf(k)}" title="${esc(recName(r))}: ${esc(lb(k))}"></i>`)).join("")}</span><b>${h.map(([k, c]) => `${c} ${esc(lb(k))}`).join(", ")}</b><small>study ${Math.round(((a.get(v) || 0) / atot) * 100)}% ${esc(lab)}</small></div>`;
    }
    return `<div><span>${esc(p.label || p.key)}</span><svg viewBox="0 0 200 14" preserveAspectRatio="none"><rect x="0" width="${((a.get(v) || 0) / atot) * 200}" y="4" height="6" rx="3" class="cmp-all"/><rect x="0" width="${(n / tot) * 200}" y="5" height="4" rx="2" class="cmp-here"/></svg><b>${Math.round((n / tot) * 100)}% ${esc(lab)}</b><small>study ${Math.round(((a.get(v) || 0) / atot) * 100)}%</small></div>`;
  }).filter(Boolean);
  return rows.length ? `<h3>${icon("sliders")}Compared with the whole study</h3><div class="tcmp">${rows.join("")}</div><p class="muted tcmpk">Dot and dark bar: this tag's median and middle half; with fewer than five values, each value is its own dot. Pale bar: the whole study's middle half.</p>` : "";
}
function viewTagFocus(r) {
  const ct = D.count.get(r.id) || { n: 0, s: 0, set: new Set() };
  const kids = D.children.get(r.id) || [], hue = D.hue.get(r.id) || "var(--accent)";
  const own = (D.byCode.get(r.id) || []).map((a) => D.excerpts.get(a.excerpt)).filter(Boolean);
  const below = [...(ct.set || [])].filter((x) => !own.some((o) => o.id === x)).map((x) => D.excerpts.get(x)).filter(Boolean);
  const viaOf = (x) => (D.byExcerpt.get(x.id) || []).find((a) => isBelow(a.code, r.id))?.code;
  const links = D.links.filter((l) => l.from === r.id || l.to === r.id);
  const notes = D.notes.filter((n) => n.on === r.id);
  const kidName = (() => { const n = D.levels[(D.depth.get(r.id) ?? 0) + 1]?.toLowerCase(); return n ? (kids.length === 1 ? n : n + "s") : kids.length === 1 ? "tag inside" : "tags inside"; })();
  S.limit ??= 25;
  const card = (x, opts) => excerptCard(x, opts);
  const rows = []; const walk = (c, d) => { const k = D.children.get(c.id) || [], open = S.open.has(c.id), cc = D.count.get(c.id);
    rows.push(`<div class="trow" role="treeitem" aria-expanded="${k.length ? open : ""}" aria-level="${d + 1}" draggable="true" data-id="${esc(c.id)}" data-depth="${d}" style="--d:${d};--hue:${D.hue.get(c.id)}" tabindex="-1">
      <button class="chev ${open ? "open" : ""} ${k.length ? "" : "leaf"}" data-tog="${esc(c.id)}" aria-label="${open ? "Collapse" : "Expand"}" tabindex="-1">${icon("chevron-right")}</button>
      <span class="tl" title="${esc(c.def || "")}" ${S.vtFrom === c.id ? 'style="view-transition-name:tfocus"' : ""}>${esc(c.label)}</span><span class="racts"></span>
      <span class="bar-mini" aria-hidden="true"><i style="width:${Math.round((cc.n / Math.max(1, ct.n)) * 100)}%"></i></span><span class="cnt"><b>${cc.n}</b> · ${cc.s}</span></div>`);
    if (open) k.forEach((x) => walk(x, d + 1)); };
  kids.forEach((k) => walk(k, 0));
  return `<div class="tfocus" style="--hue:${hue}">
    <nav class="tpath" aria-label="Path"><button data-tfocus="">${icon("sitemap")}All tags</button>${pathOf(r.id).slice(0, -1).map((p) => `<span>›</span><button data-tfocus="${esc(p.id)}">${esc(p.label)}</button>`).join("")}</nav>
    <div class="tlev">${esc(levelName(r.id))}</div>
    <div class="thead ${S.tedit ? "editing" : ""}"><h2 class="ttitle" style="view-transition-name:tfocus" ${S.tedit ? 'contenteditable="plaintext-only" spellcheck="true" role="textbox" aria-label="Name"' : ""} data-edit="label">${esc(r.label)}</h2>
      ${S.tedit ? "" : `<button class="icob tpen" data-add="${esc(r.id)}" title="Add a tag inside" aria-label="Add a tag inside">${icon("plus")}</button>`}<button class="icob tpen ${S.tedit ? "on" : ""}" data-act="${S.tedit ? "tdone" : "tedit"}" title="${S.tedit ? "Done (Enter)" : "Edit this tag (E)"}" aria-label="${S.tedit ? "Done editing" : "Edit this tag"}">${icon(S.tedit ? "check" : "pen")}</button></div>${conflictCards(r)}
    <p class="tdef ${r.def ? "" : "empty"}" ${S.tedit ? 'contenteditable="plaintext-only" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Definition"' : ""} data-edit="def" data-ph="${S.tedit ? "What belongs here, as a rule" : "No definition yet. Use the pencil to write one."}">${esc(r.def || "")}</p>
    ${S.tedit ? `<div class="tacts"><button class="btn" data-act="tmove">${icon("sitemap")}<span class="t">Move</span></button><button class="btn" data-act="tremove">${icon("trash")}<span class="t">${D.codes.has(r.parent) ? "Remove, moving its contents up" : "Remove"}</span></button><span class="muted">Enter saves · Shift+Enter for a new line in the definition · Escape cancels</span></div>` : ""}
    ${!ct.n && !kids.length ? `<div class="tempty"><p>Nothing is placed here yet.</p><button class="btn" data-add="${esc(r.id)}">${icon("plus")}<span class="t">Add a tag inside</span></button></div>` : `<div class="stats tstats"><div><b>${ct.n}</b><span>excerpts</span></div><div><b>${ct.s}</b><span>sources</span></div><div><b>${kids.length}</b><span>${esc(kidName)}</span></div><div><b>${Math.round((ct.n / Math.max(1, D.excerpts.size)) * 100)}%</b><span>of all excerpts</span></div></div>`}
    ${kids.length ? `<h3>${icon("sitemap")}Inside it</h3><div class="tree" role="tree" aria-label="Inside ${esc(r.label)}">${rows.join("")}</div>` : ""}
    ${compareVars([...(ct.set || [])].map((x) => D.excerpts.get(x)).filter(Boolean))}
    ${links.length ? `<h3>${icon("diagram-project")}Links</h3>${links.map((l) => `<div class="card"><span class="muted">${l.from === r.id ? "→" : "←"} ${esc(l.rel)}</span> ${chipFor(l.from === r.id ? l.to : l.from)}<div class="meta">${esc(l.why || "")}</div></div>`).join("")}` : ""}
    ${notes.length ? `<h3>${icon("note-sticky")}Notes</h3>${notes.map((n) => `<div class="card">${esc(n.text)}<div class="meta">${agentLabel(n.by)}</div></div>`).join("")}` : ""}
    ${own.length ? `<h3>${icon("quote-left")}Coded here · ${own.length}</h3>${own.slice(0, S.limit).map((x) => card(x, { showCodes: false })).join("")}` : ""}
    ${below.length ? `<h3>${icon("layer-group")}From ${esc(kidName.replace(/ inside$/, ""))} below · ${below.length}</h3>${below.slice(0, Math.max(0, S.limit - own.length) || 5).map((x) => card(x, { showCodes: false, via: viaOf(x) })).join("")}` : ""}
    ${own.length + below.length > S.limit ? `<button class="more" data-act="morex">Show all ${own.length + below.length}</button>` : ""}
    ${provenance(r.id)}
  </div>`;
}
// an excerpt opened in place: its quote, where it is in the source, and every tag it carries
function excerptMore(x) {
  const src = D.sources.get(x.source);
  return `<div class="xmore">${x.quote && x.say ? `<span class="quote">“${esc(x.quote)}”</span>` : ""}
    <div class="meta">${x.check === "ok" ? `${icon("check")} quote found in the source` : `<span class="flag">${icon("triangle-exclamation")} quote ${esc(x.check || "unchecked")}</span>`}</div>
    ${preview(src, x.loc)}<div class="meta">${(D.byExcerpt.get(x.id) || []).map((a) => `${chipFor(a.code)}<span class="muted" title="${a.primary === false ? "Also placed here, besides its main tag" : "The tag it was mainly placed on"}${a.fit ? `. ${a.fit === "loose" ? "It fits only loosely: the tag covers it, but not well" : "It fits well"}` : ""}">${a.primary === false ? "also here" : "main tag"}${a.fit ? (a.fit === "loose" ? " · loose fit" : " · fits well") : ""}</span>`).join(" ")}</div></div>`;
}
/* editing a tag on its page: the pencil turns its name and definition into text you type over, and brings Move and
   Remove. Done (the check, or Enter) writes one line with what changed; Escape leaves without writing. */
function tagEdit(on) {
  if (on) { S.tedit = true; renderBody(); const t = document.querySelector(".ttitle"); t?.focus(); if (t) { const rg = document.createRange(); rg.selectNodeContents(t); rg.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(rg); } return; }
  S.tedit = false; renderBody();
}
function tagSave() {
  const r = D.codes.get(S.tfocus); if (!r) return tagEdit(false);
  const label = (document.querySelector(".ttitle")?.innerText || "").replace(/\s+/g, " ").trim(), def = (document.querySelector(".tdef")?.innerText || "").trim();
  if (!label) { toast("A tag needs a name"); return document.querySelector(".ttitle")?.focus(); }
  const ch = {};
  if (label !== r.label) ch.label = label;
  if (def !== (r.def || "")) ch.def = def;
  S.tedit = false;
  if (Object.keys(ch).length) append({ type: "code", id: r.id, ...ch, why: ch.label && ch.def != null ? "Renamed and redefined in viewer" : ch.label ? "Renamed in viewer" : "Definition edited in viewer" });
  else renderBody();
}
function tagMove() {
  const r = D.codes.get(S.tfocus); if (!r) return;
  const name = (c) => pathOf(c.id).map((p) => p.label).join(" › ");
  ask({ title: `Move ${r.label}`, steps: [{ key: "parent", q: "Where does it go now?", hint: "Everything inside it moves with it.", kind: "pick", value: r.parent || "", finish: "Move it",
      options: [{ value: "", label: "At the top", sub: "A branch of its own" }, ...[...D.codes.values()].filter((c) => c.id !== r.id && !isBelow(c.id, r.id)).sort((a, b) => name(a).localeCompare(name(b))).map((c) => ({ value: c.id, label: c.label, sub: name(c) }))] }],
    done: (a) => { const p = a.parent || null; if (p === (r.parent || null)) return; const kids = D.children.get(p) || []; if (p) S.open.add(p); S.tedit = false;
      append({ type: "code", id: r.id, parent: p, order: kids.length ? (kids[kids.length - 1].order ?? kids.length) + 1 : 1, why: "Moved in viewer" }); toast(`Moved to ${p ? D.codes.get(p).label : "the top"}`); } });
}

/* ---------- questions at the top of the tree ----------
   What the study asks (project.question and project.questions, spec "Questions") comes before what it found: a
   branch called Questions, open unless closed, with each question under it and sub-questions under those. */
function questionsOf(pr) {
  const norm = (q) => (typeof q === "string" ? { text: q, kids: [] } : q && q.text ? { text: String(q.text), kids: (q.questions || []).map(norm).filter(Boolean) } : null);
  const list = (pr?.questions || []).map(norm).filter(Boolean);
  // questions are numbered as the file lists them (a report's "answers" uses these numbers); the one-line question
  // stands for them only when there is no list
  return list.length ? list : pr?.question ? [{ text: pr.question, kids: [] }] : [];
}
function qRows() {
  const qs = questionsOf(D.project); if (!qs.length) return "";
  const shut = S.open.has("q:shut"), count = (l) => l.reduce((a, q) => a + 1 + count(q.kids), 0);
  const out = [`<div class="vrow vgroup qhead" role="treeitem" aria-level="1" aria-expanded="${!shut}" style="--d:0" data-tog="q:shut">
    <button class="chev ${shut ? "" : "open"}" aria-label="${shut ? "Expand" : "Collapse"}" tabindex="-1">${icon("chevron-right")}</button>
    <span class="vic">${icon("comment")}</span><span class="tl">Questions</span><span class="grow"></span><span class="cnt">${count(qs)}</span></div>`];
  if (shut) return out.join("");
  if (D.project.question && D.project.questions?.length && !qs.some((q) => q.text === D.project.question))
    out.push(`<div class="vrow qrow qlead" role="treeitem" aria-level="2" style="--d:1"><span class="tl">${hl(D.project.question)}</span></div>`);
  const walk = (l, d, pre) => l.forEach((q, i) => { const n = `${pre}${i + 1}`;
    out.push(`<div class="vrow qrow" role="treeitem" aria-level="${d + 1}" style="--d:${d}"><span class="qn">${d === 1 ? "Q" : ""}${n}</span><span class="tl">${hl(q.text)}</span></div>`);
    walk(q.kids, d + 1, `${n}.`); });
  walk(qs, 1, "");
  return out.join("");
}

/* ---------- variables in the tree ----------
   Codes are judgements; parametric tags are variables. They live in the same tree, under their own branch, grouped by
   what they describe (each video, each piece of advice) or by a param's own "group" path ("Platform/Engagement").
   A row shows a small picture of the distribution; opening it shows the plots that suit the kind of variable:
   numbers and durations get a histogram and each branch's median and middle half; dates get a timeline; categories
   get their counts and each branch's mix. Plots show every record faintly and the ones passing the filters strongly. */
const OF_LABEL = { source: "About each source", excerpt: "About each excerpt" };
function varRows() {
  const ps = D.params || []; if (!ps.length || S.q && !ps.some((p) => matches(p.label || p.key, p.about))) return "";
  const shown = ps.filter((p) => !S.q || matches(p.label || p.key, p.about));
  const head = (id, label, d, n, ic) => { const open = S.open.has(id) || !!S.q;
    return `<div class="vrow vgroup" role="treeitem" aria-level="${d + 1}" aria-expanded="${open}" style="--d:${d}" data-tog="${esc(id)}">
      <button class="chev ${open ? "open" : ""}" aria-label="${open ? "Collapse" : "Expand"}" tabindex="-1">${icon("chevron-right")}</button>
      ${ic ? `<span class="vic">${icon(ic)}</span>` : ""}<span class="tl">${esc(label)}</span><span class="grow"></span><span class="cnt">${n}</span></div>`; };
  const out = [head("var:", "Variables", 0, shown.length, "sliders")];
  if (!(S.open.has("var:") || S.q)) return out.join("");
  // groups: what they describe, then each param's own group path
  const tree = new Map(); // key -> {label, d, kids:Set, params:[]}
  const node = (key, label, d) => tree.get(key) || tree.set(key, { key, label, d, kids: [], params: [] }).get(key);
  for (const p of shown) {
    let key = `var:${p.of}`, parent = node(key, OF_LABEL[p.of] || p.of, 1);
    for (const part of String(p.group || "").split("/").map((x) => x.trim()).filter(Boolean)) { const k = `${key}/${part}`; const n = node(k, part, parent.d + 1); if (!parent.kids.includes(n)) parent.kids.push(n); parent = n; key = k; }
    parent.params.push(p);
  }
  const count = (g) => g.params.length + g.kids.reduce((a, k) => a + count(k), 0);
  const walk = (g) => {
    out.push(head(g.key, g.label, g.d, count(g)));
    if (!(S.open.has(g.key) || S.q)) return;
    g.kids.forEach(walk);
    g.params.forEach((p) => { const id = `var:${p.id}`, open = S.open.has(id);
      out.push(`<div class="vrow" role="treeitem" aria-level="${g.d + 2}" aria-expanded="${open}" style="--d:${g.d + 1}" data-tog="${esc(id)}" title="${esc(p.about || "")}">
        <button class="chev ${open ? "open" : ""}" aria-label="${open ? "Collapse" : "Expand"}" tabindex="-1">${icon("chevron-right")}</button>
        <span class="tl">${hl(p.label || p.key)}</span><span class="vkind" title="${esc(kindAbout(p.kind))}">${esc(kindWord(p.kind))}${p.unit && !["duration", "proportion"].includes(p.kind) ? ` · ${esc(p.unit)}` : ""}</span><span class="grow"></span>
        <span class="vspark" aria-hidden="true">${sparkOf(p)}</span><span class="cnt" title="records with a value">${fmtCount(p)}</span></div>`);
      if (open) out.push(`<div class="vplots" style="--d:${g.d + 1}">${plotsOf(p)}</div>`);
    });
  };
  ["source", "excerpt"].forEach((of) => tree.has(`var:${of}`) && walk(tree.get(`var:${of}`)));
  return out.join("");
}
const hasVal = (v) => !(v == null || v === "" || (Array.isArray(v) && !v.length));
const fmtCount = (p) => { const all = allRecords(p), n = all.filter((r) => hasVal(valOf(p, r))).length; return `<b>${fmtNum0(n)}</b> of ${fmtNum0(all.length)}`; };
const fmtNum0 = (n) => (n ?? 0).toLocaleString("en-GB");
// a tiny distribution beside the name: bars for numbers and dates, a stacked strip for categories
function sparkOf(p) {
  if (RANGE_KINDS.has(p.kind)) {
    const nums = allRecords(p).map((r) => numOf(p, valOf(p, r))).filter((n) => !isNaN(n) && !(p.kind === "ordinal" && n < 0)); if (!nums.length) return "";
    const [lo, hi] = domainOf(p), sc = scaleOf(p, lo, hi);
    if (nums.length <= SCARCE) return `<svg viewBox="0 0 56 14"><line x1="1" x2="55" y1="7" y2="7" class="vaxis"/>${nums.map((n) => `<circle cx="${(3 + sc.t(n) * 50).toFixed(1)}" cy="7" r="2.2"/>`).join("")}</svg>`;
    const nb = p.kind === "ordinal" ? levelList(p).length : 14, b = new Array(nb).fill(0);
    nums.forEach((n) => b[Math.min(nb - 1, Math.max(0, Math.floor(sc.t(n) * nb)))]++);
    const mx = Math.max(...b); return `<svg viewBox="0 0 ${nb * 4} 14" preserveAspectRatio="none">${b.map((c, i) => `<rect x="${i * 4}" width="3" y="${14 - (c / mx) * 14}" height="${Math.max(0.6, (c / mx) * 14)}"/>`).join("")}</svg>`;
  }
  const c = catCounts(p, allRecords(p)).slice(0, 6), tot = c.reduce((a, [, n]) => a + n, 0) || 1; let x = 0;
  if (tot <= SCARCE) { let k = 0; return `<svg viewBox="0 0 56 14">${c.flatMap(([, n], i) => Array.from({ length: n }, () => `<circle cx="${(3 + (k++ * 50) / Math.max(1, tot - 1)).toFixed(1)}" cy="7" r="2.2" style="opacity:${1 - i * 0.16}"/>`)).join("")}</svg>`; }
  return `<svg viewBox="0 0 56 14" preserveAspectRatio="none">${c.map(([, n], i) => { const w = (n / tot) * 56, r = `<rect x="${x}" width="${Math.max(0, w - 0.8)}" y="4" height="6" style="opacity:${1 - i * 0.14}"/>`; x += w; return r; }).join("")}</svg>`;
}
function catCounts(p, recs) {
  const m = new Map(); for (const r of recs) for (const v of [].concat(valOf(p, r) ?? [])) if (hasVal(v)) m.set(String(v), (m.get(String(v)) || 0) + 1);
  const order = levelList(p).map((l) => String(l.value));
  return [...m.entries()].sort((a, b) => (order.length && order.includes(a[0]) && order.includes(b[0]) ? order.indexOf(a[0]) - order.indexOf(b[0]) : b[1] - a[1]));
}
// which top-level branches a record belongs to: an excerpt by its tags, a source by its excerpts' tags
function branchesOf(p) {
  const tops = new Map(D.roots.map((r) => [r.id, []]));
  const topOf = (code) => pathOf(code)[0]?.id;
  if (p.of === "excerpt") { for (const x of D.allExcerpts.values()) { const t = new Set((D.byExcerpt.get(x.id) || []).map((a) => topOf(a.code)).filter(Boolean)); t.forEach((id) => tops.get(id)?.push(x)); } }
  else { const by = new Map(); for (const x of D.allExcerpts.values()) for (const a of D.byExcerpt.get(x.id) || []) { const t = topOf(a.code); if (t) (by.get(x.source) || by.set(x.source, new Set()).get(x.source)).add(t); }
    for (const s of D.sources.values()) (by.get(s.id) || []).forEach((id) => tops.get(id)?.push(s)); }
  return [...tops.entries()].map(([id, recs]) => ({ id, label: D.codes.get(id)?.label || id, hue: D.hue.get(id), recs })).filter((b) => b.recs.length).sort((a, b) => b.recs.length - a.recs.length);
}
const q = (a, f) => { if (!a.length) return NaN; const i = (a.length - 1) * f, lo = Math.floor(i); return a[lo] + (a[Math.min(a.length - 1, lo + 1)] - a[lo]) * (i - lo); };
function plotsOf(p) {
  const all = allRecords(p), vals = all.map((r) => valOf(p, r)), missing = vals.filter((v) => !hasVal(v)).length;
  const foot = `<div class="vfoot">${p.about ? `<span>${esc(p.about)}</span>` : ""}${missing ? `<span>${fmtNum0(missing)} without a value</span>` : ""}<span title="${esc(kindAbout(p.kind))}">${p.inferred ? `taken to be ${esc(kindWord(p.kind))} from its values` : `kind: ${esc(kindWord(p.kind))}`}${p.scale === "log" ? ", on a log scale (each step multiplies, so very large values do not squash the rest)" : ""}</span></div>`;
  const W = 520;
  if (RANGE_KINDS.has(p.kind)) {
    const items = numRecs(p, all), nums = items.map((it) => it.n);
    if (!nums.length) return `<p class="muted">No values yet.</p>${foot}`;
    const [lo, hi] = domainOf(p), sc = scaleOf(p, lo, hi), shape = shapeFor(nums.length), on = new Set(recordsFor(p));
    const stats = numStats(p, nums);
    // each branch's median and middle half on the same axis, so branches can be compared at a glance
    const br = branchesOf(p).slice(0, 8).map((b) => { const xs = b.recs.map((r) => numOf(p, valOf(p, r))).filter((n) => !isNaN(n) && !(p.kind === "ordinal" && n < 0)).sort((a, c) => a - c); return { ...b, xs }; }).filter((b) => b.xs.length >= 1);
    const X = (n) => (sc.t(n) * W).toFixed(1);
    // a branch with five or more values gets its median and middle half; fewer, its values as dots
    const few = (b) => `<div data-sel="${esc(b.id)}" title="${esc(b.label)}: ${b.xs.map((x) => fmt(p, x)).join(", ")}"><span>${esc(b.label)}</span><span class="cmpdots">${b.xs.map((x) => `<i style="left:${(sc.t(x) * 100).toFixed(1)}%;--c:${b.hue}"></i>`).join("")}</span><b>${b.xs.length === 1 ? esc(fmt(p, b.xs[0])) : `${b.xs.length} values`}</b></div>`;
    const strip = br.length ? `<div class="vlab">By branch <span class="muted">· ${br.some((b) => b.xs.length >= 5) ? "median and middle half" : "each value"}${br.some((b) => b.xs.length >= 5) && br.some((b) => b.xs.length < 5) ? "; branches with fewer than five values show each one" : ""}</span></div><div class="vbranch">${br.map((b) => b.xs.length < 5 ? few(b) : `<div data-sel="${esc(b.id)}" title="${esc(b.label)}: median ${esc(fmt(p, q(b.xs, 0.5)))}, ${b.xs.length} ${p.of}s"><span>${esc(b.label)}</span><svg viewBox="0 0 ${W} 12" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="6" y2="6" class="vaxis"/><rect x="${X(q(b.xs, 0.25))}" width="${Math.max(2, X(q(b.xs, 0.75)) - X(q(b.xs, 0.25)))}" y="3" height="6" rx="3" style="fill:${b.hue};opacity:.45"/><circle cx="${X(q(b.xs, 0.5))}" cy="6" r="3.4" style="fill:${b.hue}"/></svg><b>${esc(fmt(p, q(b.xs, 0.5)))}</b></div>`).join("")}</div>` : "";
    return `<div class="vstats">${stats.map(([k, v]) => `<span>${k}<b>${esc(v)}</b></span>`).join("")}</div>
      <div class="vlab">${p.kind === "date" || p.kind === "datetime" ? "Over time" : "Distribution"} <span class="muted">· ${shape === "dots" ? `each of the ${nums.length} ${nums.length === 1 ? "value" : "values"} as a dot` : shape === "stack" ? "one dot per record" : "a histogram"}</span></div>${(() => { const pic = shape === "hist" ? `<div class="hist vhist">${histSvg(p, lo, hi, sc)}</div>` : dotPlot(p, items, sc, { shape, on: on.size < all.length ? on : null, labels: shape === "dots" });
        return pic + (pic.includes('class="vdots lab') ? "" : `<div class="vaxisl"><span>${esc(fmt(p, lo))}</span><span>${esc(fmt(p, hi))}</span></div>`); })()}${strip}${foot}`;
  }
  const c = catCounts(p, all), cm = new Map(catCounts(p, recordsFor(p))), mx = Math.max(1, ...c.map(([, n]) => n)), lab = (v) => levelList(p).find((l) => String(l.value) === v)?.label ?? v, f = S.filters[p.id] || {};
  const top = c.slice(0, p.kind === "multi" ? 12 : 16), hues = new Map(top.map(([v], i) => [v, `var(--h${(i % 6) + 1})`]));
  const total = c.reduce((a, [, n]) => a + n, 0), scarce = total <= SCARCE;
  if (!total) return `<p class="muted">No values yet.</p>${foot}`;
  const recsOf = (v) => all.filter((r) => [].concat(valOf(p, r) ?? []).map(String).includes(v));
  const bars = scarce ? `<div class="vbars">${top.map(([v, n]) => `<div data-cat="${esc(p.id)}|${esc(v)}" class="${(f.vals || []).includes(v) ? "on" : ""}" title="Click to filter by ${esc(lab(v))}"><span>${esc(lab(v))}</span><span class="cdots">${recsOf(v).map((r) => `<i style="--c:${hues.get(v)}" title="${esc(recName(r))}"></i>`).join("")}</span><b>${fmtNum0(n)}</b></div>`).join("")}</div>` : `<div class="vbars">${top.map(([v, n]) => `<div data-cat="${esc(p.id)}|${esc(v)}" class="${(f.vals || []).includes(v) ? "on" : ""}" title="Click to filter by ${esc(lab(v))}"><span>${esc(lab(v))}</span><i><em style="width:${(n / mx) * 100}%;background:${hues.get(v)};opacity:.35"></em><em style="width:${((cm.get(v) || 0) / mx) * 100}%;background:${hues.get(v)}"></em></i><b>${fmtNum0(n)}</b></div>`).join("")}${c.length > top.length ? `<p class="muted">+${c.length - top.length} more values</p>` : ""}</div>`;
  // each branch's mix of the values, as one full-width strip per branch
  const br = p.kind === "multi" ? [] : branchesOf(p).slice(0, 8);
  const mix = br.length && top.length > 1 && scarce ? `<div class="vlab">By branch <span class="muted">· one dot per record, coloured by its value</span></div><div class="vbranch">${br.map((b) => `<div data-sel="${esc(b.id)}" title="${esc(b.label)}"><span>${esc(b.label)}</span><span class="cdots">${b.recs.flatMap((r) => [].concat(valOf(p, r) ?? []).map(String).filter((v) => hues.has(v)).map((v) => `<i style="--c:${hues.get(v)}" title="${esc(recName(r))}: ${esc(lab(v))}"></i>`)).join("")}</span><b>${fmtNum0(b.recs.length)}</b></div>`).join("")}</div>`
    : br.length && top.length > 1 ? `<div class="vlab">By branch <span class="muted">· the mix of values</span></div><div class="vbranch">${br.map((b) => { const bc = new Map(catCounts(p, b.recs)), tot = top.reduce((a, [v]) => a + (bc.get(v) || 0), 0) || 1; let x = 0;
    return `<div data-sel="${esc(b.id)}" title="${esc(b.label)}"><span>${esc(b.label)}</span><svg viewBox="0 0 ${W} 12" preserveAspectRatio="none">${top.map(([v]) => { const w = ((bc.get(v) || 0) / tot) * W, r = w ? `<rect x="${x.toFixed(1)}" width="${Math.max(0, w - 1).toFixed(1)}" y="2" height="8" rx="2" style="fill:${hues.get(v)}"><title>${esc(lab(v))}: ${bc.get(v) || 0}</title></rect>` : ""; x += w; return r; }).join("")}</svg><b>${fmtNum0(b.recs.length)}</b></div>`; }).join("")}</div>` : "";
  return `<div class="vlab">Values</div>${bars}${mix}${foot}`;
}

/* the #tags of an excerpt, as in Rhypple: every tag it was placed on (coloured, zooms the outline to that tag),
   then its own labels such as the type of advice (quiet, searches for that label) */
function tagLine(x, here) {
  const codes = (D.byExcerpt.get(x.id) || []).map((a) => D.codes.get(a.code)).filter(Boolean);
  const own = [x.attrs?.kind, ...(Array.isArray(x.attrs?.labels) ? x.attrs.labels : [])].filter((v) => typeof v === "string" && v);
  if (!codes.length && !own.length) return "";
  return `<span class="otags">${codes.map((c) => `<button class="otag" style="--hue:${D.hue.get(c.id) || "var(--accent)"}" data-ofocus="${esc(c.id)}" title="${esc(pathOf(c.id).map((p) => p.label).join(" › "))}">#${esc(c.label)}</button>`).join("")}${own.map((l) => `<button class="otag own" data-oq="${esc(l)}" title="Search for ${esc(l)}">#${esc(l)}</button>`).join("")}</span>`;
}

/* outline: a Rhypple-style outliner. Each tag is a row with a dot, its text and a quiet line of detail; the chevron on
   the right opens it, the dot opens its details, and the text zooms in so that tag becomes the page. */
/* ---------- the report: Narrative and Outline ----------
   The tag tree is the codebook; the report is what was written from it. Narrative reads like a paper: headings,
   paragraphs, a quiet count beside each sentence that rests on evidence, and a click opens that evidence under its
   paragraph. Outline is the same report as a tree, Trace's way: section, paragraph, sentence, then what the sentence
   cites (tags, then each excerpt with its exact words and source), then where the words sit in the source. */
S.omode = store.get("omode", "narrative"); S.ropen = new Set(); S.rsent = null; S.rctx = new Map();
const rk = (id) => D.rkids.get(id) || [];
const sentencesOf = (pid) => rk(pid).filter((b) => b.kind === "sentence");
function rCites(b) {
  const tags = (b.cites || []).filter((id) => D.codes.has(id)).map((id) => D.codes.get(id));
  const xs = (b.cites || []).filter((id) => D.allExcerpts.has(id)).map((id) => D.allExcerpts.get(id));
  return { tags, xs };
}
// where an excerpt's words sit: the source's numbered lines around it, fetched once
function rContext(x) {
  const src = D.sources.get(x.source), path = src?.text?.path, seg = x.loc?.seg;
  if (!path || !seg) return null;
  const key = x.id;
  if (!S.rctx.has(key)) {
    S.rctx.set(key, "");
    fetch(new URL(path, S.base || location.href)).then((r) => (r.ok ? r.json() : null)).then((t) => {
      const segs = t?.segments || [], a = Math.max(0, seg[0] - 3), b = Math.min(segs.length, seg[1] + 2);
      S.rctx.set(key, segs.slice(a, b).map((g, i) => ({ n: a + i + 1, text: g.text, mark: a + i + 1 >= seg[0] && a + i + 1 <= seg[1] })));
      if (S.route === "outline") renderBody();
    }).catch(() => S.rctx.set(key, []));
  }
  return S.rctx.get(key);
}
function rEvidence(b) {
  const { tags, xs } = rCites(b);
  const ctxOpen = (id) => S.ropen.has(`ctx:${id}`);
  return `<div class="rev">
    ${tags.length ? `<div class="rlab">Tags</div><div class="rtags">${tags.map((c) => { const ct = D.count.get(c.id); return `<button class="rtag" data-ofocus-tree="${esc(c.id)}" style="--hue:${D.hue.get(c.id) || "var(--accent)"}" title="${esc(c.def || "")}"><i></i>${esc(c.label)}<small>${ct ? `${ct.n} · ${ct.s} ${term("source", ct.s !== 1)}` : ""}</small></button>`; }).join("")}</div>` : ""}
    ${xs.length ? `<div class="rlab">${xs.length === 1 ? "Evidence" : `Evidence · ${xs.length}`}</div>${xs.map((x) => { const src = D.sources.get(x.source), ctx = ctxOpen(x.id) ? rContext(x) : null;
      return `<div class="rx"><div class="rxs">${esc(x.say || "")}</div>${x.quote ? `<q>${esc(x.quote)}</q>` : ""}<div class="rxm">${sourceLink(src, x.loc)}${x.loc?.seg ? ` · <button class="rlink" data-rtog="ctx:${esc(x.id)}">${ctxOpen(x.id) ? "Hide where it sits" : "Where it sits"}</button>` : ""}</div>
        ${ctx === "" ? `<div class="rctx"><span class="sk line" style="width:60%"></span></div>` : ctx ? `<div class="rctx">${ctx.map((l) => `<div class="${l.mark ? "mark" : ""}"><span>${l.n}</span>${esc(l.text)}</div>`).join("")}</div>` : ""}</div>`; }).join("")}` : ""}
    ${!tags.length && !xs.length ? `<p class="muted">The writer's own framing: this sentence cites no evidence.</p>` : ""}
  </div>`;
}
const qText = (n) => questionsOf(D.project)[n - 1]?.text || "";
function viewReport() {
  const secs = rk(null).filter((b) => b.kind === "section"), mode = S.omode === "outline" ? "outline" : "narrative";
  const nS = D.report.filter((b) => b.kind === "sentence").length, nC = D.report.filter((b) => b.kind === "sentence" && (b.cites || []).length).length;
  const by = D.agents.get(D.report[0]?.by);
  const head = `<div class="rhead"><div class="rmodes" role="tablist" aria-label="How to read the report">${[["narrative", "Narrative"], ["outline", "Outline"], ["codebook", "Codebook"]].map(([m, l]) => `<button role="tab" aria-selected="${S.omode === m}" class="${S.omode === m ? "on" : ""}" data-omode="${m}">${l}</button>`).join("")}</div>
    <span class="osub">${secs.length} sections · ${nS} sentences, ${nC} resting on evidence${by ? ` · written by ${esc(by.name || by.id)}` : ""}</span></div>`;
  const role = (b) => (b.role && b.role !== "finding" ? ` ${b.role}` : "");
  if (mode === "narrative") {
    const para = (pb) => {
      const ss = sentencesOf(pb.id), open = ss.find((x) => x.id === S.rsent);
      return `<p class="rp">${ss.map((x) => { const n = (x.cites || []).length; return `<span class="rs${role(x)}${S.rsent === x.id ? " on" : ""}" data-rsent="${esc(x.id)}" role="button" tabindex="0">${esc(x.text)}${n ? `<sup class="rc">${n}</sup>` : ""}</span>`; }).join(" ")}</p>${open ? `<div class="rtrace">${rEvidence(open)}</div>` : ""}`;
    };
    return head + `<article class="rnarr">${secs.map((sb) => `<section class="rsec"><h2>${esc(sb.text)}</h2>${(sb.answers || []).map((q) => `<div class="rans">Answers Q${q} · ${esc(qText(q))}</div>`).join("")}${rk(sb.id).filter((b) => b.kind === "paragraph").map(para).join("")}</section>`).join("")}</article>`;
  }
  const open = (id) => S.ropen.has(id) || !!S.q;
  const chev = (id) => `<button class="ochev ${open(id) ? "open" : ""}" data-rtog="${esc(id)}" aria-expanded="${open(id)}" aria-label="${open(id) ? "Close" : "Open"}">${icon("chevron-right")}</button>`;
  const sent = (x) => `<div class="routl rsn"><div class="rrow"><span class="rtype">sentence</span><span class="rtext${role(x)}">${hl(x.text)}</span>${chev(x.id)}</div>${open(x.id) ? `<div class="rkids">${rEvidence(x)}</div>` : ""}</div>`;
  const par = (pb, i) => { const ss = sentencesOf(pb.id); return `<div class="routl"><div class="rrow"><span class="rtype">paragraph</span><span class="rtext muted">${esc((ss[0]?.text || "").slice(0, 110))}${(ss[0]?.text || "").length > 110 ? "…" : ""}</span><span class="ocnt">${ss.length}</span>${chev(pb.id)}</div>${open(pb.id) ? `<div class="rkids">${ss.map(sent).join("")}</div>` : ""}</div>`; };
  const sec = (sb) => `<div class="routl rsecrow"><div class="rrow"><span class="rtype">section</span><span class="rtext"><b>${hl(sb.text)}</b>${(sb.answers || []).map((q) => ` <span class="rq">Q${q}</span>`).join("")}</span>${chev(sb.id)}</div>${open(sb.id) ? `<div class="rkids">${rk(sb.id).filter((b) => b.kind === "paragraph").map(par).join("")}</div>` : ""}</div>`;
  return head + `<div class="routline">${secs.map(sec).join("")}</div>`;
}
function viewOutline() {
  if (D.report?.length && S.omode !== "codebook") return viewReport();
  const focus = D.codes.has(S.ofocus) ? D.codes.get(S.ofocus) : null;
  const hitMemo = new Map();
  const ownOf = (c) => (D.byCode.get(c.id) || []).map((a) => [a, D.excerpts.get(a.excerpt)]).filter(([, x]) => x);
  const hit = (c) => { // does this tag, or anything inside it, match the search?
    if (!S.q) return true;
    if (hitMemo.has(c.id)) return hitMemo.get(c.id);
    const v = matches(c.label, c.def) || ownOf(c).some(([, x]) => matches(x.say, x.quote)) || (D.children.get(c.id) || []).some(hit);
    hitMemo.set(c.id, v); return v;
  };
  const isOpen = (id) => S.oprint || S.oopen.has(id) || !!S.q;
  const chev = (id, has, label) => has ? `<button class="ochev ${isOpen(id) ? "open" : ""}" data-otog="${esc(id)}" aria-expanded="${isOpen(id)}" aria-label="${isOpen(id) ? "Close" : "Open"} ${esc(label)}">${icon("chevron-right")}</button>` : `<span class="ochev none"></span>`;
  const xrow = (a, x) => {
    const src = D.sources.get(x.source);
    return `<div class="orow x ${S.sel === x.id ? "on" : ""}"><button class="odot" data-sel="${esc(x.id)}" aria-label="Details of this excerpt"></button>
      <div class="obody"><button class="otext" data-sel="${esc(x.id)}">${hl(x.say || x.quote)}</button>
      <div class="ometa">${S.quotes && x.quote && x.say ? `<q>${hl(x.quote)}</q>` : ""}${tagLine(x, a)}<span>${sourceLink(src, x.loc)}${a.primary === false ? " · also here" : ""}</span></div>${S.inl.has(x.id) ? excerptMore(x) : ""}</div>${chev("", false)}</div>`;
  };
  const rows = (c) => {
    if (!hit(c)) return "";
    const kids = (D.children.get(c.id) || []).filter(hit), own = ownOf(c).filter(([, x]) => !S.q || matches(x.say, x.quote) || matches(c.label, c.def));
    const ct = D.count.get(c.id), open = isOpen(c.id), has = kids.length + own.length > 0;
    const lim = S.oprint || S.omore.has(c.id) ? own.length : 20;
    return `<div class="onode" style="--hue:${D.hue.get(c.id) || "var(--accent)"}"><div class="orow ${S.sel === c.id ? "on" : ""}">
      <button class="odot" data-sel="${esc(c.id)}" aria-label="Open ${esc(c.label)}" title="Open this tag"></button>
      <div class="obody"><button class="otext" data-ofocus="${esc(c.id)}" title="Zoom into ${esc(c.label)}">${hl(c.label)}</button>
      <div class="ometa">${c.def ? `<span class="odef">${hl(c.def)}</span>` : ""}<span class="ocnt">${ct.n} excerpt${ct.n === 1 ? "" : "s"} · ${ct.s} source${ct.s === 1 ? "" : "s"}</span></div></div>
      ${chev(c.id, has, c.label)}</div>
      ${open && has ? `<div class="okids">${kids.map(rows).join("")}${own.slice(0, lim).map(([a, x]) => xrow(a, x)).join("")}${own.length > lim ? `<button class="more omore" data-omore="${esc(c.id)}">Show all ${own.length} excerpts</button>` : ""}</div>` : ""}</div>`;
  };
  const list = focus ? "" : D.roots.map(rows).join("");
  const level = focus ? pathOf(focus.id).length : 0;
  const ct = focus ? D.count.get(focus.id) : null;
  const crumbs = focus ? pathOf(focus.id).slice(0, -1) : [];
  const head = focus
    ? `<div class="ohead"><button class="icob oback" data-ofocus="${esc(focus.parent && D.codes.has(focus.parent) ? focus.parent : "")}" aria-label="Back to ${esc(crumbs.length ? crumbs[crumbs.length - 1].label : "the whole outline")}" title="Back">${icon("chevron-left")}</button>
        <div><div class="ocrumb"><button data-ofocus="">Outline</button>${crumbs.map((p) => ` › <button data-ofocus="${esc(p.id)}">${esc(p.label)}</button>`).join("")}</div>
        <h2 class="otitle">${esc(focus.label)}</h2><div class="osub">${esc(levelName(focus.id))} · level ${level} · ${ct.n} excerpts · ${ct.s} sources</div>
        ${focus.def ? `<p class="olede">${esc(focus.def)}</p>` : ""}</div></div>`
    : `${D.report?.length ? `<div class="rhead"><div class="rmodes" role="tablist">${[["narrative", "Narrative"], ["outline", "Outline"], ["codebook", "Codebook"]].map(([m, l]) => `<button role="tab" aria-selected="${S.omode === m}" class="${S.omode === m ? "on" : ""}" data-omode="${m}">${l}</button>`).join("")}</div></div>` : ""}<div class="ohead root"><div><div class="osub">Outline · ${D.roots.length} ${esc((D.project.levels?.[0] || "theme").toLowerCase())}${D.roots.length === 1 ? "" : "s"} · ${D.excerpts.size} excerpts</div></div></div>`;
  // when zoomed in, the focus row itself is the heading, so render only its contents
  const body = focus ? (() => { const kids = (D.children.get(focus.id) || []).filter(hit), own = ownOf(focus); const lim = S.oprint || S.omore.has(focus.id) ? own.length : 20;
    return kids.map(rows).join("") + own.slice(0, lim).map(([a, x]) => xrow(a, x)).join("") + (own.length > lim ? `<button class="more omore" data-omore="${esc(focus.id)}">Show all ${own.length} excerpts</button>` : ""); })() : list;
  return `<div class="tools">
    ${foldAllBtn(S.oopen, "oexpand", "ocollapse")}
    <button class="icob ${S.quotes ? "on" : ""}" data-act="quotestog" aria-pressed="${S.quotes}" title="${S.quotes ? "Hide" : "Show"} the quotes" aria-label="Show quotes">${icon("quote-left")}</button>
    <span class="grow"></span>
    <span class="seg"><button class="icob" data-act="print" title="Print the outline" aria-label="Print">${icon("print")}</button><button class="icob" data-act="md" title="Download as Markdown" aria-label="Download as Markdown">${icon("file-arrow-down")}</button></span></div>
    <div class="outliner">${head}<div class="olist" role="tree">${body || '<p class="muted">Nothing here matches.</p>'}</div></div>`;
}

function outlineMarkdown() {
  const out = [`# ${D.project.name}`, ""];
  const walk = (c, d) => {
    const ct = D.count.get(c.id);
    out.push(`${"#".repeat(Math.min(d + 2, 6))} ${c.label} · ${ct.n} (${ct.s})`, "");
    if (c.def) out.push(`*${c.def}*`, "");
    const own = D.byCode.get(c.id) || [];
    for (const a of own) { const x = D.excerpts.get(a.excerpt), src = D.sources.get(x.source); out.push(`- ${x.say || x.quote}${S.quotes && x.quote && x.say ? ` — "${x.quote}"` : ""}${src?.url ? ` ([${src.date || "source"}](${src.url}))` : ""}${a.primary === false ? " *(also)*" : ""}`); }
    if (own.length) out.push("");
    (D.children.get(c.id) || []).forEach((k) => walk(k, d + 1));
  };
  D.roots.forEach((r) => walk(r, 0));
  return out.join("\n");
}

/* flow: codes at one depth as a flowchart; link records as arrows, or co-occurrence if there are none */
const flowView = () => liveOf("view").find((v) => v.kind === "flow");
function flowGraph() {
  const depth = S.flowDepth ?? Math.min(flowView()?.depth ? flowView().depth - 1 : 1, D.maxDepth);
  const nodes = [...D.codes.values()].filter((c) => D.depth.get(c.id) === depth);
  const at = (id) => { const p = pathOf(id); return p[depth]?.id; };
  const edges = new Map();
  const useLinks = S.flowMode === "links" && D.links.length;
  if (useLinks) {
    for (const l of D.links) {
      const a = at(l.from), b = at(l.to);
      if (!a || !b || a === b) continue;
      const k = `${a}>${b}`;
      if (!edges.has(k)) edges.set(k, { a, b, rel: l.rel, ids: [l.id], directed: true });
      else edges.get(k).ids.push(l.id);
    }
  } else {
    const per = new Map(); // source -> nodes present
    for (const n of nodes) for (const x of D.count.get(n.id).set) { const s = D.excerpts.get(x).source; if (!per.has(s)) per.set(s, new Set()); per.get(s).add(n.id); }
    const w = new Map();
    for (const set of per.values()) { const arr = [...set].sort(); for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) { const k = `${arr[i]}>${arr[j]}`; w.set(k, (w.get(k) || 0) + 1); } }
    [...w.entries()].sort((p, q) => q[1] - p[1]).slice(0, Math.max(12, nodes.length * 1.5)).forEach(([k, v]) => { const [a, b] = k.split(">"); edges.set(k, { a, b, rel: `${v} shared sources`, w: v, ids: [], directed: false }); });
  }
  return { depth, nodes, edges: [...edges.values()], useLinks };
}
function layout(g) {
  const saved = flowView()?.layout || {};
  const pos = new Map(), W = 190, H = 54, CX = 250, CY = 78, lanes = [];
  if (S.flowLayout !== "layered" && g.depth > 0) { // one lane per top-level code, lanes wrapped into a grid that fits the box
    const by = new Map();
    for (const n of g.nodes) { const r = pathOf(n.id)[0].id; if (!by.has(r)) by.set(r, []); by.get(r).push(n); }
    const order = D.roots.filter((r) => by.has(r.id));
    const tall = Math.max(...order.map((r) => by.get(r.id).length)), laneH = tall * CY + 70;
    const box = $("#flowbox")?.getBoundingClientRect() || { width: 900, height: 600 };
    let cols = 1, best = 0;
    for (let c = 1; c <= order.length; c++) { const rows = Math.ceil(order.length / c), sc = Math.min(box.width / (c * CX + 40), box.height / (rows * laneH + 40)); if (sc > best) { best = sc; cols = c; } }
    order.forEach((r, i) => {
      const x = (i % cols) * CX, y0 = Math.floor(i / cols) * laneH;
      lanes.push({ id: r.id, x, y: y0 - CY / 2 - 12, label: r.label });
      by.get(r.id).sort((p, q) => (p.order ?? 0) - (q.order ?? 0)).forEach((n, j) => pos.set(n.id, [x, y0 + 20 + j * CY]));
    });
  } else if (g.useLinks) { // layered: longest path over a DAG (back edges ignored), then barycentre ordering
    const out = new Map(g.nodes.map((n) => [n.id, []])), back = new Set(), state = new Map();
    g.edges.forEach((e) => out.get(e.a)?.push(e));
    const dfs = (id) => { state.set(id, 1); for (const e of out.get(id) || []) { const s = state.get(e.b); if (s === 1) back.add(e); else if (!s) dfs(e.b); } state.set(id, 2); };
    g.nodes.forEach((n) => { if (!state.get(n.id)) dfs(n.id); });
    const rank = new Map(g.nodes.map((n) => [n.id, 0])), fwd = g.edges.filter((e) => !back.has(e));
    for (let i = 0; i < g.nodes.length; i++) { let ch = false; for (const e of fwd) if (rank.get(e.b) < rank.get(e.a) + 1) { rank.set(e.b, rank.get(e.a) + 1); ch = true; } if (!ch) break; }
    const linked = new Set(g.edges.flatMap((e) => [e.a, e.b])), maxR = Math.max(0, ...[...rank.values()]);
    g.nodes.forEach((n) => { if (!linked.has(n.id)) rank.set(n.id, maxR + 1); });
    const cols = new Map();
    g.nodes.forEach((n, i) => { const r = rank.get(n.id); if (!cols.has(r)) cols.set(r, []); cols.get(r).push({ id: n.id, y: i }); });
    const ys = new Map();
    [...cols.keys()].sort((a, b) => a - b).forEach((r) => {
      const col = cols.get(r);
      col.forEach((c) => { const pre = fwd.filter((e) => e.b === c.id && ys.has(e.a)).map((e) => ys.get(e.a)); if (pre.length) c.y = pre.reduce((s, v) => s + v, 0) / pre.length; });
      col.sort((a, b) => a.y - b.y).forEach((c, i) => { ys.set(c.id, i - (col.length - 1) / 2); pos.set(c.id, [r * CX, (i - (col.length - 1) / 2) * CY]); });
    });
  } else { // co-occurrence: a few steps of a simple force layout
    const n = g.nodes.length;
    g.nodes.forEach((nd, i) => pos.set(nd.id, [Math.cos((i / n) * 2 * Math.PI) * 320, Math.sin((i / n) * 2 * Math.PI) * 240]));
    const maxW = Math.max(1, ...g.edges.map((e) => e.w || 1));
    for (let it = 0; it < 220; it++) {
      const f = new Map(g.nodes.map((nd) => [nd.id, [0, 0]]));
      for (const a of g.nodes) for (const b of g.nodes) { if (a === b) continue; const [ax, ay] = pos.get(a.id), [bx, by] = pos.get(b.id); const dx = ax - bx, dy = ay - by, d2 = Math.max(400, dx * dx + dy * dy); const k = 60000 / d2; f.get(a.id)[0] += dx / Math.sqrt(d2) * k; f.get(a.id)[1] += dy / Math.sqrt(d2) * k * 1.4; }
      for (const e of g.edges) { const [ax, ay] = pos.get(e.a), [bx, by] = pos.get(e.b); const dx = bx - ax, dy = by - ay, d = Math.max(1, Math.hypot(dx, dy)); const k = (d - 230) * 0.02 * ((e.w || 1) / maxW + 0.3); f.get(e.a)[0] += dx / d * k; f.get(e.a)[1] += dy / d * k; f.get(e.b)[0] -= dx / d * k; f.get(e.b)[1] -= dy / d * k; }
      const t = 8 * (1 - it / 220) + 0.5;
      for (const nd of g.nodes) { const [fx, fy] = f.get(nd.id), m = Math.max(1, Math.hypot(fx, fy)), p = pos.get(nd.id); p[0] += fx / m * Math.min(m, t * 4); p[1] += fy / m * Math.min(m, t * 4); }
    }
  }
  const mode = S.flowLayout !== "layered" && g.depth > 0 ? "lanes" : "free";
  for (const [id, p] of Object.entries(saved[mode] || {})) if (pos.has(id) && Array.isArray(p)) pos.set(id, p.slice());
  return { pos, W, H, lanes, mode };
}
function wrap(label, max = 24) {
  const words = String(label).split(" "), lines = [""];
  for (const w of words) { if ((lines[lines.length - 1] + " " + w).trim().length > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim(); }
  if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].slice(0, max - 1) + "…"; }
  return lines;
}
function viewFlow() {
  const g = flowGraph();
  const levelOpts = Array.from({ length: D.maxDepth + 1 }, (_, d) => `<button data-depth="${d}" class="${d === g.depth ? "on" : ""}" title="${d === 0 ? "The top-level branches" : `The tags ${d} level${d > 1 ? "s" : ""} down, each merging what is below it`}">${esc(D.levels[d] || `Level ${d + 1}`)}</button>`).join("");
  return `<div class="tools"><span>Show</span><span class="seg">${levelOpts}</span>
    <span class="seg"><button data-mode="links" class="${g.useLinks ? "on" : ""}" ${D.links.length ? 'title="Arrows are the relations recorded between tags"' : "disabled title='This file has no link records'"}>Links</button><button data-mode="co" class="${g.useLinks ? "" : "on"}" title="Lines join tags whose evidence comes from the same sources">Shared sources</button></span>
    <span class="seg"><button data-layout="lanes" class="${S.flowLayout !== "layered" ? "on" : ""}" ${g.depth ? 'title="One column per top-level branch"' : 'disabled title="Lanes group tags by branch, so they need a level below the top"'}>Lanes</button><button data-layout="layered" class="${S.flowLayout === "layered" || !g.depth ? "on" : ""}" title="Arranged so arrows run from left to right">Layered</button></span>
    <span class="seg"><button data-act="labelstog" class="${S.flowLabels ? "on" : ""}" aria-pressed="${S.flowLabels}" title="Show every label, not only the ones with room">All labels</button></span>
    <button class="icob" data-act="relayout" title="Reset the layout" aria-label="Reset the layout">${icon("rotate-left")}</button>
    <span class="grow"></span><span>${g.nodes.length} nodes · ${g.edges.length} ${g.useLinks ? "links" : "pairs"}</span></div>
    <div class="flowbox" id="flowbox"></div>${S.flowPick && S.rec.get(S.flowPick) ? `<div class="inl flowpick"><div class="inlh"><span>${esc(S.rec.get(S.flowPick).type)}</span><button class="icob" data-inl="${esc(S.flowPick)}" title="Close" aria-label="Close">${icon("xmark")}</button></div>${detailBody(S.rec.get(S.flowPick), { head: true })}</div>` : ""}${flowExplain(g)}`;
}
// what the picture shows, in words, worked out from the current settings
function flowExplain(g) {
  const lvl = (D.levels[g.depth] || (g.depth ? `level ${g.depth + 1} tag` : "top-level branch")).toLowerCase();
  const linked = new Set(g.edges.flatMap((e) => [e.a, e.b])), alone = g.nodes.filter((n) => !linked.has(n.id)).length;
  const lanes = S.flowLayout !== "layered" && g.depth;
  const parts = [
    `<b>${g.nodes.length} boxes</b>, one per ${esc(lvl)}${g.depth ? ", each counting the excerpts placed on it or on any tag below it" : ", each counting every excerpt placed anywhere inside it"}.`,
    g.useLinks ? `<b>${g.edges.length} arrows</b> are the relations recorded between tags, named on the arrow (such as "leads to"). Links between deeper tags are drawn between the boxes that hold them. An arrow says someone, a person or a model, judged the relation; it is not measured.`
      : `<b>${g.edges.length} lines</b> join boxes whose excerpts come from the same sources; thicker means more sources in common. It shows what tends to come up together in one source, not that one leads to the other.`,
    alone ? `${alone} ${alone === 1 ? "box has" : "boxes have"} no ${g.useLinks ? "arrow" : "line"} and ${alone === 1 ? "stands" : "stand"} apart.` : "",
    lanes ? "Each column is one top-level branch, named at its top." : "Boxes are arranged in layers so arrows run from left to right.",
  ].filter(Boolean);
  return `<p class="hint flowhint">${parts.join(" ")} Drag a box to move it (the arrangement is saved as a view), drag the background to pan, scroll to zoom, and click a box to open it. ${icon("rotate-left")} puts everything back.</p>`;
}
function drawFlow() {
  const box = $("#flowbox"); if (!box) return;
  const g = flowGraph(), { pos, W, H, lanes, mode } = layout(g);
  const sel = S.sel && D.codes.has(S.sel) ? pathOf(S.sel)[g.depth]?.id : null;
  const near = new Set(sel ? [sel, ...g.edges.filter((e) => e.a === sel || e.b === sel).flatMap((e) => [e.a, e.b])] : []);
  const xs = [...pos.values()].map((p) => p[0]), ys = [...pos.values()].map((p) => p[1]).concat(lanes.map((l) => l.y));
  const key = `${g.depth}${S.flowMode}${mode}|${g.nodes.length}|${g.edges.length}|${Math.round(box.clientWidth / 40)}|${Math.round(box.clientHeight / 40)}`; // a new set of boxes or a resized window fits again
  const vb = S.flowVB && S.flowVBKey === key ? S.flowVB : [Math.min(...xs) - W / 2 - 20, Math.min(...ys) - 20, Math.max(...xs) - Math.min(...xs) + W + 40, Math.max(...ys) - Math.min(...ys) + H + 40];
  S.flowVB = vb; S.flowVBKey = key;
  const edge = (e) => {
    const [ax, ay] = pos.get(e.a), [bx, by] = pos.get(e.b);
    let x1 = ax + W / 2, y1 = ay, x2 = bx - W / 2 - 6, y2 = by;
    if (!e.directed || bx <= ax) { x1 = ax; y1 = ay + (by > ay ? H / 2 : -H / 2); x2 = bx; y2 = by + (by > ay ? -H / 2 - 6 : H / 2 + 6); if (Math.abs(by - ay) < H) { x1 = ax + (bx > ax ? W / 2 : -W / 2); y1 = ay; x2 = bx + (bx > ax ? -W / 2 - 6 : W / 2 + 6); y2 = by; } }
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const d = Math.abs(x2 - x1) > Math.abs(y2 - y1) ? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
    const on = sel && (e.a === sel || e.b === sel);
    return `<g class="fe ${on ? "on" : sel ? "dim" : ""}" data-link="${esc(e.ids[0] || "")}"><path d="${d}" ${e.directed ? 'marker-end="url(#arr)"' : ""} style="stroke-width:${e.w ? 1 + Math.min(4, e.w / 2) : ""}"/><text x="${mx}" y="${my - 4}" text-anchor="middle">${esc(e.rel || "")}</text></g>`;
  };
  const node = (n) => {
    const [x, y] = pos.get(n.id), ct = D.count.get(n.id), lines = wrap(n.label);
    return `<g class="fn ${n.id === sel ? "on" : sel && !near.has(n.id) ? "dim" : ""}" data-node="${esc(n.id)}" transform="translate(${x - W / 2},${y - H / 2})" style="--hue:${D.hue.get(n.id)}">
      <rect width="${W}" height="${H}" rx="10"/><rect class="band" width="4" height="${H - 16}" x="8" y="8" rx="2"/>
      ${lines.map((l, i) => `<text x="20" y="${H / 2 + (i - (lines.length - 1) / 2) * 15 + 4}">${esc(l)}</text>`).join("")}
      <text class="c" x="${W - 10}" y="${H - 9}" text-anchor="end">${ct.n}</text></g>`;
  };
  const laneSvg = lanes.map((l) => `<text class="lane" x="${l.x - W / 2}" y="${l.y}" style="--hue:${D.hue.get(l.id)}" data-sel="${esc(l.id)}">${esc(l.label.length > 34 ? l.label.slice(0, 33) + "…" : l.label)}</text>`).join("");
  const legend = g.depth > 0 && !lanes.length ? D.roots.map((r) => `<span class="chip" style="--hue:${D.hue.get(r.id)}"><span class="sw"></span>${esc(r.label)}</span>`).join("") : "";
  box.innerHTML = `<svg class="flow ${S.flowLabels ? "labels" : ""}" viewBox="${vb.join(" ")}" role="img" aria-label="Flowchart of ${esc(D.levels[g.depth] || "codes")}">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--ink3)"/></marker></defs>
    <g>${laneSvg}</g><g>${g.edges.map(edge).join("")}</g><g>${g.nodes.map(node).join("")}</g></svg><div class="legend">${legend}</div>`;
  const svg = $("svg.flow", box);
  const toSvg = (ev) => { const r = svg.getBoundingClientRect(), v = S.flowVB; const sc = Math.max(v[2] / r.width, v[3] / r.height); return [v[0] + (ev.clientX - r.left - (r.width - v[2] / sc) / 2) * sc, v[1] + (ev.clientY - r.top - (r.height - v[3] / sc) / 2) * sc, sc]; };
  let drag = null;
  svg.addEventListener("pointerdown", (ev) => {
    const n = ev.target.closest(".fn");
    const [sx, sy] = toSvg(ev);
    drag = n ? { id: n.dataset.node, sx, sy, p: pos.get(n.dataset.node).slice(), moved: false } : { pan: true, cx: ev.clientX, cy: ev.clientY, vb: S.flowVB.slice(), moved: false };
    svg.setPointerCapture(ev.pointerId); if (!n) svg.classList.add("panning");
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    if (drag.pan) { const r = svg.getBoundingClientRect(), sc = Math.max(drag.vb[2] / r.width, drag.vb[3] / r.height); const dx = (ev.clientX - drag.cx) * sc, dy = (ev.clientY - drag.cy) * sc; if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true; S.flowVB = [drag.vb[0] - dx, drag.vb[1] - dy, drag.vb[2], drag.vb[3]]; svg.setAttribute("viewBox", S.flowVB.join(" ")); return; }
    const [x, y] = toSvg(ev); const nx = drag.p[0] + x - drag.sx, ny = drag.p[1] + y - drag.sy;
    if (Math.abs(x - drag.sx) + Math.abs(y - drag.sy) > 3) drag.moved = true;
    if (drag.moved) { pos.set(drag.id, [nx, ny]); S.tmpLayout = Object.fromEntries([...pos.entries()].map(([k, v]) => [k, v.map(Math.round)])); svg.querySelector(`.fn[data-node="${CSS.escape(drag.id)}"]`).setAttribute("transform", `translate(${nx - W / 2},${ny - H / 2})`); }
  });
  svg.addEventListener("pointerup", (ev) => {
    svg.classList.remove("panning");
    const d = drag; drag = null; if (!d) return;
    if (d.pan) { if (!d.moved) { const e = ev.target.closest(".fe,.lane"); if (e?.dataset.link) { S.flowPick = S.flowPick === e.dataset.link ? null : e.dataset.link; render(); document.querySelector(".flowpick")?.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" }); } else if (e?.dataset.sel) goFocus(e.dataset.sel, e); } return; }
    if (!d.moved) return goFocus(d.id, svg.querySelector(`.fn[data-node="${CSS.escape(d.id)}"] rect`));
    const v = flowView();
    append({ type: "view", id: v?.id || "v:flow", kind: "flow", ...(v ? {} : { title: "Flow" }), depth: g.depth + 1, layout: { ...(v?.layout || {}), [mode]: S.tmpLayout }, why: "Arranged in viewer" });
  });
  svg.addEventListener("wheel", (ev) => {
    ev.preventDefault(); const [x, y] = toSvg(ev), k = ev.deltaY > 0 ? 1.12 : 1 / 1.12, v = S.flowVB;
    S.flowVB = [x - (x - v[0]) * k, y - (y - v[1]) * k, v[2] * k, v[3] * k]; svg.setAttribute("viewBox", S.flowVB.join(" "));
  }, { passive: false });
}

function viewSources() {
  const list = [...D.sources.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const xs = new Map();
  for (const x of D.excerpts.values()) { if (!xs.has(x.source)) xs.set(x.source, []); xs.get(x.source).push(x); }
  const shown = list.filter((s) => (!D.srcOk || D.srcOk.has(s.id)) && matches(s.title, s.note, ...(xs.get(s.id) || []).flatMap((x) => [x.say, x.quote])));
  return `<div class="tools"><button class="icob ${S.quotes ? "on" : ""}" data-act="quotestog" aria-pressed="${S.quotes}" title="${S.quotes ? "Hide" : "Show"} the quotes" aria-label="Show quotes">${icon("quote-left")}</button><span class="grow"></span><span>${shown.length} of ${list.length} sources</span></div>
    <div class="list">${shown.slice(0, S.srcPage).map((s) => `<div class="src"><div class="st ${S.inl.has(s.id) ? "on" : ""}" data-sel="${esc(s.id)}" aria-expanded="${S.inl.has(s.id)}"><b>${hl(s.title || s.id)}</b><span class="muted">${esc(s.date || "")} · ${(xs.get(s.id) || []).length} excerpts</span></div>${S.inl.has(s.id) ? `<div class="inl">${detailBody(s, { head: false, excerpts: false })}</div>` : ""}
      ${(xs.get(s.id) || []).sort((a, b) => (a.loc?.start ?? -1) - (b.loc?.start ?? -1)).map((x) => excerptCard(x)).join("")}</div>`).join("")}
    ${shown.length > S.srcPage ? `<button class="more" data-act="moresrc">Show more sources</button>` : ""}</div>`;
}

function summary(r, raw) {
  const keys = Object.keys(raw).filter((k) => !["type", "id", "by", "at", "why", "inputs"].includes(k));
  if (raw.status) return `${raw.status} ${S.rec.get(raw.id)?.label || ""}`.trim();
  if (r.type === "code") return `${r.label || ""}${keys.length && !keys.includes("label") ? ` — ${keys.join(", ")}` : ""}`;
  if (r.type === "excerpt") return r.say || r.quote || "";
  if (r.type === "assign") return `${D.excerpts.get(r.excerpt)?.say?.slice(0, 60) || r.excerpt} → ${S.rec.get(r.code)?.label || r.code}`;
  if (r.type === "link") return `${S.rec.get(r.from)?.label || r.from} ${r.rel} ${S.rec.get(r.to)?.label || r.to}`;
  if (r.type === "source") return r.title || r.url || "";
  if (r.type === "note") return r.text || "";
  return r.name || keys.join(", ");
}
function viewHistory() {
  const agents = [...new Set(S.lines.map((l) => l.r.by))];
  if (S.histAgent === "__conflicts") {
    const cs = S.conflicts || [];
    return `<div class="tools"><label class="chk">By <select id="histagent" class="sel"><option value="">everyone</option><option value="__conflicts" selected>conflicts (${cs.length})</option></select></label></div>
      <div class="list">${cs.map((c) => { const A = S.lines[c.a], B = S.lines[c.b]; return `<div class="hrow ${S.inl.has(c.id) ? "on" : ""}" data-inl="${esc(c.id)}"><span class="muted">${esc(shortTime(B.r.at))}</span><span class="ag">${c.open ? '<span class="flag">open</span>' : '<span class="muted">resolved</span>'}</span><span class="ty">${esc(S.rec.get(c.id)?.type || "")}</span><span class="hs">${esc(S.rec.get(c.id)?.label || c.id)} · ${esc(c.fields.join(", "))} · ${esc(D.agents.get(A.r.by)?.name || A.r.by)} vs ${esc(D.agents.get(B.r.by)?.name || B.r.by)}</span></div>${S.inl.has(c.id) && S.rec.get(c.id) ? `<div class="inl">${detailBody(S.rec.get(c.id))}</div>` : ""}`; }).join("") || '<p class="muted">No concurrent edits in this file.</p>'}</div>`;
  }
  const rows = [], seenInl = new Set();
  for (let i = S.lines.length - 1; i >= 0 && rows.length < S.histPage; i--) {
    const raw = S.lines[i].r;
    if (S.histAgent && raw.by !== S.histAgent) continue;
    const r = S.rec.get(raw.id) || raw;
    const s = summary(r, raw);
    if (!matches(s, raw.id, raw.why)) continue;
    const openHere = S.inl.has(raw.id) && !seenInl.has(raw.id); if (openHere) seenInl.add(raw.id); // opened under its newest line only
    rows.push(`<div class="hrow ${i >= S.saved ? "pending" : ""} ${openHere ? "on" : ""}" data-inl="${esc(raw.id)}"><span class="muted">${esc(shortTime(raw.at))}</span><span class="ag">${agentLabel(raw.by, true)}</span><span class="ty" title="${esc(TYPE_ABOUT[raw.type] || "")}">${esc(TYPE_WORDS[raw.type] || raw.type)}</span><span class="hs" title="${esc(raw.why || "")}">${esc(s)}${raw.why ? ` <span class="muted">· ${esc(raw.why)}</span>` : ""}</span></div>${openHere ? `<div class="inl">${detailBody(r)}</div>` : ""}`);
  }
  return `<section class="hnow" id="histnow" hidden aria-live="polite"><div class="hnh"></div><div class="hnl fade-y"></div></section>
    <div class="tools"><label class="chk">By <select id="histagent" class="sel"><option value="">everyone</option><option value="__conflicts">conflicts (${(S.conflicts || []).length})</option>${agents.map((a) => `<option value="${esc(a)}" ${S.histAgent === a ? "selected" : ""}>${esc(D.agents.get(a)?.name || a)} (${S.lines.filter((l) => l.r.by === a).length})</option>`).join("")}</select></label>
    <span class="grow"></span><span>${S.lines.length} lines · ${S.lines.length - S.saved} unsaved</span></div>
    <div class="list">${rows.join("")}${rows.length >= S.histPage ? `<button class="more" data-act="morehist">Show more</button>` : ""}</div>`;
}

const SETTINGS = [
  { id: "engines", label: "Engines", icon: "microchip" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "you", label: "You", icon: "user" },
  { id: "about", label: "About", icon: "circle-info" },
];
function viewSettings() {
  const sub = (location.hash.replace(/^#\/?/, "").split("/")[1]) || "appearance";
  const page = SETTINGS.find((p) => p.id === sub) || SETTINGS[0];
  const cur = document.documentElement.dataset.theme;
  const h = (p, lede) => `<h2>${icon(p.icon)}<span class="t">${esc(p.label)}</span></h2><p class="lede">${lede}</p>`;
  let body;
  if (page.id === "engines") body = `<h2>${icon("microchip")}<span class="t">Engines</span></h2><div id="engines-page">${enginesPage()}</div>`;
  else if (page.id === "appearance") {
    THEMES.forEach((t) => loadFont(t.id, t.fonts));  // so each preview is drawn in its own faces
    const pals = themeOf(cur).palettes || [], curPal = paletteOf(cur);
    body = h(page, `${THEMES.length} themes, one layout. Each preview is drawn in its own theme, and the choice is shared with the documentation.`) +
      (pals.length > 1 ? `<h3 class="seth">Palette <small>${esc(themeOf(cur).name)}</small></h3><div class="pals" role="radiogroup" aria-label="Palette">${pals.map(([id, name]) =>
        `<button class="pal ${id === curPal ? "on" : ""}" role="radio" aria-checked="${id === curPal}" data-pal-pick="${id}" title="${esc(name)}"><span class="pal-dot" data-theme="${cur}"${id ? ` data-palette="${id}"` : ""} aria-hidden="true"><i></i><i></i><i></i></span><small>${esc(name)}</small></button>`).join("")}</div>` : "") +
      `<h3 class="seth">Theme</h3><div class="themes" role="radiogroup" aria-label="Theme">${THEMES.map((t) => { const p = t.id === cur ? curPal : paletteOf(t.id); return `<button class="th ${t.id === cur ? "on" : ""}" role="radio" aria-checked="${t.id === cur}" data-theme-pick="${t.id}"><div class="prev" data-theme="${t.id}"${p ? ` data-palette="${p}"` : ""} aria-hidden="true"><div class="ps"><i class="a"></i><i></i><i></i></div><div class="pm"><b class="pt">Aa</b><i></i><i style="width:70%"></i><i class="a" style="width:25%"></i></div></div><div class="tmeta">${icon(t.mode === "dark" ? "moon" : "sun")}<b>${esc(t.name)}</b>${t.id === cur ? `<span class="chk">${icon("check")}</span>` : ""}</div><small>${esc(t.about)}</small></button>`; }).join("")}</div>`;
  }
  else if (page.id === "you") body = h(page, "Your edits are appended as lines under this name, so the file records who changed what.") +
    `<label class="field">Your name<input id="myname" value="${esc(store.get("name", "me"))}" autocomplete="name"></label><p class="muted">Lines you write are signed <span class="mono">${esc(me())}</span>.</p>`;
  else body = h(page, "Thematic stores a thematic analysis as one append-only file of JSON lines.") +
    `<dl class="about"><dt>Format</dt><dd>Thematic 0.1 (draft)</dd><dt>File</dt><dd>${esc(S.file || "none open")}</dd><dt>Lines</dt><dd>${S.lines.length}</dd><dt>Theme</dt><dd>${esc(THEMES.find((t) => t.id === cur)?.name || "")}</dd></dl>
    <p>Every line says who wrote it, when and from what. Later lines merge into earlier ones, so the file is its own history, and every view here is computed from it.</p>`;
  return `<div class="set"><nav class="sub" aria-label="Settings pages">${SETTINGS.map((p) => `<a href="#/settings/${p.id}" class="${p === page ? "on" : ""}"><span class="ic">${icon(p.icon)}</span><span class="label">${esc(p.label)}</span></a>`).join("")}</nav><section class="page">${body}</section></div>`;
}

// while a file loads, each view shows a skeleton shaped like what will arrive
function viewSkeleton(route) {
  const line = (w, ml = 0, cls = "line") => `<span class="sk ${cls}" style="width:${w}px;margin-left:${ml}px"></span>`;
  if (route === "flow") return `<div class="skflow">${[0, 1, 2].map(() => `<div>${line(120, 0, "title")}${[0, 1, 2, 3].map(() => `<span class="sk card"></span>`).join("")}</div>`).join("")}</div>`;
  if (route === "outline") return `<div class="skrows outl">${[[200, 0], [320, 26], [260, 26], [180, 52], [300, 52], [220, 0], [280, 26]].map(([w, ml]) => `<div style="margin-left:${ml}px"><span class="sk dot"></span>${line(w)}</div>`).join("")}</div>`;
  if (route === "sources" || route === "history") return `<div class="skrows cards">${[0, 1, 2, 3].map(() => `<div>${line(260, 0, "title")}${line(420)}${line(340)}</div>`).join("")}</div>`;
  return `<div class="skrows tree">${[[240, 0], [180, 22], [210, 22], [160, 22], [230, 0], [190, 22], [150, 44]].map(([w, ml]) => `<div style="margin-left:${ml}px">${line(w)}<span class="grow"></span><span class="sk line" style="width:54px"></span></div>`).join("")}</div>`;
}

/* ---------- New: start a study ----------
   The whole page is two lines to write, what it is about and what you want to know, and one word to send. Either may
   be left empty. Sending queues the study (data/queue/ through the local server, or this browser when there is none)
   for an agent such as Codex or Claude to take; drafts are kept as they are typed. */
S.queue = null;
async function loadQueue() {
  try { S.queue = E.server ? await engApi("queue") : JSON.parse(store.get("queue", "[]")); } catch { S.queue = JSON.parse(store.get("queue", "[]")); }
  if (S.route === "new") renderBody();
}
function viewNew() {
  if (S.queue === null) loadQueue();
  const sent = S.newSent, q = S.queue || [];
  const ask = "Take the next study in data/queue/ and carry out its thematic analysis: search for sources, code each one blind, build the tree, and write the Thematic file.";
  return `<section class="newp">
    <div class="newc">
      <textarea id="ntopic" class="nin ntopic" rows="1" placeholder="What is it about?" aria-label="Topic" spellcheck="true">${esc(store.get("new.topic", ""))}</textarea>
      <textarea id="nqs" class="nin nqs" rows="2" placeholder="What do you want to know? One question a line." aria-label="Questions" spellcheck="true">${esc(store.get("new.questions", ""))}</textarea>
      <button class="ngo" data-act="newgo">Queue study ${icon("arrow-right")}</button>
      ${sent ? `<p class="nsent">Queued${sent.topic ? `: <b>${esc(sent.topic)}</b>` : ""}${sent.local ? " in this browser" : ""}. Now ask your agent to take it, for example in Codex or Claude:</p><p class="nask"><span>${esc(ask)}</span><button class="icob" data-act="copyask" title="Copy" aria-label="Copy the request">${icon("file-lines")}</button></p>` : ""}
    </div>
    ${q.length ? `<div class="nqueue"><small>Queue</small>${q.slice(0, 6).map((x) => `<div><i class="${esc(x.status)}"></i><b>${esc(x.topic || (x.questions || [])[0] || "Untitled")}</b><span>${esc(x.status)} · ${esc(shortTime(x.asked))}</span></div>`).join("")}</div>` : ""}
    <p class="nhint">Queuing does not start a model. To browse a study, <button class="btn" data-act="open">choose a file</button> or drop a <span class="mono">.thematic.jsonl</span> file here.</p>
  </section>`;
}
async function newGo() {
  const topic = $("#ntopic")?.value.trim() || "", questions = $("#nqs")?.value.trim() || "";
  if (!topic && !questions) { $("#ntopic")?.focus(); return toast("Write what it is about, or a question, first"); }
  let item;
  try {
    if (E.server) item = await engApi("queue", { topic, questions, by: me() });
    else { item = { id: rid("q"), topic, questions: questions.split("\n").map((x) => x.trim()).filter(Boolean), asked: nowISO(), status: "queued", local: true };
      store.set("queue", JSON.stringify([item, ...JSON.parse(store.get("queue", "[]"))])); }
  } catch (er) { return toast(er.message); }
  store.set("new.topic", ""); store.set("new.questions", "");
  S.newSent = item; S.queue = null; renderBody(); toast("Queued");
}
const growNew = (el) => { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; };
document.addEventListener("input", (e) => {
  if (e.target.id === "ntopic" || e.target.id === "nqs") { store.set(e.target.id === "ntopic" ? "new.topic" : "new.questions", e.target.value); growNew(e.target); }
});

function viewStart() {
  if (S.loading) return viewSkeleton(S.route);
  return `<div class="drop"><div class="box">${icon("upload").replace("<svg", '<svg class="big"')}<h2>Open a Thematic file</h2>
    <p>Drop a <span class="mono">.thematic.jsonl</span> file or a ZIP that contains one. Opening a study does not upload it or run a model.</p>
    <div class="open-actions"><button class="btn primary" data-act="open">${icon("folder-open")}<span class="t">Choose a file</span></button><button class="btn" data-act="demo">${icon("eye")}<span class="t">Open the demo</span></button><button class="btn" data-act="demo-recipes">${icon("book")}<span class="t">Recipe studies</span></button></div>
    <p class="open-note">Home Cooks is fictional. Recipe Studies shows aggregate findings from real studies. To start from raw files, import them with the command-line tool first.</p></div></div>`;
}

/* ---------- what a record says, shown in place ---------- */
function provenance(id) {
  const vers = (S.hist.get(id) || []).map((i) => [i, S.lines[i].r]);
  const first = vers[0]?.[1];
  if (!first) return "";
  const inputs = [...new Set(vers.flatMap(([, r]) => r.inputs || []))];
  return `<h3 title="Who made this, when, and from what. Nothing in the file is ever erased, so every change is here.">${icon("clock-rotate-left")}Where this came from</h3>
    <dl class="kv"><dt>Made by</dt><dd>${agentLabel(first.by)}</dd><dt>When</dt><dd>${esc(shortTime(first.at))}</dd>
    ${first.why ? `<dt>Why</dt><dd>${esc(first.why)}</dd>` : ""}${inputs.length ? `<dt title="The records it was made from">Based on</dt><dd>${inputs.slice(0, 8).map(chipFor).join(" ")}${inputs.length > 8 ? ` <span class="muted">+${inputs.length - 8}</span>` : ""}</dd>` : ""}
    ${(() => { const a = S.rec.get(first.by); return a?.prompt ? `<dt title="The prompt: the written instructions the model was given">Instructions</dt><dd><span class="mono">${esc(a.prompt.path || "")}</span> <span class="muted mono" title="A fingerprint of the exact instructions. If the file changes, the fingerprint changes, so this says which version was used.">${esc((a.prompt.sha256 || "").slice(0, 10))}</span></dd>` : ""; })()}</dl>
    ${vers.length > 1 ? `<h3 title="Every line that made or changed it, newest first">Changed ${vers.length - 1} time${vers.length > 2 ? "s" : ""} since it was made</h3>${vers.slice().reverse().map(([i, r], k, all) => `<div class="ver"><span class="n" title="${i >= S.saved ? "Not saved to the file yet" : `Line ${i + 1} of the file`}">${i >= S.saved ? "unsaved" : k === all.length - 1 ? "made" : "changed"}</span><span>${agentLabel(r.by)} <span class="muted">${esc(shortTime(r.at))} · ${k === all.length - 1 ? "made it" : esc(fieldWords(Object.keys(r).filter((k) => !["type", "id", "by", "at", "why", "inputs", "base"].includes(k))) || "changed it")}</span></span>${r.why ? `<span class="why">${esc(r.why)}</span>` : ""}</div>`).join("")}` : ""}`;
}
// what a record says, what supports it and who made it, shown in place under whatever was clicked
function detailBody(r, { head = false, excerpts = true } = {}) {
  if (!r) return "";
  const notes = D.notes.filter((n) => n.on === r.id).map((n) => `<div class="card">${esc(n.text)}<div class="meta">${agentLabel(n.by)}</div></div>`).join("");
  let body = "";
  if (r.type === "code") { // a tag has its own page; in place it shows a summary and the way there
    const ct = D.count.get(r.id) || { n: 0, s: 0 };
    body = `<div class="path">${pathOf(r.id).slice(0, -1).map((p) => `<span>${esc(p.label)}</span><span>›</span>`).join("")}</div>${head ? `<h4>${esc(r.label)}</h4>` : ""}${r.def ? `<p class="muted">${esc(r.def)}</p>` : ""}
      <p class="muted">${ct.n} excerpts · ${ct.s} sources</p><button class="more" data-sel="${esc(r.id)}">${icon("arrow-up-right-from-square")}Open this tag</button>${notes ? `<h3>${icon("note-sticky")}Notes</h3>${notes}` : ""}`;
  } else if (r.type === "excerpt") {
    const src = D.sources.get(r.source) || S.rec.get(r.source);
    const at = r.attrs || {};
    body = `${head ? `<h4>${esc(r.say || r.quote)}</h4>` : ""}
      ${r.quote ? `<span class="quote">“${esc(r.quote)}”</span><div class="card meta">${r.check === "ok" ? `${icon("check")} quote found in the source` : `<span class="flag">${icon("triangle-exclamation")} quote ${esc(r.check || "unchecked")}</span>`}</div>` : ""}
      <h3>${icon("file-lines")}Source</h3>${chipFor(r.source)}<div class="card meta">${icon("crosshairs")}${sourceLink(src, r.loc)}${src?.file?.sha256 ? `<span class="mono" title="SHA-256 of the file these positions refer to">${esc(src.file.sha256.slice(0, 10))}</span>` : ""}</div>${preview(src, r.loc)}
      <h3>${icon("sitemap")}Coded as</h3>${(D.byExcerpt.get(r.id) || []).map((a) => `<div class="card">${chipFor(a.code)} <span class="muted">${a.primary === false ? "also here" : "main tag"}${a.fit ? (a.fit === "loose" ? " · loose fit" : " · fits well") : ""}</span><div class="meta">${agentLabel(a.by)}${a.note ? " · " + esc(a.note) : ""}</div></div>`).join("") || '<p class="muted">Not coded. Drag it onto a tag.</p>'}
      ${Object.keys(at).length ? `<h3>Details</h3><dl class="kv">${Object.entries(at).map(([k, v]) => `<dt>${esc(k.replace(/_/g, " "))}</dt><dd>${esc(Array.isArray(v) ? v.join(", ") : v)}</dd>`).join("")}</dl>` : ""}
      ${notes ? `<h3>Notes</h3>${notes}` : ""}`;
  } else if (r.type === "source") {
    const xs = [...D.excerpts.values()].filter((x) => x.source === r.id);
    body = `${head ? `<h4>${esc(r.title || r.id)}</h4>` : ""}<div class="card meta">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${icon("arrow-up-right-from-square")} open source</a>` : ""}<span>${esc(r.date || "")}</span><span>${esc(r.kind || "")}</span></div>
      ${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}
      ${r.file ? `<h3>File</h3><dl class="kv">${[["path", "Where"], ["url", "Link"], ["mime", "Type"], ["bytes", "Size"], ["pages", "Pages"], ["width", "Width"], ["height", "Height"], ["duration", "Length"]].filter(([k]) => r.file[k] != null).map(([k, w]) => `<dt>${w}</dt><dd>${esc(k === "bytes" ? (r.file.bytes > 1048576 ? `${(r.file.bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(r.file.bytes / 1024))} KB`) : k === "duration" ? fmt({ kind: "duration" }, r.file.duration) : r.file[k])}</dd>`).join("")}${r.file.sha256 ? `<dt title="A fingerprint of the file's exact contents. If the file changes, positions in it may no longer match, and the viewer says so.">Fingerprint</dt><dd class="mono" title="${esc(r.file.sha256)}">${esc(r.file.sha256.slice(0, 12))}…</dd>` : ""}</dl>${fileUrl(r) ? `<a href="${esc(fileUrl(r))}" target="_blank" rel="noopener">${icon("arrow-up-right-from-square")} open the file</a>` : ""}` : ""}
      ${r.attrs ? `<h3 title="Facts recorded about this source">Variables</h3><dl class="kv">${Object.entries(r.attrs).map(([k, v]) => { const p = (D.params || []).find((q) => q.key === `attrs.${k}` && q.of === "source"); return `<dt title="${esc(p?.about || "")}">${esc(p?.label || k.replace(/_/g, " "))}</dt><dd>${esc(p ? fmt(p, numOf(p, v)) || v : v)}</dd>`; }).join("")}</dl>` : ""}
      ${excerpts ? `<h3>${icon("quote-left")}Excerpts · ${xs.length}</h3>${xs.map((x) => excerptCard(x)).join("")}` : ""}`;
  } else if (r.type === "agent") {
    const n = S.lines.filter((l) => l.r.by === r.id).length;
    body = `${head ? `<h4>${esc(r.name || r.id)}</h4>` : ""}<dl class="kv"><dt>Kind</dt><dd>${esc(r.kind)}</dd>${r.model ? `<dt>Model</dt><dd>${esc(r.model)}</dd>` : ""}${r.effort ? `<dt>Effort</dt><dd>${esc(r.effort)}</dd>` : ""}${r.tool ? `<dt>Tool</dt><dd>${esc(r.tool)}</dd>` : ""}${r.prompt ? `<dt>Prompt</dt><dd class="mono">${esc(r.prompt.path || "")}<br>${esc(r.prompt.sha256 || "")}</dd>` : ""}<dt>Lines</dt><dd>${n}</dd></dl>`;
  } else if (r.type === "link") {
    body = `<h4>${chipFor(r.from)} <span class="muted">${esc(r.rel)}</span> ${chipFor(r.to)}</h4><p>${esc(r.why || "")}</p>${(r.inputs || []).length ? `<h3>Evidence</h3>${r.inputs.map((x) => D.excerpts.get(x) ? excerptCard(D.excerpts.get(x)) : chipFor(x)).join("")}` : ""}`;
  } else {
    body = `<pre class="mono" style="white-space:pre-wrap">${esc(JSON.stringify(r, null, 1))}</pre>`;
  }
  const cf = conflictCards(r);
  return cf + body + provenance(r.id);
}
// edits made at the same time to the same record, side by side, each with a button to keep it
function conflictCards(r) {
  return (S.conflicts || []).filter((c) => c.id === r.id && c.open).map((c, i) => {
    const A = S.lines[c.a], B = S.lines[c.b], show = (L) => c.fields.map((f) => `<b>${esc(f)}</b>: ${esc(typeof L.r[f] === "object" ? JSON.stringify(L.r[f]) : L.r[f])}`).join("<br>");
    return `<div class="conflict"><div class="ch">${icon("triangle-exclamation")}Edited at the same time by ${esc(D.agents.get(A.r.by)?.name || A.r.by)} and ${esc(D.agents.get(B.r.by)?.name || B.r.by)}</div>
      <div class="cv"><div>${agentLabel(A.r.by, true)}<div>${show(A)}</div><button class="btn" data-resolve="${S.conflicts.indexOf(c)}|a">${icon("check")}<span class="t">Keep this</span></button></div>
      <div>${agentLabel(B.r.by, true)}<div>${show(B)}</div><button class="btn" data-resolve="${S.conflicts.indexOf(c)}|b">${icon("check")}<span class="t">Keep this</span></button></div></div></div>`;
  }).join("");
}

/* ---------- render ---------- */
/* opening things: a tag opens its own page (its name morphs into the heading); anything else opens in place, under
   where it was clicked, and closes again with a second click or Escape */
function select(id, fromEl) {
  const r = S.rec.get(id); if (!r) return;
  S.sel = id;
  if (r.type === "code") return goFocus(id, fromEl);
  toggleInline(id);
}
// open a record from a link: a tag on its page; an excerpt open in place on its tag's page (or where it is shown)
function openAt(id) {
  const r = S.rec.get(id); if (!r) return;
  S.sel = id;
  if (r.type === "code") return goFocus(id);
  S.inl.add(id);
  const code = r.type === "excerpt" ? (D.byExcerpt.get(id) || [])[0]?.code : null;
  if (S.route === "tree" && code && D.codes.has(code)) return goFocus(code);
  renderBody();
}
function toggleInline(id) {
  S.inl.has(id) ? S.inl.delete(id) : S.inl.add(id);
  S.sel = S.inl.has(id) ? id : null;
  renderBody();
}
function render() {
  const route = (location.hash.replace(/^#\/?/, "") || "tree").split("/")[0];
  S.route = route;
  const fid = route === "tree" ? decodeURIComponent((location.hash.split("/")[2] || "")) : "";
  S.tfocus = fid && D.codes?.has(fid) ? fid : null;
  $("#nav").innerHTML = NAV.map((n) => {
    const label = n.route === "outline" && D.report?.length ? "Report" : n.label;
    return `<a href="#/${n.route}" class="${route === n.route ? "on" : ""}" title="${label}"><span class="ic">${icon(n.icon)}</span><span class="label">${label}</span></a>`;
  }).join("");
  $("#settings").className = route === "settings" ? "on" : ""; $("#settings").title = "Settings"; $("#settings").setAttribute("aria-label", "Settings");
  $("#settings").innerHTML = `<span class="ic">${icon("gear")}</span><span class="label">Settings</span>`;
  const unsaved = S.lines.length - S.saved;
  const openC = (S.conflicts || []).filter((c) => c.open).length;
  $("#status").innerHTML = S.lines.length ? `<span class="ic"><i class="dot ${openC || unsaved ? "warn" : "ok"}"></i></span><span class="label">${unsaved ? `<b>${unsaved}</b> unsaved` : "saved"}${openC ? ` · <a href="#/history" data-act="conflicts"><b>${openC}</b> conflict${openC > 1 ? "s" : ""}</a>` : ""}</span>` : "";
  const title = route === "settings" ? "Settings" : S.lines.length ? D.project.name : "Thematic";
  const nf = S.lines.length && D.params?.length ? activeFilters().length : 0, findable = S.lines.length && route !== "settings" && route !== "live";
  // two groups: finding things in this file, and the file itself
  const head = `<div class="head"><h1 title="${esc(title)}">${esc(title)}</h1><div class="acts">
    ${findable ? `<div class="grp find"><label class="search">${icon("magnifying-glass")}<input id="q" type="search" placeholder="Search" value="${esc(S.q)}" aria-label="Search this view">
      ${D.params.length ? `<button class="icob infilter ${S.showFilters || nf ? "on" : ""}" data-act="filters" aria-expanded="${S.showFilters}" aria-pressed="${S.showFilters}" title="Filters${nf ? ` · ${nf} active` : ""}" aria-label="Filters">${icon("filter")}${nf ? `<b class="cnt">${nf}</b>` : ""}</button>` : ""}</label></div>` : ""}
    <div class="grp file"><span class="file" title="${esc(S.file || "")}">${esc(S.file || "")}</span>
      <button class="icob" data-act="open" title="Open a file" aria-label="Open a file">${icon("folder-open")}</button>
      ${S.lines.length ? `<button class="icob" data-act="undo" title="Undo (⌘Z)" aria-label="Undo" ${unsaved ? "" : "disabled"}>${icon("rotate-left")}</button>
      <button class="icob save ${unsaved ? "on" : ""}" data-act="save" title="${unsaved ? `Save ${unsaved} new line${unsaved > 1 ? "s" : ""} (⌘S)` : "Saved"}" aria-label="Save">${icon("floppy-disk")}${unsaved ? `<b class="cnt">${unsaved}</b>` : ""}</button>` : ""}</div></div></div>`;
  const focusQ = document.activeElement?.id === "q", caret = focusQ ? document.activeElement.selectionStart : 0;
  const withFilters = S.lines.length && route !== "settings" && route !== "live";
  if (route === "new") { $("#main").innerHTML = `<div id="view" class="newview"></div>`; return renderBody(); }
  $("#main").innerHTML = head + `<div id="fpanel">${withFilters ? viewFilters() : ""}</div><div id="view"></div>`;
  if (focusQ) { const q = $("#q"); q.focus(); q.setSelectionRange(caret, caret); }
  renderBody();
}
function renderBody() {
  const route = S.route;
  let body;
  if (route !== "live") liveStop();
  if (route === "settings") body = viewSettings();
  else if (route === "live") body = viewLive();
  else if (route === "new") body = viewNew(); // a new study needs no file open
  else if (S.loading) body = viewSkeleton(route);
  else if (!S.lines.length) body = viewStart();
  else body = { tree: viewTree, outline: viewOutline, flow: viewFlow, sources: viewSources, history: viewHistory }[route]?.() ?? viewTree();
  if (route === "live" && document.getElementById("live")) return; // the live view updates itself
  $("#view").innerHTML = body;
  if (S.shownRoute !== route) { S.shownRoute = route; const v = $("#view"); v.classList.add("enter"); setTimeout(() => v.classList.remove("enter"), 400); } // only a change of view animates
  if (route === "live") { liveStart(); engRefresh(); return; }
  if (route === "settings") engRefresh();
  if (route === "new") { document.querySelectorAll(".nin").forEach(growNew); if (!S.newSent) $("#ntopic")?.focus(); }
  if (route === "flow" && S.lines.length) drawFlow();
  if (route === "history" && S.lines.length) historyNowStart(); // a running step's answers, as they come
}

/* ---------- events ---------- */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tedit],[data-inl],[data-tfocus],[data-oq],[data-otog],[data-ofocus],[data-omore],[data-resolve],[data-act],[data-cat],[data-fview],[data-freset],[data-sel],[data-tog],[data-add],[data-del],[data-depth],[data-mode],[data-layout],[data-agent],[data-theme-pick],[data-pal-pick],[data-omode],[data-rsent],[data-rtog],[data-ofocus-tree]");
  if (!t) return;
  if (t.dataset.tedit) { e.stopPropagation(); S.sel = t.dataset.tedit; goFocus(t.dataset.tedit, t.closest(".trow")?.querySelector(".tl")); return setTimeout(() => tagEdit(true), 30); }
  if (t.dataset.inl) { if (S.flowPick === t.dataset.inl) { S.flowPick = null; return render(); } return toggleInline(t.dataset.inl); }
  if (t.dataset.tfocus !== undefined) return goFocus(t.dataset.tfocus || null, document.querySelector(".ttitle"));
  if (t.dataset.oq !== undefined) { S.q = t.dataset.oq; return render(); }
  if (t.dataset.otog !== undefined) { const id = t.dataset.otog; S.oopen.has(id) ? S.oopen.delete(id) : S.oopen.add(id); store.set("oopen", JSON.stringify([...S.oopen])); return renderBody(); }
  if (t.dataset.ofocus !== undefined) { S.ofocus = t.dataset.ofocus; if (S.ofocus) S.oopen.add(S.ofocus); window.scrollTo(0, 0); return renderBody(); }
  if (t.dataset.omore !== undefined) { S.omore.add(t.dataset.omore); return renderBody(); }
  if (t.dataset.resolve) { const [i, k] = t.dataset.resolve.split("|"); return resolveConflict(S.conflicts[+i], k); }
  if (t.dataset.cat) { const [pid, ...rest] = t.dataset.cat.split("|"), v = rest.join("|"); const f = (S.filters[pid] ??= {}); const vals = new Set(f.vals || []); vals.has(v) ? vals.delete(v) : vals.add(v); f.vals = [...vals]; fold(); return render(); }
  if (t.dataset.freset) { delete S.filters[t.dataset.freset]; fold(); return render(); }
  if (t.dataset.fview) { const v = S.rec.get(t.dataset.fview); S.filters = filtersFromRecord(v.filter || {}); fold(); if (v.kind && v.kind !== S.route && NAV.some((n) => n.route === v.kind)) location.hash = `#/${v.kind}`; return render(); }
  if (t.dataset.tog !== undefined) { const id = t.dataset.tog; S.open.has(id) ? S.open.delete(id) : S.open.add(id); store.set("open", JSON.stringify([...S.open])); e.stopPropagation(); return render(); }
  if (t.dataset.add !== undefined) { e.stopPropagation(); return addChild(t.dataset.add || null, t); }
  if (t.dataset.del !== undefined) { e.stopPropagation(); return retireCode(t.dataset.del); }
  if (t.dataset.depth !== undefined && t.closest(".tools")) { S.flowDepth = +t.dataset.depth; S.flowVB = null; return render(); }
  if (t.dataset.layout) { S.flowLayout = t.dataset.layout; S.flowVB = null; return render(); }
  if (t.dataset.mode) { S.flowMode = t.dataset.mode; S.flowVB = null; return render(); }
  if (t.dataset.agent !== undefined) { S.histAgent = t.dataset.agent || null; return render(); }
  if (t.dataset.omode) { S.omode = t.dataset.omode; store.set("omode", S.omode); return renderBody(); }
  if (t.dataset.rsent) { S.rsent = S.rsent === t.dataset.rsent ? null : t.dataset.rsent; return renderBody(); }
  if (t.dataset.rtog) { S.ropen.has(t.dataset.rtog) ? S.ropen.delete(t.dataset.rtog) : S.ropen.add(t.dataset.rtog); return renderBody(); }
  if (t.dataset.ofocusTree) { location.hash = `#/tree/${encodeURIComponent(t.dataset.ofocusTree)}`; return; }
  if (t.dataset.themePick) { store.set("theme", t.dataset.themePick); applyTheme(t.dataset.themePick); return render(); }
  if (t.dataset.palPick !== undefined) { const id = document.documentElement.dataset.theme; store.set(`palette.${id}`, t.dataset.palPick); applyTheme(id); return render(); }
  if (t.dataset.sel) return select(t.dataset.sel, t);
  const row = e.target.closest(".trow");
  if (row && !t.dataset.act && S.route === "tree") { S.sel = row.dataset.id; return goFocus(row.dataset.id, row.querySelector(".tl")); }
  if (row && !t.dataset.act) return select(row.dataset.id, row.querySelector(".tl"));
  switch (t.dataset.act) {
    case "open": return openFile();
    case "newgo": return newGo();
    case "copyask": { const t = document.querySelector(".nask span")?.textContent || ""; navigator.clipboard?.writeText(t).then(() => toast("Copied")); return; }
    case "save": return save();
    case "demo": {
      const name = "home-cooks.thematic.jsonl";
      try { return load(HOME_COOKS_DEMO, name, null, location.protocol === "file:" ? null : new URL(`examples/${name}`, location.href).href); }
      catch (er) { return toast(er.message); }
    }
    case "demo-recipes": {
      try { S.omode = "narrative"; load(RECIPE_STUDIES_DEMO, "recipe-studies-summary.thematic.jsonl"); location.hash = "#/outline"; }
      catch (er) { toast(er.message); }
      return;
    }
    case "undo": return undo();
    case "labelstog": S.flowLabels = !S.flowLabels; return render();
    case "quotestog": S.quotes = !S.quotes; store.set("quotes", S.quotes ? "1" : "0"); return render();
    case "expand": D.codes.forEach((c, id) => S.open.add(id)); store.set("open", JSON.stringify([...S.open])); return render();
    case "collapse": S.open.clear(); store.set("open", "[]"); return render();
    case "print": if (S.route === "outline") { S.oprint = true; renderBody(); setTimeout(() => { window.print(); S.oprint = false; renderBody(); }, 50); return; } return window.print();
    case "oexpand": D.codes.forEach((c, id) => S.oopen.add(id)); store.set("oopen", JSON.stringify([...S.oopen])); return renderBody();
    case "ocollapse": S.oopen.clear(); store.set("oopen", "[]"); return renderBody();
    case "md": { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([outlineMarkdown()], { type: "text/markdown" })); a.download = (S.file || "outline").replace(/\.(thematic|sift)\.jsonl$|\.jsonl$/, "") + ".md"; a.click(); return; }
    case "conflicts": S.histAgent = "__conflicts"; return;
    case "filters": S.showFilters = !S.showFilters; store.set("filters", S.showFilters ? "1" : "0"); return render();
    case "clearfilters": S.filters = {}; fold(); return render();
    case "savefilters": {
      const guess = activeFilters().map(({ p, f }) => f.vals?.length ? `${p.label}: ${f.vals.join(", ")}` : `${p.label} ${f.min != null ? fmt(p, f.min) : "…"}–${f.max != null ? fmt(p, f.max) : "…"}`).join(" · ");
      const filter = filterRecord(), kind = S.route;
      return ask({ title: "New saved view", opener: t, steps: [{ key: "title", q: "What should this view be called?", hint: "It keeps the filters you have set, so you can come back to them.", value: guess, required: "A view needs a name.", finish: "Save the view" }],
        done: (a) => { append({ type: "view", id: rid("v:"), kind, title: a.title, filter, why: "Filters saved in viewer" }); toast(`Saved “${a.title}”`); } });
    }
    case "relayout": { const v = flowView(); S.flowVB = null; if (v?.layout) append({ type: "view", id: v.id, layout: null, why: "Layout reset in viewer" }); else render(); return; }
    case "moresrc": S.srcPage += 30; return render();
    case "morehist": S.histPage += 200; return render();
    case "morex": S.limit = 1e9; return render();
    case "tedit": return tagEdit(true);
    case "tdone": return tagSave();
    case "tmove": return tagMove();
    case "tremove": { const r = D.codes.get(S.tfocus); if (!r) return; const p = D.codes.has(r.parent) ? r.parent : null; S.tedit = false; const before = S.lines.length; retireCode(r.id); if (S.lines.length > before) { toast(`Removed “${r.label}”. ⌘Z brings it back.`); goFocus(p); } return; }
  }
});
document.addEventListener("keydown", (e) => { // while editing a tag's page: Enter saves, Shift+Enter breaks the definition's line, Escape cancels
  const ed = e.target.closest?.("[data-edit]"); if (!ed || !S.tedit) return;
  if (e.key === "Enter" && !(e.shiftKey && ed.dataset.edit === "def")) { e.preventDefault(); e.stopPropagation(); return tagSave(); }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return tagEdit(false); }
}, true);
document.addEventListener("change", (e) => {
  const a = e.target.dataset?.act;
  if (a === "quotes") { S.quotes = e.target.checked; store.set("quotes", S.quotes ? "1" : "0"); render(); }
  if (a === "labels") { S.flowLabels = e.target.checked; render(); }
  if (e.target.dataset?.missing) { (S.filters[e.target.dataset.missing] ??= {}).missing = e.target.checked; fold(); return render(); }
  if (e.target.dataset?.p && (e.target.dataset.end || e.target.dataset.num)) return render();
  if (e.target.id === "histagent") { S.histAgent = e.target.value || null; S.histPage = 200; render(); }
  if (e.target.id === "myname") { store.set("name", e.target.value.trim() || "me"); render(); }
  if (e.target.id === "filein" && e.target.files[0]) { const f = e.target.files[0]; S.loading = true; render(); openAny(f).catch((er) => { S.loading = false; render(); toast(er.message); }); e.target.value = ""; }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { S.q = e.target.value; render(); return; }
  const pid = e.target.dataset?.p;
  if (pid && e.target.dataset.end) return onSlide(e.target);
  if (pid && e.target.dataset.num) return onNumber(e.target);
});

// drag and drop: tags within the tree, excerpts onto tags, files onto the page
let dragId = null, dragX = null;
document.addEventListener("dragstart", (e) => {
  const row = e.target.closest?.(".trow"), card = e.target.closest?.(".card[data-x]");
  if (row) { dragId = row.dataset.id; e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; row.classList.add("dragging"); }
  else if (card) { dragX = card.dataset.x; e.dataTransfer.setData("text/plain", dragX); e.dataTransfer.effectAllowed = "move"; }
});
document.addEventListener("dragend", () => { dragId = dragX = null; document.querySelectorAll(".dragging,.drop-in,.drop-before,.drop-after").forEach((n) => n.classList.remove("dragging", "drop-in", "drop-before", "drop-after")); });
const zoneOf = (row, e) => { if (dragX) return "in"; const r = row.getBoundingClientRect(), f = (e.clientY - r.top) / r.height; return e.altKey ? "in" : f < 0.28 ? "before" : f > 0.72 ? "after" : "in"; };
document.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types?.includes("Files") && !dragId && !dragX) { e.preventDefault(); document.body.classList.add("dragover"); return; }
  const row = e.target.closest?.(".trow"); if (!row || (!dragId && !dragX)) return;
  if (dragId && (row.dataset.id === dragId || isBelow(row.dataset.id, dragId))) return;
  e.preventDefault();
  document.querySelectorAll(".drop-in,.drop-before,.drop-after").forEach((n) => n.classList.remove("drop-in", "drop-before", "drop-after"));
  row.classList.add(`drop-${zoneOf(row, e)}`);
});
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragover"); });
document.addEventListener("drop", (e) => {
  document.body.classList.remove("dragover");
  if (e.dataTransfer?.files?.length && !dragId && !dragX) {
    e.preventDefault();
    const files = [...e.dataTransfer.files], f = files.find((x) => isStudyFile(x.name));
    if (!f) return toast(`${files[0].name} is not a Thematic file. Drop a .thematic.jsonl file, or a zip with one inside.`);
    const unsaved = S.lines.length - S.saved;
    if (unsaved && S.dropArmed !== f.name) { S.dropArmed = f.name; return toast(`${unsaved} unsaved line${unsaved > 1 ? "s" : ""} would be lost. Drop ${f.name} again to open it anyway, or save first.`); }
    S.dropArmed = null; S.loading = true; S.sel = null; render();
    openAny(f).then(() => { document.body.classList.add("justopened"); setTimeout(() => document.body.classList.remove("justopened"), 900); toast(`Opened ${f.name}${files.length > 1 ? `. ${files.length - 1} other file${files.length > 2 ? "s were" : " was"} left out; drop them one at a time` : ""}`); }).catch((er) => { S.loading = false; render(); toast(er.message); });
    return;
  }
  const row = e.target.closest?.(".trow"); if (!row) return;
  e.preventDefault();
  const zone = zoneOf(row, e), target = row.dataset.id;
  if (dragX) reassign(dragX, target);
  else if (dragId) e.altKey ? mergeCode(dragId, target) : moveCode(dragId, target, zone);
});

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.target.closest("input,textarea,[contenteditable]")) { e.preventDefault(); return undo(); }
  if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (S.lines.length) save(); return; }
  if (e.key === "Escape" && S.inl.size && !e.target.closest("input,textarea,[contenteditable]")) { S.inl.clear(); S.sel = null; return renderBody(); }
  if (e.key === "Escape" && S.flowPick && !e.target.closest("input,textarea,[contenteditable]")) { S.flowPick = null; return render(); }
  if (e.key === "Escape" && S.route === "tree" && S.tfocus && !e.target.closest("input,textarea,[contenteditable]")) { const p = D.codes.get(S.tfocus)?.parent; return goFocus(D.codes.has(p) ? p : null, document.querySelector(".ttitle")); }
  if (e.key === "Escape" && S.sel && !e.target.closest("input,textarea,[contenteditable]")) { S.sel = null; return render(); }
  if (e.key === "[" && !e.target.closest("input,textarea,[contenteditable]")) return setShut(!document.body.classList.contains("shut"));
  if ((e.key === "e" || e.key === "F2") && S.route === "tree" && S.tfocus && !S.tedit && !e.metaKey && !e.ctrlKey && !e.target.closest("input,textarea,[contenteditable]")) { e.preventDefault(); return tagEdit(true); }
  if (S.route !== "tree" || e.target.closest("input,textarea,[contenteditable]") || !S.sel || !D.codes.has(S.sel)) return;
  const rows = [...document.querySelectorAll(".trow")], i = rows.findIndex((r) => r.dataset.id === S.sel);
  if (e.key === "ArrowDown" && rows[i + 1]) { e.preventDefault(); select(rows[i + 1].dataset.id); }
  else if (e.key === "ArrowUp" && rows[i - 1]) { e.preventDefault(); select(rows[i - 1].dataset.id); }
  else if (e.key === "ArrowRight") { S.open.add(S.sel); render(); }
  else if (e.key === "ArrowLeft") { if (S.open.has(S.sel)) { S.open.delete(S.sel); render(); } else { const p = D.codes.get(S.sel).parent; if (D.codes.has(p)) select(p); } }
  else if (e.key === "Enter") { e.preventDefault(); goFocus(S.sel, document.querySelector(`.trow[data-id="${CSS.escape(S.sel)}"] .tl`)); }
  else if (e.key === "F2") { e.preventDefault(); if (S.tfocus === S.sel || document.querySelector(`.trow[data-id="${CSS.escape(S.sel)}"]`)) startRename(S.sel); }
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); retireCode(S.sel); }
  else return;
  document.querySelector(".trow.on")?.scrollIntoView({ block: "nearest" });
});
window.addEventListener("beforeunload", (e) => { if (S.lines.length > S.saved) { e.preventDefault(); e.returnValue = ""; } });
window.addEventListener("hashchange", render);

function setShut(shut) {
  document.body.classList.toggle("shut", shut); store.set("side", shut ? "shut" : "open");
  const t = $("#tog"); t.innerHTML = icon(shut ? "angles-right" : "angles-left");
  t.title = shut ? "Open the sidebar ( [ )" : "Collapse the sidebar ( [ )"; t.setAttribute("aria-label", t.title); t.setAttribute("aria-expanded", String(!shut));
}
$("#tog").addEventListener("click", () => setShut(!document.body.classList.contains("shut")));
// URL options, used by the documentation to embed the viewer at a particular place:
// ?src=PATH opens a file, sel=ID opens a record (a tag on its page, anything else in place), filters=1 opens the filter panel, hist=conflicts filters History, embed=1 collapses the sidebar.
const QS = new URLSearchParams(location.search);
engDetect();
if (QS.get("ofocus")) S.ofocus = QS.get("ofocus");
if (QS.get("embed") === "1") { document.body.classList.add("shut"); $("#tog").innerHTML = icon("angles-right"); } else setShut(store.get("side", "open") === "shut");
if (QS.get("embed") === "1" || QS.get("filters")) S.showFilters = QS.get("filters") === "1"; // an embedded demo shows only what its page asks for
if (QS.get("hist") === "conflicts") S.histAgent = "__conflicts";

// ?src=path loads a file served next to the viewer (handy for local servers)
const src = new URLSearchParams(location.search).get("src");
if (src) { S.loading = true; render(); fetch(src).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then((t) => { load(t, src.split("/").pop(), null, new URL(src, location.href).href); if (QS.get("sel") && S.rec.has(QS.get("sel"))) openAt(QS.get("sel")); }).catch(() => { S.loading = false; render(); toast(`Could not load ${src}`); }); }
else render();

/* ---------- parametric tags: declared `param` records, or inferred from the data ---------- */
const getPath = (rec, key) => { let cur = rec; for (const k of String(key).split(".")) { if (cur == null || typeof cur !== "object") return undefined; cur = cur[k]; } return cur; };
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && !isNaN(Date.parse(v));
const KIND_ALIAS = { number: "ratio", category: "nominal", boolean: "binary" };
const CHIP_KINDS = new Set(["binary", "nominal", "multi"]), RANGE_KINDS = new Set(["ordinal", "rank", "count", "ratio", "interval", "proportion", "duration", "date", "datetime"]);
const levelList = (p) => (p.levels || []).map((l) => (l && typeof l === "object" ? { value: l.value, label: l.label ?? String(l.value) } : { value: l, label: String(l) }));
function paramsOf() {
  const declared = liveOf("param").map((p) => ({ ...p, kind: KIND_ALIAS[p.kind] || p.kind })).filter((p) => ["source", "excerpt"].includes(p.of) && p.key && (CHIP_KINDS.has(p.kind) || RANGE_KINDS.has(p.kind)) && (p.kind !== "ordinal" || (p.levels || []).length));
  if (declared.length) return declared;
  const out = [];
  const infer = (of, recs, keys) => {
    for (const key of keys) {
      const vals = recs.map((r) => getPath(r, key)).filter((v) => v != null);
      if (vals.length < 2) continue;
      let kind = null;
      if (vals.every((v) => typeof v === "number")) kind = vals.every((v) => Number.isInteger(v) && v >= 0) ? "count" : vals.every((v) => v >= 0) ? "ratio" : "interval";
      else if (vals.every((v) => typeof v === "boolean")) kind = "binary";
      else if (vals.every(isDate)) kind = vals.some((v) => v.length > 10) ? "datetime" : "date";
      else if (vals.every(Array.isArray)) { const d = new Set(vals.flat()); if (d.size >= 2 && d.size <= 40) kind = "multi"; }
      else if (vals.every((v) => typeof v === "string")) { const d = new Set(vals); if (d.size >= 2 && d.size <= 12) kind = "nominal"; }
      if (kind) out.push({ id: `p:${of}:${key}`, of, key, label: key.split(".").pop().replace(/_/g, " "), kind, inferred: true });
    }
  };
  const srcs = [...(D.sources?.values() || [])], xs = [...(D.allExcerpts?.values() || [])];
  const keysOf = (recs, top) => [...new Set([...top.filter((k) => recs.some((r) => r[k] != null)), ...recs.flatMap((r) => Object.keys(r.attrs || {}).map((k) => `attrs.${k}`))])];
  infer("source", srcs, keysOf(srcs, ["date", "kind"]));
  infer("excerpt", xs, keysOf(xs, ["check"]).concat(xs.some((x) => x.loc?.start != null) ? ["loc.start"] : []));
  return out;
}
const durSec = (v) => { if (typeof v === "number") return v; const m = /^P(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(String(v)); return m && m.slice(1).some(Boolean) ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : NaN; };
function numOf(p, v) {
  if (v == null) return NaN;
  if (p.kind === "date" || p.kind === "datetime") return Date.parse(v);
  if (p.kind === "duration") return durSec(v);
  if (p.kind === "ordinal") return levelList(p).findIndex((l) => l.value === v || String(l.value) === String(v));
  return typeof v === "number" ? v : NaN;
}
const valOf = (p, rec) => { const v = getPath(rec, p.key); return v == null || (p.missing || []).some((m) => m === v) ? null : v; };
function activeFilters() {
  const ps = new Map((D.params || []).map((p) => [p.id, p]));
  return Object.entries(S.filters).filter(([id, f]) => ps.has(id) && (f.min != null || f.max != null || (f.vals && f.vals.length) || f.missing === false)).map(([id, f]) => ({ p: ps.get(id), f }));
}
function test(p, f, v) {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return f.missing !== false;
  if (RANGE_KINDS.has(p.kind)) { const n = numOf(p, v); if (isNaN(n) || n < 0 && p.kind === "ordinal") return f.missing !== false; return (f.min == null || n >= f.min) && (f.max == null || n <= f.max); }
  if (f.vals && f.vals.length) { const vs = (Array.isArray(v) ? v : [v]).map(String); return vs.some((x) => f.vals.includes(x)); }
  return true;
}
const valueFor = (x, p) => p.of === "source" ? valOf(p, D.sources.get(x.source) || {}) : valOf(p, x);
const passAll = (x, act) => act.every(({ p, f }) => test(p, f, valueFor(x, p)));
function sourcesPassing(act, ex = act.filter((a) => a.p.of === "excerpt")) {
  const src = act.filter((a) => a.p.of === "source"), ok = new Set();
  const withEx = new Set(); if (ex.length) for (const x of D.allExcerpts.values()) if (passAll(x, ex)) withEx.add(x.source);
  for (const s of D.sources.values()) if (src.every(({ p, f }) => test(p, f, valOf(p, s))) && (!ex.length || withEx.has(s.id))) ok.add(s.id);
  return ok;
}
function recordsFor(p) { // the records of p.of that pass every OTHER active filter
  const others = activeFilters().filter((a) => a.p.id !== p.id);
  if (p.of === "excerpt") return [...D.allExcerpts.values()].filter((x) => passAll(x, others));
  const ok = sourcesPassing(others);
  return [...D.sources.values()].filter((s) => ok.has(s.id));
}
const allRecords = (p) => p.of === "excerpt" ? [...D.allExcerpts.values()] : [...D.sources.values()];
function scaleOf(p, lo, hi) {
  const log = p.scale === "log" && lo >= 0, f = log ? Math.log1p : (v) => v, g = log ? Math.expm1 : (v) => v;
  const a = f(lo), b = f(hi);
  return { t: (v) => (b === a ? 0 : (f(v) - a) / (b - a)), v: (t) => g(a + t * (b - a)) };
}
function fmt(p, n) {
  if (n == null || isNaN(n)) return "";
  if (p.kind === "date") return new Date(n).toISOString().slice(0, 10);
  if (p.kind === "datetime") return new Date(n).toISOString().slice(0, 16).replace("T", " ");
  if (p.kind === "ordinal") return levelList(p)[Math.max(0, Math.min(levelList(p).length - 1, Math.round(n)))]?.label ?? "";
  if (p.kind === "rank") return `#${Math.round(n)}`;
  if (p.kind === "duration") { const s = Math.round(n), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`; }
  if (p.kind === "proportion") return `${(p.unit === "%" ? n : n * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
  const prec = p.kind === "count" ? 0 : p.precision ?? (Math.abs(n) >= 100 ? 0 : 2);
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: prec });
}
const median = (xs) => { const a = xs.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : NaN; };
const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
function statLine(p) { // the level-appropriate summary of the records that pass every filter
  const f = S.filters[p.id] || {}, recs = recordsFor(p).filter((r) => test(p, f, valOf(p, r)));
  if (CHIP_KINDS.has(p.kind)) {
    const c = new Map(); for (const r of recs) for (const v of [].concat(valOf(p, r) ?? [])) c.set(String(v), (c.get(String(v)) || 0) + 1);
    const top = [...c.entries()].sort((x, y) => y[1] - x[1])[0];
    return top ? `Most common: <b>${esc(levelList(p).find((l) => String(l.value) === top[0])?.label ?? top[0])}</b> (${top[1]})` : "";
  }
  const xs = recs.map((r) => numOf(p, valOf(p, r))).filter((n) => !isNaN(n) && n >= 0 || (p.kind === "interval" && !isNaN(n)));
  if (!xs.length) return "";
  if (p.kind === "ordinal" || p.kind === "rank" || p.kind === "date" || p.kind === "datetime") return `Median <b>${esc(fmt(p, median(xs)))}</b>`;
  if (p.kind === "interval") { const m = mean(xs), sd = Math.sqrt(mean(xs.map((v) => (v - m) ** 2))); return `Mean <b>${esc(fmt(p, m))}</b> · SD ${esc(fmt(p, sd))}`; }
  if (p.kind === "proportion") return `Mean <b>${esc(fmt(p, mean(xs)))}</b> · median ${esc(fmt(p, median(xs)))}`;
  const avg = p.kind === "count" ? mean(xs).toLocaleString(undefined, { maximumFractionDigits: 1 }) : fmt(p, mean(xs));
  return `Median <b>${esc(fmt(p, median(xs)))}</b> · mean ${esc(avg)}`;
}
function domainOf(p) {
  if (p.kind === "ordinal") return [0, Math.max(1, levelList(p).length - 1)];
  if (p.kind === "proportion" && p.min == null && p.max == null) return [0, p.unit === "%" ? 100 : 1];
  const nums = allRecords(p).map((r) => numOf(p, valOf(p, r))).filter((n) => !isNaN(n));
  return [p.min != null ? numOf(p, p.min) : Math.min(...nums), p.max != null ? numOf(p, p.max) : Math.max(...nums)];
}
function numberCard(p) {
  const all = allRecords(p).map((r) => valOf(p, r)), nums = all.filter((v) => v != null).map((v) => numOf(p, v)).filter((n) => !isNaN(n) && !(p.kind === "ordinal" && n < 0));
  if (!nums.length) return "";
  const [lo, hi] = domainOf(p);
  const sc = scaleOf(p, lo, hi), f = S.filters[p.id] || {};
  const a = Math.round(sc.t(f.min ?? lo) * 1000), b = Math.round(sc.t(f.max ?? hi) * 1000);
  const missing = all.length - nums.length;
  return `<div class="pcard" data-pid="${esc(p.id)}"><div class="ph"><b>${esc(p.label || p.key)}</b><span class="muted" title="${esc(kindAbout(p.kind))}">${esc(kindWord(p.kind))}${p.unit && !["duration", "proportion"].includes(p.kind) ? " · " + esc(p.unit) : ""}${p.scale === "log" ? " · log" : ""}</span><span class="grow"></span>${f.min != null || f.max != null || f.missing === false ? `<button class="icob" data-freset="${esc(p.id)}" title="Clear" aria-label="Clear ${esc(p.label)}">${icon("xmark")}</button>` : ""}</div>
    <div class="hist" aria-hidden="true">${histSvg(p, lo, hi, sc)}</div>${p.kind === "ordinal" ? `<div class="lvls">${levelList(p).map((l) => `<span>${esc(l.label)}</span>`).join("")}</div>` : ""}
    <div class="dual"><span class="track"></span><span class="fill" style="left:${a / 10}%;right:${100 - b / 10}%"></span>
      <input type="range" min="0" max="1000" value="${a}" data-p="${esc(p.id)}" data-end="min" aria-label="${esc(p.label)} from">
      <input type="range" min="0" max="1000" value="${b}" data-p="${esc(p.id)}" data-end="max" aria-label="${esc(p.label)} to"></div>
    <div class="pr" style="--num-ch:${Math.max(4, String(fmtIn(p, hi)).length, String(fmtIn(p, lo)).length) + 1}"><input class="num" data-p="${esc(p.id)}" data-num="min" value="${esc(fmtIn(p, f.min ?? lo))}" aria-label="${esc(p.label)} minimum"><span class="muted">to</span><input class="num" data-p="${esc(p.id)}" data-num="max" value="${esc(fmtIn(p, f.max ?? hi))}" aria-label="${esc(p.label)} maximum"><span class="grow"></span><span class="cnt pc">${passCount(p)}</span></div>
    <div class="pstat">${statLine(p)}</div>
    ${missing ? `<label class="chk miss"><input type="checkbox" data-missing="${esc(p.id)}" ${f.missing === false ? "" : "checked"}>Include ${missing} without a value</label>` : ""}
    ${p.about ? `<div class="pa">${esc(p.about)}</div>` : ""}</div>`;
}
const fmtIn = (p, n) => ["date", "datetime", "ordinal", "duration", "proportion", "rank"].includes(p.kind) ? fmt(p, n) : String(+Number(n).toFixed(p.kind === "count" ? 0 : p.precision ?? 2));
function parseIn(p, s) {
  s = String(s).trim();
  if (p.kind === "date" || p.kind === "datetime") return Date.parse(s);
  if (p.kind === "ordinal") return levelList(p).findIndex((l) => l.label.toLowerCase() === s.toLowerCase() || String(l.value) === s);
  if (p.kind === "duration") { const parts = s.split(":").map(Number); return parts.some(isNaN) ? durSec(s) : parts.reduce((a, b) => a * 60 + b, 0); }
  if (p.kind === "proportion") { const v = parseFloat(s); return s.includes("%") && p.unit !== "%" ? v / 100 : v; }
  return parseFloat(s.replace(/^#/, "").replace(/,/g, ""));
}
function passCount(p) {
  const f = S.filters[p.id] || {}, recs = recordsFor(p), n = recs.filter((r) => test(p, f, valOf(p, r))).length;
  return `<b>${n}</b> of ${recs.length} ${p.of}s`;
}
function histSvg(p, lo, hi, sc) {
  const nb = p.kind === "ordinal" ? levelList(p).length : p.kind === "rank" || (p.kind === "count" && hi - lo < 28) ? Math.max(1, Math.round(hi - lo) + 1) : Array.isArray(p.bins) ? p.bins.length - 1 : p.bins || 28, W = 280, H = 46;
  const binOf = (n) => Math.min(nb - 1, Math.max(0, Math.floor(sc.t(n) * nb)));
  const all = new Array(nb).fill(0), match = new Array(nb).fill(0), f = S.filters[p.id] || {};
  for (const r of allRecords(p)) { const n = numOf(p, valOf(p, r)); if (!isNaN(n) && n >= lo) all[binOf(n)]++; }
  for (const r of recordsFor(p)) { const n = numOf(p, valOf(p, r)); if (!isNaN(n) && n >= lo) match[binOf(n)]++; }
  const mx = Math.max(1, ...all), bw = W / nb;
  const inRange = (i) => { const c = sc.v((i + 0.5) / nb); return (f.min == null || c >= f.min - 0.5 * (hi - lo) / nb) && (f.max == null || c <= f.max + 0.5 * (hi - lo) / nb); };
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${all.map((c, i) => `<rect class="hb" x="${i * bw + 1}" width="${bw - 2}" y="${H - (c / mx) * H}" height="${(c / mx) * H}"/>`).join("")}${match.map((c, i) => c ? `<rect class="hm ${inRange(i) ? "" : "out"}" x="${i * bw + 1}" width="${bw - 2}" y="${H - (c / mx) * H}" height="${(c / mx) * H}"><title>${fmt(p, sc.v(i / nb))}–${fmt(p, sc.v((i + 1) / nb))}: ${c}</title></rect>` : "").join("")}</svg>`;
}
function categoryCard(p) {
  const counts = new Map(), match = new Map(), f = S.filters[p.id] || {};
  const add = (m, v) => { for (const x of (Array.isArray(v) ? v : [v])) if (x != null && x !== "") m.set(String(x), (m.get(String(x)) || 0) + 1); };
  let missing = 0;
  for (const r of allRecords(p)) { const v = valOf(p, r); if (v == null || v === "" || (Array.isArray(v) && !v.length)) missing++; add(counts, v); }
  for (const r of recordsFor(p)) add(match, valOf(p, r));
  const labelOf = (v) => levelList(p).find((l) => String(l.value) === v)?.label ?? v;
  const order = [...new Set([...levelList(p).map((l) => String(l.value)), ...(p.values || []).map(String), ...[...counts.keys()].sort((x, y) => counts.get(y) - counts.get(x))])].filter((v) => counts.has(v)).slice(0, p.kind === "multi" ? 24 : 30);
  if (!order.length) return "";
  const sel = new Set(f.vals || []);
  return `<div class="pcard" data-pid="${esc(p.id)}"><div class="ph"><b>${esc(p.label || p.key)}</b><span class="muted" title="${esc(kindAbout(p.kind))}">${esc(kindWord(p.kind))}</span><span class="grow"></span>${sel.size || f.missing === false ? `<button class="icob" data-freset="${esc(p.id)}" title="Clear" aria-label="Clear ${esc(p.label)}">${icon("xmark")}</button>` : ""}</div>
    <div class="cats">${order.map((v) => `<button class="cat ${sel.has(v) ? "on" : ""}" data-cat="${esc(p.id)}|${esc(v)}" aria-pressed="${sel.has(v)}">${sel.has(v) ? icon("check") : ""}${esc(labelOf(v))}<span class="muted">${match.get(v) || 0}</span></button>`).join("")}${counts.size > order.length ? `<span class="muted">+${counts.size - order.length} more</span>` : ""}</div>
    <div class="pstat">${statLine(p)}</div>
    <div class="pr"><span class="muted">${sel.size ? (p.kind === "multi" ? "Records with any chosen value" : "Showing the chosen values") : "All values"}</span><span class="grow"></span><span class="cnt pc">${passCount(p)}</span></div>
    ${missing ? `<label class="chk miss"><input type="checkbox" data-missing="${esc(p.id)}" ${f.missing === false ? "" : "checked"}>Include ${missing} without a value</label>` : ""}
    ${p.about ? `<div class="pa">${esc(p.about)}</div>` : ""}</div>`;
}
function viewFilters() {
  const act = activeFilters();
  const chips = act.map(({ p, f }) => {
    const parts = [];
    if (f.min != null || f.max != null) parts.push(`${fmt(p, f.min) || "…"} – ${fmt(p, f.max) || "…"}`);
    if (f.vals?.length) parts.push(f.vals.join(", "));
    if (f.missing === false) parts.push("no missing");
    return `<button class="chip fchip" data-freset="${esc(p.id)}" title="Clear this filter">${esc(p.label)}: ${esc(parts.join("; "))}${icon("xmark")}</button>`;
  }).join("");
  const saved = liveOf("view").filter((v) => v.filter && Object.keys(v.filter).length);
  const summary = act.length || saved.length ? `<div class="fsum">${chips}${act.length ? `<button class="more" data-act="clearfilters">Clear all</button><button class="more" data-act="savefilters">Save as view</button>` : ""}${saved.length ? `<span class="muted">Saved:</span>${saved.map((v) => `<button class="chip" data-fview="${esc(v.id)}">${icon("filter")}${esc(v.title || v.id)}</button>`).join("")}` : ""}</div>` : "";
  if (!S.showFilters) return summary;
  const groups = ["source", "excerpt"].map((of) => [of, D.params.filter((p) => p.of === of)]).filter(([, ps]) => ps.length);
  return summary + `<div class="fpanel">${groups.map(([of, ps]) => `<div class="fgroup"><h4>${of === "source" ? "Sources" : "Excerpts"}${ps.some((p) => p.inferred) ? ' <span class="muted" title="This file does not say what kind each one is, so the viewer guessed from the values">· guessed from the values</span>' : ""}</h4><div class="pcards">${ps.map((p) => RANGE_KINDS.has(p.kind) ? numberCard(p) : CHIP_KINDS.has(p.kind) ? categoryCard(p) : "").join("")}</div></div>`).join("")}</div>`;
}
function filterRecord() {
  const out = {};
  for (const { p, f } of activeFilters()) {
    const r = {};
    const out1 = (n) => p.kind === "date" || p.kind === "datetime" ? new Date(n).toISOString().slice(0, p.kind === "date" ? 10 : 19) : p.kind === "ordinal" ? levelList(p)[Math.round(n)]?.value : n;
    if (f.min != null) r.min = out1(f.min);
    if (f.max != null) r.max = out1(f.max);
    if (f.missing === false) r.missing = false;
    out[p.id] = f.vals?.length ? (Object.keys(r).length ? { ...r, values: f.vals } : f.vals) : r;
  }
  return out;
}
function filtersFromRecord(fr) {
  const out = {};
  for (const [id, v] of Object.entries(fr)) {
    const p = D.params.find((q) => q.id === id || q.key === id); if (!p) continue;
    if (Array.isArray(v)) out[p.id] = { vals: v.map(String) };
    else out[p.id] = { min: v.min != null ? numOf(p, v.min) : null, max: v.max != null ? numOf(p, v.max) : null, missing: v.missing, vals: v.values?.map(String) };
  }
  return out;
}
let slideT;
function onSlide(inp) {
  const p = D.params.find((q) => q.id === inp.dataset.p), card = inp.closest(".pcard");
  const [ia, ib] = card.querySelectorAll('input[type="range"]');
  let a = +ia.value, b = +ib.value;
  if (a > b) { if (inp === ia) a = b; else b = a; ia.value = a; ib.value = b; }
  const [lo, hi] = domainOf(p), sc = scaleOf(p, lo, hi);
  const f = (S.filters[p.id] ??= {});
  f.min = a <= 0 ? null : sc.v(a / 1000); f.max = b >= 1000 ? null : sc.v(b / 1000);
  if (["ordinal", "rank", "count"].includes(p.kind)) { if (f.min != null) f.min = Math.round(f.min); if (f.max != null) f.max = Math.round(f.max); }
  card.querySelector(".fill").style.cssText = `left:${a / 10}%;right:${100 - b / 10}%`;
  const [na, nb] = card.querySelectorAll("input.num"); na.value = fmtIn(p, f.min ?? lo); nb.value = fmtIn(p, f.max ?? hi);
  clearTimeout(slideT); slideT = setTimeout(quickUpdate, 30);
}
function onNumber(inp) {
  const p = D.params.find((q) => q.id === inp.dataset.p), v = parseIn(p, inp.value);
  if (isNaN(v)) return;
  (S.filters[p.id] ??= {})[inp.dataset.num] = v;
  clearTimeout(slideT); slideT = setTimeout(quickUpdate, 300);
}
function quickUpdate() { // refresh results and histograms without redrawing the sliders being dragged
  fold();
  renderBody();
  for (const card of document.querySelectorAll(".pcard")) {
    const p = D.params.find((q) => q.id === card.dataset.pid); if (!p) continue;
    if (RANGE_KINDS.has(p.kind)) { const [lo, hi] = domainOf(p); card.querySelector(".hist").innerHTML = histSvg(p, lo, hi, scaleOf(p, lo, hi)); }
    const pc = card.querySelector(".pc"); if (pc) pc.innerHTML = passCount(p);
    const st = card.querySelector(".pstat"); if (st) st.innerHTML = statLine(p);
  }
  const btn = document.querySelector('[data-act="filters"]'); if (btn) btn.innerHTML = `${icon("filter")}<span class="t">Filters${activeFilters().length ? ` · ${activeFilters().length}` : ""}</span>`;
  const unsaved = S.lines.length - S.saved;
  const openC = (S.conflicts || []).filter((c) => c.open).length;
  $("#status").innerHTML = S.lines.length ? `<span class="ic"><i class="dot ${openC || unsaved ? "warn" : "ok"}"></i></span><span class="label">${unsaved ? `<b>${unsaved}</b> unsaved` : "saved"}${openC ? ` · <a href="#/history" data-act="conflicts"><b>${openC}</b> conflict${openC > 1 ? "s" : ""}</a>` : ""}</span>` : "";
}
let flowResizeT; addEventListener("resize", () => { if (S.route !== "flow") return; clearTimeout(flowResizeT); flowResizeT = setTimeout(drawFlow, 150); });
