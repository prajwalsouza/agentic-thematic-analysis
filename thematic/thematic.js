#!/usr/bin/env node
// Reference reader and tools for Thematic 0.1 files (.thematic.jsonl), in JavaScript.
// It gives the same results as thematic.py: the same problems, conflicts, revisions, state and outline, and the same
// JSON with --json. tests/conformance.py runs both on the same files and compares them.
//
// Usage:
//   node thematic.js check FILE [--json]              validate; report problems, stale files and open conflicts
//   node thematic.js stats FILE [--json]              counts per record type and per agent
//   node thematic.js outline FILE [--quotes] [--json] the Outline view as Markdown, with deep links
//   node thematic.js conflicts FILE [--json]          concurrent edits to the same field (open and resolved)
//   node thematic.js revs FILE ID [--json]            every line of one record with its revision (to use as a base)
//   node thematic.js fold FILE                        the current state of every record as JSON
//   node thematic.js merge A B OUT                    union of two copies: A's lines, then B's lines A lacks
//   node thematic.js compact FILE OUT [--log REF]     one line per live record; REF names where the full log lives
//
// As a module (Node 18+): import { readLines, fold, conflicts, check, deepLink, where, outline } from "./thematic.js"

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TYPES = new Set(["project", "agent", "source", "excerpt", "code", "assign", "link", "note", "report", "param", "view"]);
export const PARAM_KINDS = new Set(["binary", "nominal", "multi", "ordinal", "rank", "count", "ratio", "interval", "proportion",
  "duration", "date", "datetime", "text"]);
const ALIASES = { number: "ratio", category: "nominal", boolean: "binary" };
// the fields of each record type that name another record
const REFS = { excerpt: ["source"], assign: ["excerpt", "code"], code: ["parent"], link: ["from", "to"], note: ["on"], report: ["parent", "cites"] };
export const HIDDEN = new Set(["retired", "rejected"]);
export const META = new Set(["type", "id", "by", "at", "inputs", "why", "base", "resolves", "_rev"]);
const ORDER = ["project", "agent", "param", "source", "excerpt", "code", "assign", "link", "note", "report", "view"];
const ISO_DUR = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

/* ---------- values ---------- */

const isNum = (v) => typeof v === "number";
const has = (o, k) => o != null && typeof o === "object" && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k);
const get = (o, k) => (has(o, k) ? o[k] : undefined);

// Python-style equality for JSON values: true == 1, 1 == 1.0, and dictionaries equal regardless of key order.
function canon(v) {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (isNum(v)) return String(v);
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
const eq = (a, b) => canon(a) === canon(b);
const within = (v, list) => list.some((x) => eq(x, v));

// How Python's repr shows a value in messages: 'text', None, 12, [...]
function repr(v) {
  if (v === undefined || v === null) return "None";
  if (typeof v === "string") return v.includes("'") && !v.includes('"') ? `"${v}"` : `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}
// A dictionary of counts as Python prints it, for the text output of stats.
const reprDict = (m) => "{" + [...m].map(([k, v]) => `${repr(k)}: ${v}`).join(", ") + "}";

/** A number as links show it: 12 not 12.0, otherwise its shortest form. */
export const num = (v) => String(Number(v));

// Python's round(x, 2): round half to even on the binary value.
function round2(x) {
  const s = x * 100, f = Math.floor(s), d = s - f;
  const r = Math.abs(d - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(s);
  return r / 100;
}

// Python's urllib.parse.quote with its default safe "/".
const quote = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%2F/g, "/");

function isoDate(v) {
  const s = String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,]\d{1,6})?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)?)?$/.exec(s);
  if (!m) return false;
  const [y, mo, d, h = "0", mi = "0", se = "0"] = m.slice(1);
  if (+mo < 1 || +mo > 12 || +d < 1 || +h > 23 || +mi > 59 || +se > 59) return false;
  return +d <= new Date(Date.UTC(+y, +mo, 0)).getUTCDate();
}

export const levelValues = (prm) => (prm.levels || []).map((lv) => (lv && typeof lv === "object" && !Array.isArray(lv) ? lv.value : lv));

export function durationSeconds(v) {
  if (isNum(v)) return v;
  const m = ISO_DUR.exec(String(v));
  if (!m || !m.slice(1).some(Boolean)) return null;
  const [d, h, mi, s] = m.slice(1).map((x) => (x ? parseFloat(x) : 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
}

/** Why v is not a valid value for this param, or null. */
export function invalid(prm, v) {
  const k = ALIASES[prm.kind] || prm.kind, lv = levelValues(prm), n = isNum(v);
  if (k === "binary") return typeof v === "boolean" || (lv.length === 2 && within(v, lv)) ? null : "not true/false or one of two levels";
  if (k === "nominal" || k === "ordinal") {
    if (v && typeof v === "object") return "a single value is expected";
    return !lv.length || within(v, lv) ? null : "not among levels";
  }
  if (k === "multi") {
    if (!Array.isArray(v)) return "a list is expected";
    return !lv.length || v.every((x) => within(x, lv)) ? null : "a value is not among levels";
  }
  if (k === "rank" || k === "count") {
    const lo = k === "rank" ? 1 : 0;
    if (!n || !Number.isInteger(v) || v < lo) return `not a whole number ≥ ${lo}`;
  } else if (k === "ratio") {
    if (!n || v < 0) return "not a number ≥ 0";
  } else if (k === "interval") {
    if (!n) return "not a number";
  } else if (k === "proportion") {
    const top = prm.unit === "%" ? 100 : 1;
    if (!n || v < 0 || v > top) return `not within 0–${top}`;
  } else if (k === "duration") {
    const s = durationSeconds(v);
    if (s === null || s < 0) return "not seconds ≥ 0 or ISO 8601 duration";
  } else if (k === "date" || k === "datetime") {
    if (!isoDate(v)) return "not an ISO date";
    if (k === "date" && String(v).length !== 10) return "not YYYY-MM-DD";
  }
  if (n && ((has(prm, "min") && v < prm.min) || (has(prm, "max") && v > prm.max))) return "outside min/max";
  return null;
}

export function getPath(rec, key) {
  let cur = rec;
  for (const part of key.split(".")) {
    if (!has(cur, part)) return null;
    cur = cur[part];
  }
  return cur;
}

/* ---------- reading ---------- */

/** A line's revision: the first 12 hex characters of SHA-256 of the line as stored. */
export const revOf = (text) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

/** Split a file into lines on newline only. U+2028 and other separators are legal inside JSON strings. */
export const linesOf = (text) => text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));

/** [lineNumber, record] for every record line of a file's text; each record carries its computed _rev. */
export function parseLines(text) {
  const out = [];
  linesOf(text).forEach((line, i) => {
    const s = line.trim();
    if (s && !s.startsWith("//")) {
      const r = JSON.parse(s);
      r._rev = revOf(s);
      out.push([i + 1, r]);
    }
  });
  return out;
}
export const readLines = (path) => parseLines(readFileSync(path, "utf8"));

/** Apply the merge rule. Returns { state: Map id -> record, history: Map id -> [[line, raw]] }. Duplicate lines are skipped. */
export function fold(lines) {
  const state = new Map(), history = new Map(), seen = new Set();
  for (const [n, r] of lines) {
    if (seen.has(r._rev)) continue;
    seen.add(r._rev);
    const rid = r.id;
    if (!history.has(rid)) history.set(rid, []);
    history.get(rid).push([n, r]);
    const fields = Object.entries(r).filter(([k]) => k !== "_rev");
    if (state.has(rid)) {
      const cur = state.get(rid);
      for (const [k, v] of fields) {
        if (v === null) delete cur[k];
        else cur[k] = v;
      }
    } else state.set(rid, Object.fromEntries(fields.filter(([, v]) => v !== null)));
  }
  return { state, history };
}

/** Concurrent edits: lines for one record with the same base that set the same field to different values. */
export function conflicts(lines) {
  const byId = new Map();
  for (const [n, r] of lines) {
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push([n, r]);
  }
  const out = [];
  for (const [rid, ls] of byId) {
    const groups = new Map();
    for (const [n, r] of ls) if (r.base) {
      if (!groups.has(r.base)) groups.set(r.base, []);
      groups.get(r.base).push([n, r]);
    }
    const resolved = ls.filter(([, r]) => r.resolves && r.resolves.length).map(([, r]) => new Set(r.resolves));
    for (const g of groups.values()) {
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const [na, a] = g[i], [nb, b] = g[j];
        if (a._rev === b._rev) continue;
        const keys = Object.keys(a).filter((k) => !META.has(k) && has(b, k) && !eq(a[k], b[k]));
        if (keys.length) {
          const closed = resolved.some((s) => s.has(a._rev) && s.has(b._rev));
          out.push({ id: rid, fields: keys, lines: [na, nb], revs: [a._rev, b._rev], by: [a.by ?? null, b.by ?? null], open: !closed });
        }
      }
    }
  }
  return out;
}

/** A link to the exact place a locator points to, following the conventions in the specification. */
export function deepLink(src, loc) {
  if (!src || !loc) return null;
  if (Array.isArray(loc)) loc = loc[0];
  const f = src.file || {};
  const base = src.url || f.url || f.path;
  if (!base) return null;
  const kind = String(src.kind || "").toLowerCase(), mime = f.mime || "";
  const start = loc.start ?? null, end = loc.end ?? null;
  if (base.includes("youtube.com") || base.includes("youtu.be")) return start !== null ? `${base}${base.includes("?") ? "&" : "?"}t=${Math.trunc(start)}` : base;
  if (has(loc, "page") && (kind === "pdf" || mime === "application/pdf" || base.toLowerCase().endsWith(".pdf"))) return `${base}#page=${loc.page}`;
  if (has(loc, "box") && (kind === "image" || mime.startsWith("image/"))) return `${base}#xywh=percent:${loc.box.map((v) => num(round2(v * 100))).join(",")}`;
  if (start !== null && (kind === "audio" || kind === "video" || mime.startsWith("audio/") || mime.startsWith("video/"))) return `${base}#t=${num(start)}${end !== null ? "," + num(end) : ""}`;
  if (loc.quote && base.startsWith("http")) return `${base}#:~:text=${quote(loc.quote)}`;
  if (has(loc, "lines")) return `${base}#line=${loc.lines[0]},${loc.lines[1]}`;
  if (has(loc, "line")) return `${base}#line=${loc.line}`;
  return base;
}

/** A locator in words, for readers that cannot follow it. */
export function where(loc) {
  if (!loc) return "";
  if (Array.isArray(loc)) return loc.map(where).join("; ");
  const parts = [];
  if (has(loc, "page")) parts.push(`page ${loc.page}`);
  if (has(loc, "line")) parts.push(`line ${loc.line}`);
  if (has(loc, "lines")) parts.push(`lines ${loc.lines[0]}–${loc.lines[1]}`);
  if (loc.start != null) parts.push(`${Math.floor(loc.start / 60)}:${String(Math.floor(((loc.start % 60) + 60) % 60)).padStart(2, "0")}`);
  if (has(loc, "box")) parts.push("region");
  if (has(loc, "sheet")) parts.push(`${loc.sheet}!${loc.cells ?? ""}`);
  if (has(loc, "field")) parts.push(loc.field);
  return parts.join(", ");
}

export const load = (path) => fold(readLines(path));
export const live = (state, t) => [...state.values()].filter((r) => r.type === t && !HIDDEN.has(r.status));

/* ---------- views ---------- */

/** Live codes as { roots, children }, each list sorted by order then label. */
export function tree(state) {
  const codes = new Map(live(state, "code").map((r) => [r.id, r]));
  const children = new Map([[null, []]]);
  for (const c of codes.values()) {
    const p = codes.has(c.parent) ? c.parent : null;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(c);
  }
  const key = (c) => [c.order ?? 1e9, c.label ?? ""];
  for (const v of children.values()) v.sort((a, b) => { const [oa, la] = key(a), [ob, lb] = key(b); return oa - ob || (la < lb ? -1 : la > lb ? 1 : 0); });
  return { roots: children.get(null), children };
}

/** code id -> [distinct excerpts, distinct sources], rolled up through descendants. */
export function counts(state) {
  const proj = live(state, "project")[0];
  const primaryOnly = (proj ? proj.counting ?? "primary" : "primary") === "primary";
  const excerpts = new Map(live(state, "excerpt").map((r) => [r.id, r]));
  const direct = new Map();
  for (const a of live(state, "assign")) {
    if (excerpts.has(a.excerpt) && ((a.primary ?? true) || !primaryOnly)) {
      if (!direct.has(a.code)) direct.set(a.code, new Set());
      direct.get(a.code).add(a.excerpt);
    }
  }
  const { roots, children } = tree(state), out = new Map();
  const walk = (c) => {
    const s = new Set(direct.get(c.id) || []);
    for (const k of children.get(c.id) || []) for (const x of walk(k)) s.add(x);
    out.set(c.id, [s.size, new Set([...s].map((x) => excerpts.get(x).source)).size]);
    return s;
  };
  roots.forEach(walk);
  return out;
}

export function outline(state, quotes = false) {
  const { roots, children } = tree(state), cnt = counts(state);
  const excerpts = new Map(live(state, "excerpt").map((r) => [r.id, r]));
  const sources = new Map(live(state, "source").map((r) => [r.id, r]));
  const byCode = new Map();
  for (const a of live(state, "assign")) if (excerpts.has(a.excerpt)) {
    if (!byCode.has(a.code)) byCode.set(a.code, []);
    byCode.get(a.code).push([a, excerpts.get(a.excerpt)]);
  }
  const proj = live(state, "project")[0] || {};
  const out = [`# ${proj.name ?? "Thematic outline"}`, ""];
  if (proj.about) out.push(proj.about, "");
  const walk = (c, depth) => {
    const [n, s] = cnt.get(c.id) || [0, 0];
    out.push(`${"#".repeat(Math.min(depth + 2, 6))} ${c.label ?? "None"} · ${n} (${s})`, "");
    if (c.def) out.push(`*${c.def}*`, "");
    const dateOf = ([, x]) => (sources.get(x.source) || {}).date ?? "";
    const own = [...(byCode.get(c.id) || [])].sort((p, q) => (dateOf(p) < dateOf(q) ? -1 : dateOf(p) > dateOf(q) ? 1 : 0));
    for (const [a, x] of own) {
      const src = sources.get(x.source) || {};
      let line = `- ${x.say || x.quote || "None"}`;
      if (quotes && x.quote) line += ` — "${x.quote}"`;
      const href = deepLink(src, x.loc) || src.url;
      const label = [src.date, where(x.loc)].filter(Boolean).join(", ") || "source";
      if (href) line += ` ([${label}](${href}))`;
      out.push(line + ((a.primary ?? true) ? "" : " *(also)*"));
    }
    if ((byCode.get(c.id) || []).length) out.push("");
    for (const k of children.get(c.id) || []) walk(k, depth + 1);
  };
  roots.forEach((r) => walk(r, 0));
  return out.join("\n");
}

/* ---------- checks ---------- */

export function check(path) {
  const problems = [], seenType = new Map();
  const lines = readLines(path);
  // files written before the rename carry "sift" instead of "thematic"; both name the same format
  if (!lines.length || lines[0][1].type !== "project" || !(has(lines[0][1], "thematic") || has(lines[0][1], "sift")))
    problems.push([1, "first line must be a project record with a thematic version"]);
  const agents = new Set(lines.filter(([, r]) => r.type === "agent").map(([, r]) => r.id));
  const ids = new Set(lines.map(([, r]) => r.id));
  for (const [n, r] of lines) {
    if (seenType.has(r.id) && !r.base && String(r.by ?? "").startsWith("human:"))
      problems.push([n, `${r.id}: an interactive edit without base; concurrent edits cannot be checked`]);
    for (const f of ["type", "id", "by", "at"]) if (!has(r, f)) problems.push([n, `missing ${f}`]);
    const t = r.type;
    if (!TYPES.has(t)) problems.push([n, `unknown type ${repr(t)}`]);
    if (seenType.has(r.id) && seenType.get(r.id) !== t) problems.push([n, `id ${r.id} changes type from ${seenType.get(r.id)} to ${t}`]);
    if (!seenType.has(r.id)) seenType.set(r.id, t);
    if (has(r, "by") && !agents.has(r.by)) problems.push([n, `by ${repr(r.by)} is not an agent`]);
    for (const f of [...(REFS[t] || []), "inputs"]) {
      const vals = Array.isArray(r[f]) ? r[f] : [get(r, f)];
      for (const v of vals) if (v !== undefined && v !== null && !ids.has(v)) problems.push([n, `${f} ${repr(v)} does not exist`]);
    }
    if (has(r, "at") && !isoDate(r.at)) problems.push([n, `at ${repr(r.at)} is not ISO 8601`]);
  }
  const { state, history } = fold(lines);
  const lastLine = (id) => history.get(id).at(-1)[0];
  for (const c of live(state, "code")) { // cycles
    const seen = new Set([c.id]);
    let p = c.parent;
    while (p) {
      if (seen.has(p)) { problems.push([lastLine(c.id), `code ${c.id} is in a cycle`]); break; }
      seen.add(p);
      p = (state.get(p) || {}).parent;
    }
  }
  for (const x of live(state, "excerpt")) if (!(x.quote || x.say)) problems.push([lastLine(x.id), `excerpt ${x.id} has neither quote nor say`]);
  for (const prm of live(state, "param")) {
    const n = lastLine(prm.id), kind = ALIASES[prm.kind] || prm.kind;
    if (!["source", "excerpt"].includes(prm.of) || !prm.key || !PARAM_KINDS.has(kind)) {
      problems.push([n, `param ${prm.id} needs of (source|excerpt), key and a kind (${[...PARAM_KINDS].sort().join(", ")})`]);
      continue;
    }
    if (kind === "ordinal" && !(prm.levels && prm.levels.length)) problems.push([n, `param ${prm.id}: ordinal needs levels in order`]);
    const miss = prm.missing || [], bad = new Map();
    for (const r of live(state, prm.of)) {
      const v = getPath(r, prm.key);
      if (v === null || v === undefined || within(v, miss) || kind === "text") continue;
      const why = invalid(prm, v);
      if (why) bad.set(why, (bad.get(why) || 0) + 1);
    }
    for (const [why, c] of bad) problems.push([n, `param ${prm.id}: ${c} values ${why}`]);
  }
  for (const [n, r] of lines) {
    for (const ref of [...(r.base ? [r.base] : []), ...(r.resolves || [])]) {
      const earlier = new Set((history.get(r.id) || []).filter(([m]) => m < n).map(([, x]) => x._rev));
      if (!earlier.has(ref)) problems.push([n, `base/resolves ${ref} is not an earlier line of ${r.id}`]);
    }
  }
  const here = dirname(resolve(path));
  for (const s of live(state, "source")) {
    const f = s.file || {};
    if (f.path && f.sha256) {
      const fp = resolve(here, f.path);
      if (existsSync(fp) && createHash("sha256").update(readFileSync(fp)).digest("hex") !== f.sha256)
        problems.push([lastLine(s.id), `source ${s.id}: ${f.path} has changed since it was fingerprinted; its locators are stale`]);
    }
  }
  const unchecked = live(state, "excerpt").filter((x) => x.quote && x.check !== "ok").map((x) => x.id);
  return { problems, unchecked };
}

/* ---------- commands ---------- */

export function stats(lines) {
  const { state } = fold(lines), byType = new Map(), byAgent = new Map();
  for (const r of state.values()) if (!HIDDEN.has(r.status)) byType.set(r.type, (byType.get(r.type) || 0) + 1);
  for (const [, r] of lines) byAgent.set(r.by, (byAgent.get(r.by) || 0) + 1);
  return { lines: lines.length, records: state.size, live_by_type: byType, lines_by_agent: byAgent };
}

export const revs = (lines, rid) => lines.filter(([, r]) => r.id === rid)
  .map(([n, r]) => ({ rev: r._rev, line: n, by: r.by ?? null, at: r.at ?? null, fields: Object.keys(r).filter((k) => !META.has(k)) }));

// JSON as Python's json.dumps(..., ensure_ascii=False) writes a line: ", " and ": " between items.
export function pyDumps(v) {
  if (Array.isArray(v)) return "[" + v.map(pyDumps).join(", ") + "]";
  if (v && typeof v === "object") return "{" + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ": " + pyDumps(x)).join(", ") + "}";
  return JSON.stringify(v);
}

export function merge(a, b, out) {
  const la = linesOf(readFileSync(a, "utf8")).filter((l) => l.trim());
  const haveRevs = new Set(la.filter((l) => !l.trim().startsWith("//")).map((l) => revOf(l.trim())));
  const lb = linesOf(readFileSync(b, "utf8")).filter((l) => l.trim() && !l.trim().startsWith("//") && !haveRevs.has(revOf(l.trim())));
  writeFileSync(out, [...la, ...lb].join("\n") + "\n", "utf8");
  console.log(`wrote ${out}: ${la.length} lines from ${a}, ${lb.length} new from ${b}`);
}

export function compact(path, out, logRef = null) {
  const lines = readLines(path), { state } = fold(lines);
  const last = lines.length ? lines.at(-1)[1]._rev : null;
  const rank = (r) => (ORDER.includes(r.type) ? ORDER.indexOf(r.type) : 99);
  const recs = [...state.values()].filter((r) => !HIDDEN.has(r.status)).sort((p, q) => rank(p) - rank(q));
  const text = recs.map((r) => {
    const o = Object.fromEntries(Object.entries(r).filter(([k]) => k !== "base" && k !== "resolves"));
    if (o.type === "project") o.compacted = { from: basename(path), through: last, lines: lines.length, ...(logRef ? { log: logRef } : {}) };
    return pyDumps(o);
  });
  writeFileSync(out, text.map((l) => l + "\n").join(""), "utf8");
  console.log(`wrote ${out}: ${recs.length} records from ${lines.length} lines (through rev ${last})`);
}

// Maps become plain objects and keys are sorted, so the JSON matches thematic.py's json.dumps(sort_keys=True).
function plain(v) {
  if (v instanceof Map) return plain(Object.fromEntries(v));
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, plain(v[k])]));
  return v;
}
const dump = (v) => console.log(JSON.stringify(plain(v), null, 1));

function main(argv) {
  const asJson = argv.includes("--json");
  const a = argv.filter((x) => x !== "--json");
  if (!a.length || (a.length === 1 && a[0] !== "info")) {
    console.error(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).slice(0, 13).map((l) => l.slice(3)).join("\n"));
    process.exit(1);
  }
  const [cmd, file] = a;
  if (cmd === "info") {
    const spec = resolve(dirname(fileURLToPath(import.meta.url)), "..", "spec", "VERSION");
    return dump({ engine: "javascript", name: "JavaScript", version: "0.1.0", spec: existsSync(spec) ? readFileSync(spec, "utf8").trim() : null,
      runtime: `Node ${process.versions.node}`, commands: ["info", "check", "stats", "outline", "conflicts", "revs", "fold", "merge", "compact"] });
  }
  if (cmd === "check") {
    const { problems, unchecked } = check(file);
    const openC = conflicts(readLines(file)).filter((c) => c.open);
    if (asJson) dump({ problems: problems.map(([line, message]) => ({ line, message })), unverified_quotes: unchecked, open_conflicts: openC.length });
    else {
      for (const [n, msg] of problems) console.log(`line ${n}: ${msg}`);
      console.log(`${problems.length} problems; ${unchecked.length} quotes not verified; ${openC.length} open conflicts`);
    }
    process.exit(problems.length ? 1 : 0);
  }
  if (cmd === "conflicts") {
    const cs = conflicts(readLines(file));
    if (asJson) return dump(cs);
    for (const c of cs) console.log(`${c.open ? "OPEN    " : "resolved"} ${c.id} ${c.fields.join(", ")}: lines ${c.lines[0]} (${c.by[0]}) and ${c.lines[1]} (${c.by[1]}), revs ${c.revs.join(" ")}`);
    return;
  }
  if (cmd === "revs") {
    const rs = revs(readLines(file), a[2]);
    if (asJson) return dump(rs);
    for (const r of rs) console.log(`${r.rev}  line ${r.line}  ${r.by}  ${r.at}  ${r.fields.join(", ") || "created"}`);
    return;
  }
  if (cmd === "fold") return dump(load(file).state);
  if (cmd === "merge") return merge(a[1], a[2], a[3]);
  if (cmd === "compact") return compact(a[1], a[2], a.includes("--log") ? a[a.indexOf("--log") + 1] : null);
  if (cmd === "stats") {
    const st = stats(readLines(file));
    if (asJson) return dump(st);
    console.log("lines", st.lines, "records", st.records);
    console.log("by type (live):", reprDict(st.live_by_type));
    console.log("lines by agent:", reprDict(st.lines_by_agent));
    return;
  }
  if (cmd === "outline") {
    const text = outline(load(file).state, a.includes("--quotes"));
    return asJson ? dump({ markdown: text }) : console.log(text);
  }
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
