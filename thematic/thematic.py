#!/usr/bin/env python3
"""Reference reader and tools for Thematic 0.1 files (.thematic.jsonl). See SPEC.md.

Usage:
  python3 thematic.py check FILE                      validate; report problems, stale files and open conflicts
  python3 thematic.py stats FILE                      counts per record type and per agent
  python3 thematic.py outline FILE [--quotes]         print the Outline view as Markdown, with deep links
  python3 thematic.py conflicts FILE                  list concurrent edits to the same field (open and resolved)
  python3 thematic.py revs FILE ID                    every line of one record with its revision (to use as a base)
  python3 thematic.py merge A B OUT                   union of two copies: A's lines, then B's lines A lacks
  python3 thematic.py compact FILE OUT [--log REF]    one line per live record; REF names where the full log lives
  python3 thematic.py fold FILE                       print the current state of every record as JSON
  python3 thematic.py audit FILE [--runs DIR]         check the declared method, and the run logs against it
  python3 thematic.py from-advice CREATOR OUT         build a Thematic file from code_advice.py output

check, conflicts, revs, stats, outline and audit accept --json, which prints the same result as JSON. Every reference
implementation (Python, JavaScript, Rust) gives the same JSON for the same file; tests/conformance checks that.
audit is so far only in this reader.
"""
import hashlib
import re
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

TYPES = {"project", "agent", "source", "excerpt", "code", "assign", "link", "note", "report", "param", "view"}
PARAM_KINDS = {"binary", "nominal", "multi", "ordinal", "rank", "count", "ratio", "interval", "proportion",
               "duration", "date", "datetime", "text"}
ALIASES = {"number": "ratio", "category": "nominal", "boolean": "binary"}
ISO_DUR = re.compile(r"^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$")


ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,]\d{1,6})?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)?)?$")


def iso_date(v):
    """True for an ISO 8601 date or date and time (YYYY-MM-DD, optionally THH:MM[:SS[.ffffff]] and Z or an offset).
    Written out rather than left to datetime.fromisoformat, whose rules differ between Python versions."""
    m = ISO_DATE.match(str(v))
    if not m:
        return False
    y, mo, d = int(m[1]), int(m[2]), int(m[3])
    h, mi, se = (int(x) if x else 0 for x in (m[4], m[5], m[6]))
    if not (1 <= mo <= 12 and d >= 1 and h <= 23 and mi <= 59 and se <= 59):
        return False
    import calendar
    return d <= calendar.monthrange(y, mo)[1]


def level_values(prm):
    return [lv["value"] if isinstance(lv, dict) else lv for lv in prm.get("levels", [])]


def duration_seconds(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    m = ISO_DUR.match(str(v))
    if not m or not any(m.groups()):
        return None
    d, h, mi, s = (float(x) if x else 0.0 for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


def invalid(prm, v):
    """Return why v is not a valid value for this param, or None."""
    k = ALIASES.get(prm["kind"], prm["kind"])
    lv = level_values(prm)
    isnum = isinstance(v, (int, float)) and not isinstance(v, bool)
    if k == "binary":
        ok = isinstance(v, bool) or (len(lv) == 2 and v in lv)
        return None if ok else "not true/false or one of two levels"
    if k in ("nominal", "ordinal"):
        if isinstance(v, (list, dict)):
            return "a single value is expected"
        return None if not lv or v in lv else "not among levels"
    if k == "multi":
        if not isinstance(v, list):
            return "a list is expected"
        return None if not lv or all(x in lv for x in v) else "a value is not among levels"
    if k in ("rank", "count"):
        if not isnum or v != int(v) or v < (1 if k == "rank" else 0):
            return f"not a whole number ≥ {1 if k == 'rank' else 0}"
    elif k == "ratio":
        if not isnum or v < 0:
            return "not a number ≥ 0"
    elif k == "interval":
        if not isnum:
            return "not a number"
    elif k == "proportion":
        top = 100 if prm.get("unit") == "%" else 1
        if not isnum or not 0 <= v <= top:
            return f"not within 0–{top}"
    elif k == "duration":
        if duration_seconds(v) is None or duration_seconds(v) < 0:
            return "not seconds ≥ 0 or ISO 8601 duration"
    elif k in ("date", "datetime"):
        if not iso_date(v):
            return "not an ISO date"
        if k == "date" and len(str(v)) != 10:
            return "not YYYY-MM-DD"
    if isnum and (("min" in prm and v < prm["min"]) or ("max" in prm and v > prm["max"])):
        return "outside min/max"
    return None


def get_path(rec, key):
    cur = rec
    for part in key.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur
# the fields of each record type that name another record
REFS = {"excerpt": ["source"], "assign": ["excerpt", "code"], "code": ["parent"], "link": ["from", "to"], "note": ["on"], "report": ["parent", "cites"]}
HIDDEN = {"retired", "rejected"}


# ---------- reading ----------

META = {"type", "id", "by", "at", "inputs", "why", "base", "resolves", "_rev"}


def num(v):
    """A number as links show it: 12 not 12.0, 31 not 31.0, otherwise its shortest form."""
    return str(int(v)) if float(v).is_integer() else repr(float(v))


def lines_of(text):
    """Split a file into lines on newline only. U+2028 and other separators are legal inside JSON strings."""
    return [l[:-1] if l.endswith("\r") else l for l in text.split("\n")]


def rev_of(text):
    """A line's revision: the first 12 hex characters of SHA-256 of the line as stored."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def read_lines(path):
    """Yield (line_number, record) for every record line; each record carries its computed `_rev`."""
    for n, line in enumerate(lines_of(Path(path).read_text(encoding="utf-8")), 1):
        s = line.strip()
        if s and not s.startswith("//"):
            r = json.loads(s)
            r["_rev"] = rev_of(s)
            yield n, r


def fold(lines):
    """Apply the merge rule. Returns (state: id -> record, history: id -> [(line, raw)]). Duplicate lines are skipped."""
    state, history, seen = {}, defaultdict(list), set()
    for n, r in lines:
        if r.get("_rev") in seen:
            continue
        seen.add(r.get("_rev"))
        rid = r.get("id")
        history[rid].append((n, r))
        fields = {k: v for k, v in r.items() if k != "_rev"}
        if rid in state:
            cur = state[rid]
            for k, v in fields.items():
                if v is None:
                    cur.pop(k, None)
                else:
                    cur[k] = v
        else:
            state[rid] = {k: v for k, v in fields.items() if v is not None}
    return state, history


def conflicts(lines):
    """Concurrent edits: lines for one record with the same base that set the same field to different values."""
    by_id = defaultdict(list)
    for n, r in lines:
        by_id[r.get("id")].append((n, r))
    out = []
    for rid, ls in by_id.items():
        groups = defaultdict(list)
        for n, r in ls:
            if r.get("base"):
                groups[r["base"]].append((n, r))
        resolved = [set(r.get("resolves", [])) for _, r in ls if r.get("resolves")]
        for base, g in groups.items():
            for i in range(len(g)):
                for j in range(i + 1, len(g)):
                    (na, a), (nb, b) = g[i], g[j]
                    if a["_rev"] == b["_rev"]:
                        continue
                    keys = [k for k in a if k not in META and k in b and a[k] != b[k]]
                    if keys:
                        closed = any({a["_rev"], b["_rev"]} <= s for s in resolved)
                        out.append({"id": rid, "fields": keys, "lines": [na, nb], "revs": [a["_rev"], b["_rev"]],
                                    "by": [a.get("by"), b.get("by")], "open": not closed})
    return out


SCHEMES = {"youtube.com": "yt", "youtu.be": "yt"}


def deep_link(src, loc):
    """Build a link to the exact place a locator points to, following the conventions in SPEC.md."""
    if not src or not loc:
        return None
    if isinstance(loc, list):
        loc = loc[0]
    f = src.get("file") or {}
    base = src.get("url") or f.get("url") or f.get("path")
    if not base:
        return None
    kind = (src.get("kind") or "").lower()
    mime = f.get("mime", "")
    from urllib.parse import quote
    if "youtube.com" in base or "youtu.be" in base:
        return base + ("&" if "?" in base else "?") + f"t={int(loc['start'])}" if loc.get("start") is not None else base
    if "page" in loc and (kind == "pdf" or mime == "application/pdf" or base.lower().endswith(".pdf")):
        return f"{base}#page={loc['page']}"
    if "box" in loc and (kind == "image" or mime.startswith("image/")):
        x, y, w, h = (num(round(v * 100, 2)) for v in loc["box"])
        return f"{base}#xywh=percent:{x},{y},{w},{h}"
    if loc.get("start") is not None and (kind in ("audio", "video") or mime.startswith(("audio/", "video/"))):
        return f"{base}#t={num(loc['start'])}" + (f",{num(loc['end'])}" if loc.get("end") is not None else "")
    if loc.get("quote") and base.startswith("http"):
        return f"{base}#:~:text={quote(loc['quote'])}"
    if "lines" in loc:
        return f"{base}#line={loc['lines'][0]},{loc['lines'][1]}"
    if "line" in loc:
        return f"{base}#line={loc['line']}"
    return base


def where(loc):
    """A locator in words, for readers that cannot follow it."""
    if not loc:
        return ""
    if isinstance(loc, list):
        return "; ".join(where(x) for x in loc)
    parts = []
    if "page" in loc:
        parts.append(f"page {loc['page']}")
    if "line" in loc:
        parts.append(f"line {loc['line']}")
    if "lines" in loc:
        parts.append(f"lines {loc['lines'][0]}–{loc['lines'][1]}")
    if loc.get("start") is not None:
        s = loc["start"]
        parts.append(f"{int(s // 60)}:{int(s % 60):02d}")
    if "box" in loc:
        parts.append("region")
    if "sheet" in loc:
        parts.append(f"{loc['sheet']}!{loc.get('cells', '')}")
    if "field" in loc:
        parts.append(loc["field"])
    return ", ".join(parts)


def load(path):
    return fold(list(read_lines(path)))


def live(state, t):
    return [r for r in state.values() if r.get("type") == t and r.get("status") not in HIDDEN]


# ---------- views ----------

def tree(state):
    """Return (roots, children) of live codes, each list sorted by order then label."""
    codes = {r["id"]: r for r in live(state, "code")}
    children = defaultdict(list)
    for c in codes.values():
        p = c.get("parent")
        children[p if p in codes else None].append(c)
    for v in children.values():
        v.sort(key=lambda c: (c.get("order", 1e9), c.get("label", "")))
    return children[None], children


def counts(state):
    """code id -> (distinct excerpts, distinct sources), rolled up through descendants."""
    primary_only = next((p.get("counting", "primary") for p in live(state, "project")), "primary") == "primary"
    excerpts = {r["id"]: r for r in live(state, "excerpt")}
    direct = defaultdict(set)
    for a in live(state, "assign"):
        if a.get("excerpt") in excerpts and (a.get("primary", True) or not primary_only):
            direct[a["code"]].add(a["excerpt"])
    roots, children = tree(state)
    out = {}

    def walk(c):
        s = set(direct.get(c["id"], ()))
        for k in children.get(c["id"], []):
            s |= walk(k)
        out[c["id"]] = (len(s), len({excerpts[x].get("source") for x in s}))
        return s
    for r in roots:
        walk(r)
    return out


def outline(state, quotes=False):
    roots, children = tree(state)
    cnt = counts(state)
    excerpts = {r["id"]: r for r in live(state, "excerpt")}
    sources = {r["id"]: r for r in live(state, "source")}
    by_code = defaultdict(list)
    for a in live(state, "assign"):
        if a.get("excerpt") in excerpts:
            by_code[a["code"]].append((a, excerpts[a["excerpt"]]))
    proj = next(iter(live(state, "project")), {})
    out = [f"# {proj.get('name', 'Thematic outline')}", ""]
    if proj.get("about"):
        out.extend([proj["about"], ""])

    def walk(c, depth):
        n, s = cnt.get(c["id"], (0, 0))
        out.append(f"{'#' * min(depth + 2, 6)} {c.get('label')} · {n} ({s})")
        out.append("")
        if c.get("def"):
            out.extend([f"*{c['def']}*", ""])
        for a, x in sorted(by_code.get(c["id"], []), key=lambda t: sources.get(t[1].get("source"), {}).get("date", "")):
            src = sources.get(x.get("source"), {})
            line = f"- {x.get('say') or x.get('quote')}"
            if quotes and x.get("quote"):
                line += f" — \"{x['quote']}\""
            href = deep_link(src, x.get("loc")) or src.get("url")
            label = ", ".join(v for v in (src.get("date"), where(x.get("loc"))) if v) or "source"
            if href:
                line += f" ([{label}]({href}))"
            out.append(line + ("" if a.get("primary", True) else " *(also)*"))
        if by_code.get(c["id"]):
            out.append("")
        for k in children.get(c["id"], []):
            walk(k, depth + 1)
    for r in roots:
        walk(r, 0)
    return "\n".join(out)


# ---------- checks ----------

def check(path):
    problems, seen_type = [], {}
    lines = list(read_lines(path))
    # files written before the rename carry "sift" instead of "thematic"; both name the same format
    if not lines or lines[0][1].get("type") != "project" or not ({"thematic", "sift"} & set(lines[0][1])):
        problems.append((1, "first line must be a project record with a thematic version"))
    agents = {r["id"] for _, r in lines if r.get("type") == "agent"}
    ids = {r.get("id") for _, r in lines}
    for n, r in lines:
        if r.get("id") in seen_type and not r.get("base") and r.get("by", "").startswith("human:"):
            problems.append((n, f"{r['id']}: an interactive edit without base; concurrent edits cannot be checked"))
        for f in ("type", "id", "by", "at"):
            if f not in r:
                problems.append((n, f"missing {f}"))
        t = r.get("type")
        if t not in TYPES:
            problems.append((n, f"unknown type {t!r}"))
        if r.get("id") in seen_type and seen_type[r["id"]] != t:
            problems.append((n, f"id {r['id']} changes type from {seen_type[r['id']]} to {t}"))
        seen_type.setdefault(r.get("id"), t)
        if "by" in r and r["by"] not in agents:
            problems.append((n, f"by {r['by']!r} is not an agent"))
        for f in REFS.get(t, []) + ["inputs"]:
            vals = r.get(f) if isinstance(r.get(f), list) else [r.get(f)]
            for v in vals:
                if v is not None and v not in ids:
                    problems.append((n, f"{f} {v!r} does not exist"))
        if "at" in r and not iso_date(r["at"]):
            problems.append((n, f"at {r['at']!r} is not ISO 8601"))
    state, history = fold(lines)
    for c in live(state, "code"):  # cycles
        seen, p = {c["id"]}, c.get("parent")
        while p:
            if p in seen:
                problems.append((history[c["id"]][-1][0], f"code {c['id']} is in a cycle"))
                break
            seen.add(p)
            p = state.get(p, {}).get("parent")
    for x in live(state, "excerpt"):
        if not (x.get("quote") or x.get("say")):
            problems.append((history[x["id"]][-1][0], f"excerpt {x['id']} has neither quote nor say"))
    for prm in live(state, "param"):
        n = history[prm["id"]][-1][0]
        kind = ALIASES.get(prm.get("kind"), prm.get("kind"))
        if prm.get("of") not in ("source", "excerpt") or not prm.get("key") or kind not in PARAM_KINDS:
            problems.append((n, f"param {prm['id']} needs of (source|excerpt), key and a kind ({', '.join(sorted(PARAM_KINDS))})"))
            continue
        if kind == "ordinal" and not prm.get("levels"):
            problems.append((n, f"param {prm['id']}: ordinal needs levels in order"))
        miss = prm.get("missing", [])
        bad = Counter()
        for r in live(state, prm["of"]):
            v = get_path(r, prm["key"])
            if v is None or v in miss or kind == "text":
                continue
            why = invalid(prm, v)
            if why:
                bad[why] += 1
        for why, c in bad.items():
            problems.append((n, f"param {prm['id']}: {c} values {why}"))
    revs_of = defaultdict(list)
    for n, r in lines:
        for ref in ([r["base"]] if r.get("base") else []) + list(r.get("resolves", [])):
            if ref not in {x["_rev"] for _, x in history.get(r.get("id"), []) if _ < n}:
                problems.append((n, f"base/resolves {ref} is not an earlier line of {r.get('id')}"))
    here = Path(path).resolve().parent
    stale = []
    for s in live(state, "source"):
        f = s.get("file") or {}
        if f.get("path") and f.get("sha256"):
            fp = (here / f["path"])
            if fp.exists() and hashlib.sha256(fp.read_bytes()).hexdigest() != f["sha256"]:
                stale.append(s["id"])
                problems.append((history[s["id"]][-1][0], f"source {s['id']}: {f['path']} has changed since it was fingerprinted; its locators are stale"))
    unchecked = [x["id"] for x in live(state, "excerpt") if x.get("quote") and x.get("check") != "ok"]
    return problems, unchecked


# ---------- conversion from code_advice.py output ----------

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def from_advice(creator, out, data=None):
    here = Path(__file__).resolve().parents[1]
    data = Path(data) if data else here / "data"
    d = data / "advice" / creator
    tdir = data / "transcripts" / creator
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    lines = []

    def emit(_null=(), **r):  # empty values are left out, except a change to nothing, which is written as null
        lines.append({k: v for k, v in r.items() if k in _null or (v is not None and v != [] and v != {})})

    extracts = [json.loads(f.read_text()) for f in sorted((d / "extract").glob("*.json"))]
    tree_v1 = json.loads((d / "tree-proposed-v1.json").read_text()) if (d / "tree-proposed-v1.json").exists() else None
    tree_now = json.loads((d / "tree-proposed.json").read_text())
    asg_v1 = json.loads((d / "assignments-v1.json").read_text()) if (d / "assignments-v1.json").exists() else {}
    asg_now = json.loads((d / "assignments.json").read_text())
    name = json.loads(next(tdir.glob("*.json")).read_text()).get("creator_name") or creator
    model, effort = tree_now["model"], tree_now["effort"]
    run = json.loads((d / "method.json").read_text()) if (d / "method.json").exists() else {}
    tool = {"codex": "codex exec", "claude": "claude -p", "fake": "a stand-in that answers without a model"}.get(run.get("engine"), "codex exec")

    emit(type="project", id="project", thematic="0.1", name=f"Advice from {name} (@{creator})",
         question="What advice does this creator give, and how is it organised?",
         about="Advice from short videos, extracted and coded by small language models and checked against the transcripts.",
         counting="primary", terms={"source": ["video", "videos"], "excerpt": ["piece of advice", "pieces of advice"], "code": ["tag", "tags"]},
         origin={"from": f"data/links/{creator}.txt", "collector": "Instagram reels, listed by hand"}, method=run.get("method"), by="tool:thematic", at=now)
    p = here / "pipeline" / "prompts"
    emit(type="agent", id="tool:thematic", kind="tool", name="thematic.py converter",
         about="Wrote this file from the pipeline's outputs, without judgement of its own.", by="tool:thematic", at=now)
    emit(type="agent", id="tool:transcribe", kind="tool", name="Transcriber", tool="transcribe.py: yt-dlp audio, whisper.cpp large-v3-turbo",
         about="Turned each video's sound into timed text on this computer. The audio was deleted afterwards.", by="tool:thematic", at=now)
    # each step says what it did, so a reader can explain "Made by Tree revision" when someone points at it
    for aid, nm, pr, about in (
            ("model:luna-extract", "Advice extraction", "extract-advice.md", "Read each video's transcript and caption, and wrote down every piece of advice in it with the exact words it came from."),
            ("model:luna-tree", "Tree building", "build-tree.md", "Read all the advice and proposed a tree of tags to sort it into, with a definition for each tag."),
            ("model:luna-revise", "Tree revision", "revise-tree.md", "Looked at the advice that fit loosely or nowhere, and widened, renamed, split or added tags so the tree fits the advice better."),
            ("model:luna-assign", "Tag assignment", "assign-tags.md", "Placed each piece of advice on the one tag that fits it best, and said whether it fits well or only loosely.")):
        emit(type="agent", id=aid, kind="model", name=nm, model=model, effort=effort, tool=tool, about=about,
             prompt={"path": f"pipeline/prompts/{pr}", "sha256": sha(p / pr)}, by="tool:thematic", at=now)
    for pid, of, key, label, kind, extra in (
            ("p:date", "source", "date", "Posted", "date", {"about": "Upload date reported by Instagram"}),
            ("p:seconds", "source", "attrs.seconds", "Length", "duration", {"unit": "seconds", "precision": 0, "about": "End of the last transcript segment, not the platform's duration"}),
            ("p:likes", "source", "attrs.likes", "Likes", "count", {"unit": "likes", "scale": "log", "about": "Platform count when transcribed (21 Nov 2026)"}),
            ("p:comments", "source", "attrs.comments", "Comments", "count", {"unit": "comments", "scale": "log", "about": "Platform count when transcribed (21 Nov 2026)"}),
            ("p:words", "source", "attrs.words", "Spoken words", "count", {"unit": "words"}),
            ("p:kind", "excerpt", "attrs.kind", "Advice type", "nominal", {"levels": ["do", "dont", "principle", "exercise"]}),
            ("p:labels", "excerpt", "attrs.labels", "Reader's labels", "multi", {"about": "Free labels the extraction model gave each item; many distinct values"}),
            ("p:from", "excerpt", "loc.field", "Found in", "nominal", {"levels": ["caption"], "about": "caption when the advice is only in the caption; missing means spoken"}),
            ("p:at", "excerpt", "loc.start", "Time in video", "duration", {"unit": "seconds", "precision": 0}),
            ("p:check", "excerpt", "check", "Quote check", "binary", {"levels": ["ok", "mismatch"]})):
        emit(type="param", id=pid, of=of, key=key, label=label, kind=kind, **extra, by="tool:thematic", at=now)

    # sources and excerpts
    for e in extracts:
        t = json.loads((tdir / f"{e['id']}.json").read_text())
        sid = f"s:{e['id']}"
        emit(type="source", id=sid, kind="reel", title=(t.get("caption") or "").strip().split("\n")[0][:120] or e["id"],
             url=e["url"], date=f"{e['date'][:4]}-{e['date'][4:6]}-{e['date'][6:]}" if e.get("date") else None,
             text={"path": f"../transcripts/{creator}/{e['id']}.json"},
             attrs={"seconds": t.get("seconds"), "likes": t.get("likes"), "comments": t.get("comments"),
                    "words": e.get("words"), "language": t.get("language")},
             note=e.get("note"), by="tool:transcribe", at=now)
        for k, it in enumerate(e["items"]):
            loc = {"field": "caption"} if it["source"] == "caption" else \
                {"start": it.get("start"), "seg": [it["from"], it["to"]]}
            emit(type="excerpt", id=f"x:{e['id']}#{k + 1}", source=sid, loc=loc, quote=it["quote"],
                 check="ok" if it["quote_ok"] else "mismatch", say=it["advice"],
                 attrs={"kind": it["kind"], "why": it["why"] or None, "example": it["example"] or None,
                        "applies_to": it["applies_to"] or None, "labels": it["labels"]},
                 inputs=[sid], by="model:luna-extract", at=e["coded_at"])
        # read in full, by the extraction model, whether or not it found anything
        emit(type="source", id=sid, read=True, by="model:luna-extract", at=e["coded_at"])

    # videos listed or transcribed but not read yet: sources with no text, or text and no read mark, so any reader
    # can show what is still to come
    read_ids = {e["id"] for e in extracts}
    links = here / "data" / "links" / f"{creator}.txt"
    listed = []
    if links.exists():
        for ln in links.read_text(encoding="utf-8").split("\n"):
            m = re.search(r"/(?:reel|p|tv)/([\w-]+)", ln)
            if m and m.group(1) not in [v for v, _ in listed]:
                listed.append((m.group(1), ln.strip()))
    seen = set(read_ids)
    for vid, url in listed:
        if vid in seen:
            continue
        seen.add(vid)
        tf = tdir / f"{vid}.json"
        t = json.loads(tf.read_text()) if tf.exists() else {}
        emit(type="source", id=f"s:{vid}", kind="reel", title=(t.get("caption") or "").strip().split("\n")[0][:120] or vid, url=url,
             text={"path": f"../transcripts/{creator}/{vid}.json"} if tf.exists() else None, by="tool:transcribe" if tf.exists() else "tool:thematic", at=now)
    for tf in sorted(tdir.glob("*.json")):
        if tf.stem not in seen and not tf.name.startswith("._"):
            t = json.loads(tf.read_text())
            emit(type="source", id=f"s:{tf.stem}", kind="reel", title=(t.get("caption") or "").strip().split("\n")[0][:120] or tf.stem,
                 url=t.get("url"), text={"path": f"../transcripts/{creator}/{tf.name}"}, by="tool:transcribe", at=now)

    def key(k):
        return f"x:{k}"

    # tree v1, then its assignments, then the revision as merge lines, then new assignments
    def codes_of(tree):
        """Every node with its parent, its position among siblings and its kind. Trees are a flat list of nodes of
        any depth; older trees with three fixed levels (areas > themes > tags) are read the same way."""
        if "nodes" in tree:
            nodes = tree["nodes"]
        else:
            nodes = []
            for ar in tree["areas"]:
                nodes.append({"id": ar["id"], "parent": "", "name": ar["name"], "definition": ar["definition"]})
                for th in ar["themes"]:
                    nodes.append({"id": th["id"], "parent": ar["id"], "name": th["name"], "definition": th["definition"]})
                    nodes += [{"id": g["id"], "parent": th["id"], "name": g["name"], "definition": g["definition"]} for g in th["tags"]]
        has_kids = {n["parent"] for n in nodes if n["parent"]}
        seen = {}
        for n in nodes:
            order = seen[n["parent"] or ""] = seen.get(n["parent"] or "", 0) + 1
            yield n, n["parent"] or None, order - 1, "theme" if n["id"] in has_kids else "tag"

    def cid(i):
        return f"c:{i}"
    if tree_v1:
        for node, parent, order, kind in codes_of(tree_v1):
            emit(type="code", id=cid(node["id"]), label=node["name"], **{"def": node["definition"]}, kind=kind,
                 parent=cid(parent) if parent else None, order=order + 1, by="model:luna-tree", at=tree_v1["built_at"])
        for k, r in asg_v1.items():
            if r["tag"] != "none":
                emit(type="assign", id=f"a1:{k}", excerpt=key(k), code=cid(r["tag"]), fit=r["fit"], primary=True,
                     note=r["comment"] or None, inputs=[key(k), cid(r["tag"])], by="model:luna-assign", at=tree_v1["built_at"])
        def fields_of(node, parent, order, kind):
            return {"label": node["name"], "def": node["definition"], "kind": kind,
                    "parent": cid(parent) if parent else None, "order": order + 1}
        old_ids = {cid(n["id"]): fields_of(n, *rest) for n, *rest in codes_of(tree_v1)}
        new_ids = set()
        for node, parent, order, kind in codes_of(tree_now):
            c = cid(node["id"])
            new_ids.add(c)
            fields = fields_of(node, parent, order, kind)
            if c in old_ids:  # emit only what changed
                changed = {k: v for k, v in fields.items() if v != old_ids[c][k]}
                if changed:
                    what = "moved" if "parent" in changed else "widened or renamed" if {"label", "def"} & changed.keys() else "reordered"
                    emit(type="code", id=c, **changed, _null=tuple(k for k, v in changed.items() if v is None), by="model:luna-revise",
                         at=tree_now["built_at"], why=f"{what.capitalize()} in revision")  # a tag moved to the top says parent: null
            else:
                emit(type="code", id=c, **fields, by="model:luna-revise", at=tree_now["built_at"], why="Added in revision")
        for c in old_ids.keys() - new_ids:
            emit(type="code", id=c, status="retired", by="model:luna-revise", at=tree_now["built_at"], why="Merged in revision")
        for k in asg_v1:  # the v1 assignments are superseded by the v2 pass
            if asg_v1[k]["tag"] != "none":
                emit(type="assign", id=f"a1:{k}", status="retired", by="model:luna-assign", at=tree_now["built_at"],
                     why="Superseded by assignment to the revised tree")
        for ch in tree_now.get("changes", []):
            emit(type="note", id=f"n:rev{len(lines)}", on="project", text=ch, by="model:luna-revise", at=tree_now["built_at"])
    else:
        for node, parent, order, kind in codes_of(tree_now):
            emit(type="code", id=cid(node["id"]), label=node["name"], **{"def": node["definition"]}, kind=kind,
                 parent=cid(parent) if parent else None, order=order + 1, by="model:luna-tree", at=tree_now["built_at"])
    if tree_now.get("notes"):
        emit(type="note", id="n:tree", on="project", text=tree_now["notes"], by="model:luna-revise" if tree_v1 else "model:luna-tree",
             at=tree_now["built_at"])
    live_codes = {n["id"] for n, *_ in codes_of(tree_now)}
    for k, r in asg_now.items():
        if r["tag"] == "none":
            emit(type="note", id=f"n:unplaced:{k}", on=key(k), text=f"Fits no tag: {r['comment']}", by="model:luna-assign", at=now)
            continue
        emit(type="assign", id=f"a:{k}", excerpt=key(k), code=cid(r["tag"]), fit=r["fit"], primary=True,
             note=r["comment"] or None, inputs=[key(k), cid(r["tag"])], by="model:luna-assign", at=now)
        if r.get("also") in live_codes and r["also"] != r["tag"]:
            emit(type="assign", id=f"a:{k}+", excerpt=key(k), code=cid(r["also"]), primary=False,
                 inputs=[key(k), cid(r["also"])], by="model:luna-assign", at=now)
    links = d / "links.json"
    if links.exists():
        lk = json.loads(links.read_text())
        emit(type="agent", id="model:luna-links", kind="model", name="Theme links", model=lk["model"], effort=lk["effort"],
             tool=tool, about="Read the tree and the advice in each branch, and drew arrows between branches that lead to, support or depend on each other, citing advice as evidence.", prompt={"path": "pipeline/prompts/link-themes.md", "sha256": sha(p / "link-themes.md")}, by="tool:thematic", at=now)
        for i, l in enumerate(lk["links"]):
            emit(type="link", id=f"l:{i + 1}", **{"from": cid(l["from"]), "to": cid(l["to"])}, rel=l["rel"], why=l["why"],
                 inputs=[key(x) for x in l.get("evidence", []) if f"x:{x}" in {r.get('id') for r in lines}],
                 by="model:luna-links", at=lk["built_at"])
        emit(type="view", id="v:flow", kind="flow", title="How the advice fits together", depth=2, by="tool:thematic", at=now)
    named = {r["id"] for r in lines if r.get("type") == "agent"}
    for st in (run.get("method") or {}).get("stages", []):  # every agent the method names is introduced, even before it has written
        if st.get("agent") and st["agent"] not in named:
            named.add(st["agent"])
            emit(type="agent", id=st["agent"], kind="model", name=f"Stage {st['id']}", model=model, effort=effort, tool=tool,
                 about=f"Does the {st.get('does', st['id'])} stage of the method.", by="tool:thematic", at=now)
    Path(out).write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in lines) + "\n", encoding="utf-8")
    print(f"wrote {out}: {len(lines)} lines")


def merge(a, b, out):
    """Union of two copies of a file: every line of A, then the lines of B that A lacks (by rev), in B's order."""
    la = [l for l in lines_of(Path(a).read_text(encoding="utf-8")) if l.strip()]
    have = {rev_of(l.strip()) for l in la if not l.strip().startswith("//")}
    lb = [l for l in lines_of(Path(b).read_text(encoding="utf-8")) if l.strip() and not l.strip().startswith("//")
          and rev_of(l.strip()) not in have]
    Path(out).write_text("\n".join(la + lb) + "\n", encoding="utf-8")
    print(f"wrote {out}: {len(la)} lines from {a}, {len(lb)} new from {b}")


ORDER = ["project", "agent", "param", "source", "excerpt", "code", "assign", "link", "note", "report", "view"]


def compact(path, out, log_ref=None):
    """One line per live record, current state; the project line records what was compacted."""
    lines = list(read_lines(path))
    state, history = fold(lines)
    last = lines[-1][1]["_rev"] if lines else None
    recs = [r for r in state.values() if r.get("status") not in HIDDEN]
    recs.sort(key=lambda r: (ORDER.index(r["type"]) if r.get("type") in ORDER else 99))
    with open(out, "w", encoding="utf-8") as fh:
        for r in recs:
            r = {k: v for k, v in r.items() if k not in ("base", "resolves")}
            if r["type"] == "project":
                r["compacted"] = {"from": Path(path).name, "through": last, "lines": len(lines), **({"log": log_ref} if log_ref else {})}
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"wrote {out}: {len(recs)} records from {len(lines)} lines (through rev {last})")


COMMANDS = ["info", "check", "stats", "outline", "conflicts", "revs", "fold", "merge", "compact"]


def stats(lines):
    state, _ = fold(lines)
    return {"lines": len(lines), "records": len(state),
            "live_by_type": dict(Counter(r["type"] for r in state.values() if r.get("status") not in HIDDEN)),
            "lines_by_agent": dict(Counter(r["by"] for _, r in lines))}


def revs(lines, rid):
    return [{"rev": r["_rev"], "line": n, "by": r.get("by"), "at": r.get("at"), "fields": [k for k in r if k not in META]}
            for n, r in lines if r.get("id") == rid]


def dump(obj):
    print(json.dumps(obj, ensure_ascii=False, indent=1, sort_keys=True))


# ---------- method: how the study is worked, and whether the run logs show it was followed ----------

UNITS = {"query", "candidate", "source", "batch", "all"}
SEES = {"project", "source", "excerpt", "code", "assign", "link", "note"}
CONTEXTS = {"fresh", "shared"}
STEP_DOES = {"extract": "code", "tree": "structure", "assign": "place", "revise": "revise", "links": "link"}  # runs made one step at a time


def method_sha(method):
    """The method's fingerprint: SHA-256 of its JSON with sorted keys and no spaces."""
    return hashlib.sha256(json.dumps(method, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def method_problems(method, agents):
    """What is wrong with a declared method, as messages. An empty list means it is well formed."""
    out = []
    stages = method.get("stages") if isinstance(method, dict) else None
    if not isinstance(stages, list) or not stages:
        return ["method needs a list of stages"]
    ids = [st.get("id") for st in stages]
    for i, st in enumerate(stages):
        sid = st.get("id") or f"#{i + 1}"
        if not st.get("id"):
            out.append(f"stage {sid} has no id")
        elif ids.count(st["id"]) > 1:
            out.append(f"stage {sid} is named twice")
        if not st.get("does"):
            out.append(f"stage {sid} does not say what it does")
        if st.get("unit", "all") not in UNITS:
            out.append(f"stage {sid}: unit {st.get('unit')!r} is not one of {', '.join(sorted(UNITS))}")
        if st.get("unit") == "batch" and not (isinstance(st.get("batch"), int) and st["batch"] > 0):
            out.append(f"stage {sid}: a batch stage needs a batch size")
        for k in st.get("sees", []):
            if k not in SEES:
                out.append(f"stage {sid}: sees {k!r}, which is not a kind of record")
        if st.get("context", "fresh") not in CONTEXTS:
            out.append(f"stage {sid}: context {st.get('context')!r} is not fresh or shared")
        if "parallel" in st and not (isinstance(st["parallel"], int) and st["parallel"] >= 1):
            out.append(f"stage {sid}: parallel must be a whole number of 1 or more")
        if st.get("agent") and st["agent"] not in agents:
            out.append(f"stage {sid}: agent {st['agent']!r} is not in the file")
        for k in ("after", "with"):
            for ref in (st.get(k) if isinstance(st.get(k), list) else [st.get(k)] if st.get(k) else []):
                if ref not in ids:
                    out.append(f"stage {sid}: {k} {ref!r} is not a stage")
                elif ref == st.get("id"):
                    out.append(f"stage {sid} waits for itself")
        if "early" in st and not st.get("after"):
            out.append(f"stage {sid}: early needs after")
    deps = {st.get("id"): set(waits_for(stages, i)) for i, st in enumerate(stages)}  # loops in the order
    state = {}

    def visit(n):
        if state.get(n) == 1:
            return True
        if state.get(n) == 2:
            return False
        state[n] = 1
        loop = any(visit(d) for d in deps.get(n, ()) if d in deps)
        state[n] = 2
        return loop
    if any(visit(n) for n in deps):
        out.append("the stages wait for each other in a loop")
    return out


def waits_for(stages, i):
    """The stages that stage i waits for: its after, or the stage before it, and the stage it runs with."""
    st = stages[i]
    after = st.get("after", None if st.get("with") else (stages[i - 1].get("id") if i else None))
    return [x for x in (after if isinstance(after, list) else [after]) + [st.get("with")] if x]


def read_runs(runs_dir, study):
    """This study's run logs: (index entry, events) for each, oldest first."""
    d = Path(runs_dir)
    try:
        idx = json.loads((d / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    out = []
    for r in sorted(idx.get("runs", []), key=lambda r: r.get("started", "")):
        if r.get("creator") not in (None, study):
            continue
        f = d / r.get("events", "")
        if not f.is_file():
            continue
        evs = []
        for line in f.read_text(encoding="utf-8").splitlines():
            try:
                evs.append(json.loads(line))
            except ValueError:
                pass
        out.append((r, evs))
    return out


def audit(path, runs_dir=None):
    """Check the declared method, and with run logs whether each run kept to it."""
    lines = list(read_lines(path))
    state, history = fold(lines)
    project = state.get("project", {})
    method = project.get("method")
    agents = {r["id"] for r in live(state, "agent")}
    result = {"method": None, "problems": [], "runs": []}
    if not method:
        result["note"] = "the file declares no method, so there is nothing to check the work against"
        return result
    stages = method.get("stages", [])
    result["method"] = {"name": method.get("name"), "sha256": method_sha(method), "stages": [st.get("id") for st in stages]}
    result["problems"] += method_problems(method, agents)
    if not runs_dir or result["problems"]:
        return result
    by_id = {st["id"]: st for st in stages}
    by_does = {}
    for st in stages:
        by_does.setdefault(st.get("does"), st)
    study = Path(path).name.replace(".thematic.jsonl", "").replace(".sift.jsonl", "")
    for meta, evs in read_runs(runs_dir, study):
        start = next((e for e in evs if e.get("type") == "run.start"), {})
        step = start.get("step") or meta.get("step")
        rep = {"run": meta.get("id"), "step": step, "followed": None, "problems": []}
        if step == "run":
            got = (start.get("method") or {}).get("sha256")
            rep["followed"] = got == result["method"]["sha256"]
            if not rep["followed"]:
                rep["problems"].append("this run followed a different method than the one the file declares now")
        tasks, stage_t = {}, {}
        for e in evs:
            t = e.get("type", "")
            if t in ("stage.start", "stage.done"):
                stage_t.setdefault((e.get("stage"), t), e.get("t"))
                if t == "stage.start":
                    stage_t.setdefault((e.get("stage"), "done_before"), int(e.get("done_before") or 0))
            if not e.get("task"):
                continue
            k = tasks.setdefault(e["task"], {"stage": e.get("stage")})
            if t == "task.start":
                k.update(start=e.get("t"), input=e.get("input") or {}, stage=e.get("stage") or k["stage"])
            elif t in ("task.done", "task.failed", "task.skipped"):
                k["end"] = e.get("t")
        def stage_of(k):
            if k.get("stage") in by_id:
                return by_id[k["stage"]]
            return by_does.get(STEP_DOES.get(step))
        groups = defaultdict(list)
        for tid, k in tasks.items():
            st = stage_of(k)
            if st and k.get("start"):
                groups[st["id"]].append((tid, k))
        for sid, ks in groups.items():
            st = by_id[sid]
            if st.get("unit") == "source":
                for tid, k in ks:
                    srcs = k["input"].get("sources")
                    if srcs is None and step != "run":
                        srcs = [tid]  # one-step runs name each task after its source
                    if not isinstance(srcs, list) or len(srcs) != 1:
                        rep["problems"].append(f"stage {sid}: task {tid} was given {len(srcs) if isinstance(srcs, list) else 'no list of'} sources, not one")
            if st.get("unit") == "batch" and st.get("batch"):
                for tid, k in ks:
                    n = len(k["input"].get("rows") or [])
                    if n > st["batch"]:
                        rep["problems"].append(f"stage {sid}: task {tid} was given {n} excerpts, more than the batch of {st['batch']}")
            # most calls at once: walk the starts and ends in time order
            marks = sorted([(k["start"], 1) for _, k in ks] + [(k["end"], -1) for _, k in ks if k.get("end")], key=lambda m: (m[0], m[1]))
            cur = most = 0
            for _, d in marks:
                cur += d
                most = max(most, cur)
            if most > st.get("parallel", 1):
                rep["problems"].append(f"stage {sid}: {most} calls ran at once; the method allows {st.get('parallel', 1)}")
            # order: not before the stages it waits for, unless provisional
            if step == "run":
                first = min(k["start"] for _, k in ks)
                i = stages.index(st)
                after = st.get("after", None if st.get("with") else (stages[i - 1].get("id") if i else None))
                for a in (after if isinstance(after, list) else [after] if after else []):
                    done = stage_t.get((a, "stage.done"))
                    if done and first >= done:
                        continue
                    if st.get("early"):  # it may start once that many sources are done in the stage it waits for
                        ready = sum(1 for _, k in groups.get(a, []) if k.get("end") and k["end"] <= first)
                        ready += stage_t.get((a, "done_before"), 0)  # sources done in earlier runs
                        if ready >= st["early"]:
                            continue
                        rep["problems"].append(f"stage {sid} started after {ready} sources were done in stage {a}; its early allows {st['early']}")
                    else:
                        rep["problems"].append(f"stage {sid} started before stage {a} had finished")
        rep["tasks"] = sum(len(v) for v in groups.values())
        result["runs"].append(rep)
    return result


def main():
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    as_json = "--json" in a
    a = [x for x in a if x != "--json"]
    if a[0] == "info":
        spec = Path(__file__).resolve().parents[1] / "spec" / "VERSION"
        return dump({"engine": "python", "name": "Python", "version": "0.1.0", "spec": spec.read_text().strip() if spec.exists() else None,
                     "runtime": f"Python {sys.version.split()[0]}", "commands": COMMANDS})
    if a[0] == "check":
        problems, unchecked = check(a[1])
        open_c = [c for c in conflicts(list(read_lines(a[1]))) if c["open"]]
        if as_json:
            dump({"problems": [{"line": n, "message": m} for n, m in problems], "unverified_quotes": unchecked,
                  "open_conflicts": len(open_c)})
        else:
            for n, msg in problems:
                print(f"line {n}: {msg}")
            print(f"{len(problems)} problems; {len(unchecked)} quotes not verified; {len(open_c)} open conflicts")
        sys.exit(1 if problems else 0)
    if a[0] == "conflicts":
        cs = conflicts(list(read_lines(a[1])))
        if as_json:
            return dump(cs)
        for c in cs:
            print(f"{'OPEN    ' if c['open'] else 'resolved'} {c['id']} {', '.join(c['fields'])}: lines {c['lines'][0]} ({c['by'][0]}) and {c['lines'][1]} ({c['by'][1]}), revs {' '.join(c['revs'])}")
        return
    if a[0] == "revs":
        rs = revs(list(read_lines(a[1])), a[2])
        if as_json:
            return dump(rs)
        for r in rs:
            print(f"{r['rev']}  line {r['line']}  {r['by']}  {r['at']}  {', '.join(r['fields']) or 'created'}")
        return
    if a[0] == "fold":
        state, _ = load(a[1])
        return dump(state)
    if a[0] == "merge":
        return merge(a[1], a[2], a[3])
    if a[0] == "compact":
        return compact(a[1], a[2], a[a.index("--log") + 1] if "--log" in a else None)
    if a[0] == "stats":
        st = stats(list(read_lines(a[1])))
        if as_json:
            return dump(st)
        print("lines", st["lines"], "records", st["records"])
        print("by type (live):", st["live_by_type"])
        print("lines by agent:", st["lines_by_agent"])
    elif a[0] == "outline":
        text = outline(load(a[1])[0], quotes="--quotes" in a)
        return dump({"markdown": text}) if as_json else print(text)
    elif a[0] == "audit":
        res = audit(a[1], a[a.index("--runs") + 1] if "--runs" in a else None)
        bad = res["problems"] or any(r["problems"] for r in res["runs"])
        if as_json:
            dump(res)
        else:
            m = res["method"]
            print(f"method: {m['name'] or 'unnamed'} ({', '.join(m['stages'])}), sha256 {m['sha256'][:12]}" if m else f"method: none declared; {res['note']}")
            for p in res["problems"]:
                print(f"  {p}")
            for r in res["runs"]:
                verdict = f"{len(r['problems'])} problems" if r["problems"] else "kept to the method"
                print(f"run {r['run']} ({r['step']}, {r['tasks']} tasks): {verdict}")
                for p in r["problems"]:
                    print(f"  {p}")
        sys.exit(1 if bad else 0)
    elif a[0] == "from-advice":
        from_advice(a[1], a[2])


if __name__ == "__main__":
    main()
