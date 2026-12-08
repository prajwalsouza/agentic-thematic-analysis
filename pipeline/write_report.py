#!/usr/bin/env python3
"""After the tree: say where each source comes from, then write the report that answers the study's questions.

    .venv/bin/python pipeline/write_report.py classify chicken-biryani --prompts recipes
    .venv/bin/python pipeline/write_report.py write chicken-biryani --prompts recipes

classify  one call sees each source's title, site and the style its search recorded (never its text or anyone's
          codes) and gives it a region, a tradition and an approach. They are written to the study's file as
          variables of the sources (param lines and source attrs), so the viewer can filter and compare by region.
write     one call sees the study's questions, the tag tree with how many sources use each tag and from which
          regions, the sources' regions, and a few excerpts per tag. It writes the report: sections, paragraphs and
          sentences, each finding citing the tags and excerpts it rests on (spec: report). Citations that point at
          nothing are dropped and counted. A report written again replaces the earlier one with new lines.

Both calls go through the same engines as the rest of the pipeline (code_advice.py) and are recorded in data/runs/.
"""
import argparse
import csv
import hashlib
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import code_advice as ca
import method as methods
from runlog import RunLog

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "data"


def fold(path):
    recs, lines = {}, path.read_text(encoding="utf-8").splitlines()
    for line in lines:
        if line.strip() and not line.startswith("//"):
            r = json.loads(line)
            recs.setdefault(r["id"], {}).update(r)
    return recs


def append(path, records):
    with path.open("a", encoding="utf-8") as fh:
        for r in records:
            fh.write(json.dumps({k: v for k, v in r.items() if v is not None}, ensure_ascii=False) + "\n")


def agent(aid, name, prompt, about, a, at):
    p = ca.PROMPTS / prompt
    tool = {"codex": "codex exec", "claude": "claude -p", "fake": "a stand-in that answers without a model"}[ca.ENGINE]
    return {"type": "agent", "id": aid, "kind": "model", "name": name, "model": a.model, "effort": a.effort, "tool": tool, "about": about,
            "prompt": {"path": str(p.relative_to(ROOT)), "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}, "by": "tool:thematic", "at": at}


def project_of(recs):
    return recs.get("project", {})


def sources_of(recs):
    return {r["id"]: r for r in recs.values() if r.get("type") == "source" and r.get("status") not in ("retired", "rejected")}


def cmd_classify(a):
    f = DATA / "thematic" / f"{a.study}.thematic.jsonl"
    recs = fold(f)
    srcs = sources_of(recs)
    lines = "\n".join(f"{sid} | {s.get('title', '')} | {(s.get('attrs') or {}).get('site', '')} | {(s.get('attrs') or {}).get('variant', '')} | {(s.get('attrs') or {}).get('language', '')}"
                      for sid, s in sorted(srcs.items()))
    schema = f"classify-sources-{a.study}.schema.json"
    if not (HERE / "schemas" / schema).exists():
        sys.exit(f"no region list for {a.study}: write pipeline/schemas/{schema} first")
    st = {"id": "classify", "does": "classify", "unit": "all", "sees": ["source"], "context": "fresh"}
    prompt = (ca.PROMPTS / "classify-sources.md").read_text().format(rule=methods.rule(st, terms=("recipe", "recipes")).replace(
        "the recipe itself", "each recipe's title, site and style (not its text)"), name=project_of(recs).get("name", a.study), sources=lines)
    rl = RunLog(DATA / "runs", "classify", a.study, a.model, a.effort, ca.PROMPTS / "classify-sources.md", tasks=[("classify", "Where each recipe comes from")],
                about=f"{len(srcs)} recipes, one call", engine=ca.ENGINE)
    log = rl.task("classify", "Where each recipe comes from", kind="sources", rows=[{"id": k, "title": v.get("title")} for k, v in srcs.items()])
    t0 = time.time()
    out = ca.call_model(prompt, schema, a.model, a.effort, log=log)
    got = {x["id"]: x for x in out["sources"] if x["id"] in srcs}
    log("task.result", kind="sources", rows=list(got.values()))
    log("task.done", seconds=round(time.time() - t0))
    at = ca.now()
    regions = json.loads((HERE / "schemas" / schema).read_text())["properties"]["sources"]["items"]["properties"]["region"]["enum"]
    new = [agent("model:luna-classify", "Region and tradition", "classify-sources.md",
                 "Read each source's title, site and the style its search recorded, and said which region and tradition its version comes from.", a, at),
           {"type": "param", "id": "p:region", "of": "source", "key": "attrs.region", "label": "Region", "kind": "nominal",
            "levels": [r for r in regions if r in {x["region"] for x in got.values()}], "about": "Where this version of the dish comes from, read from the search's description", "by": "model:luna-classify", "at": at},
           {"type": "param", "id": "p:tradition", "of": "source", "key": "attrs.tradition", "label": "Tradition", "kind": "text",
            "about": "The named tradition or style, in the description's words", "by": "model:luna-classify", "at": at},
           {"type": "param", "id": "p:approach", "of": "source", "key": "attrs.approach", "label": "Approach", "kind": "nominal",
            "levels": ["traditional", "adapted", "quick"], "about": "Whether the version is presented as a tradition, an adaptation or a quick version", "by": "model:luna-classify", "at": at}]
    for sid, x in got.items():
        attrs = {**(srcs[sid].get("attrs") or {}), "region": x["region"], "tradition": x["tradition"] or None, "approach": x["approach"]}
        new.append({"type": "source", "id": sid, "attrs": {k: v for k, v in attrs.items() if v is not None}, "inputs": [sid], "by": "model:luna-classify", "at": at})
    append(f, new)
    rl.done(classified=len(got), missing=len(srcs) - len(got))
    print(f"classified {len(got)} of {len(srcs)} sources: " + ", ".join(f"{k} {v}" for k, v in Counter(x["region"] for x in got.values()).most_common()))


def cmd_write(a):
    f = DATA / "thematic" / f"{a.study}.thematic.jsonl"
    d = ca.ADVICE / a.study
    recs = fold(f)
    srcs = sources_of(recs)
    tree = json.loads((d / "tree.json").read_text())
    asg = json.loads((d / "assignments.json").read_text())
    items = {i["key"]: i for i in ca.load_items(a.study)}
    nodes = {n["id"]: n for n in ca.nodes_of(tree)}
    kids = defaultdict(list)
    for n in nodes.values():
        kids[n.get("parent") or ""].append(n["id"])
    below = {}
    def under(nid):
        if nid not in below:
            below[nid] = {nid}.union(*[under(k) for k in kids.get(nid, [])])
        return below[nid]
    direct = defaultdict(list)
    for k, r in asg.items():
        if r.get("tag") in nodes and k in items:
            direct[r["tag"]].append(k)
    region = {sid.removeprefix("s:"): (s.get("attrs") or {}).get("region", "Not stated") for sid, s in srcs.items()}
    n_src = len(srcs)
    rows = []
    for n, depth in ca.walk(tree):
        keys = [k for t in under(n["id"]) for k in direct.get(t, [])]
        recipes = {items[k]["video"] for k in keys}
        regs = Counter(region.get(v, "Not stated") for v in recipes)
        rows.append(f"{'  ' * depth}{n['id']} | {n['name']} | {len(keys)} | {len(recipes)} of {n_src} | "
                    f"{', '.join(f'{r} {c}' for r, c in regs.most_common()) or 'none'} | {n.get('definition', '')}")
    src_lines = "\n".join(f"{sid.removeprefix('s:')} | {s.get('title', '')} | {(s.get('attrs') or {}).get('region', '')} | {(s.get('attrs') or {}).get('tradition', '')} | {(s.get('attrs') or {}).get('approach', '')}"
                          for sid, s in sorted(srcs.items()))
    ev = []
    for nid in nodes:
        ks = direct.get(nid, [])
        pick = ca.spread(sorted(ks, key=lambda k: (asg[k].get("fit") != "good", k)), a.per_tag, key=lambda k: items[k]["video"]) if ks else []
        for k in pick:
            it = items[k]
            ev.append(f"{k} | {it['advice']} | \"{it['quote']}\" | {it['video']}  [{nid}]")
    prompt = (ca.PROMPTS / "write-report.md").read_text().format(
        rule=methods.rule({"id": "write", "does": "write", "unit": "all", "sees": ["project", "code", "excerpt"], "context": "fresh"}, terms=("recipe", "recipes")),
        name=project_of(recs).get("name", a.study), n_sources=n_src, n_items=len(items), questions=ca.study_questions(a.study),
        tree="\n".join(rows), sources=src_lines, evidence="\n".join(ev))
    print(f"{ca.now()} writing the report from {len(nodes)} tags, {len(ev)} excerpts shown ({len(prompt):,} chars) with {a.model} ({a.effort})", flush=True)
    rl = RunLog(DATA / "runs", "write", a.study, a.model, a.effort, ca.PROMPTS / "write-report.md", tasks=[("write", "Write the report")],
                about=f"one call over {len(nodes)} tags and {len(ev)} excerpts", engine=ca.ENGINE)
    for attempt in range(1, 4):
        tid = "write" if attempt == 1 else f"write-{attempt}"
        if attempt > 1:
            rl.add_tasks(1)
        log = rl.task(tid, "Write the report" + (f", try {attempt}" if attempt > 1 else ""), kind="report", questions=ca.study_questions(a.study))
        t0 = time.time()
        out = ca.call_model(prompt, "write-report.schema.json", a.model, a.effort, timeout=3600, log=log)
        n_sent = sum(len(p["sentences"]) for s in out.get("sections", []) for p in s["paragraphs"])
        log("task.result", kind="report", sections=[s["heading"] for s in out.get("sections", [])], sentences=n_sent, notes=out.get("notes"))
        log("task.done", seconds=round(time.time() - t0))
        if n_sent >= 8:
            break
        print(f"{ca.now()} report try {attempt} came back with {n_sent} sentences; asking again", flush=True)
    else:
        rl.done(status="failed")
        sys.exit("the report came back nearly empty three times")
    at = ca.now()
    new = [agent("model:luna-write", "Report writing", "write-report.md",
                 "Read the questions, the tag tree with its counts by region and samples of the evidence, and wrote the report, citing the tags and excerpts behind each finding.", a, at)]
    keep, dropped, ids = set(), 0, []
    for si, s in enumerate(out["sections"], 1):
        sid = f"r:{si}"
        new.append({"type": "report", "id": sid, "kind": "section", "parent": None, "order": si, "text": s["heading"],
                    "answers": [q for q in s.get("answers", []) if isinstance(q, int) and q > 0] or None, "by": "model:luna-write", "at": at})
        ids.append(sid)
        for pi, p in enumerate(s["paragraphs"], 1):
            pid = f"{sid}.{pi}"
            new.append({"type": "report", "id": pid, "kind": "paragraph", "parent": sid, "order": pi, "by": "model:luna-write", "at": at})
            ids.append(pid)
            for ti, t in enumerate(p["sentences"], 1):
                cites = [f"c:{c}" for c in t["cite_tags"] if c in nodes] + [f"x:{k}" for k in t["cite_practices"] if k in items]
                dropped += len(t["cite_tags"]) + len(t["cite_practices"]) - len(cites)
                tid = f"{pid}.{ti}"
                new.append({"type": "report", "id": tid, "kind": "sentence", "parent": pid, "order": ti, "text": t["text"], "role": t["role"],
                            "cites": cites or None, "inputs": cites or None, "by": "model:luna-write", "at": at})
                ids.append(tid)
    keep = set(ids)
    for rid, r in recs.items():  # a report written again replaces the old one: blocks it no longer has are retired
        if r.get("type") == "report" and rid not in keep and r.get("status") != "retired":
            new.append({"type": "report", "id": rid, "status": "retired", "why": "Replaced by a newly written report", "by": "model:luna-write", "at": at})
    append(f, new)
    rl.done(sections=len(out["sections"]), sentences=sum(1 for r in new if r.get("kind") == "sentence"), dropped_citations=dropped)
    print(f"report: {len(out['sections'])} sections, {sum(1 for r in new if r.get('kind') == 'sentence')} sentences; {dropped} citations to nothing were dropped")
    (d / "report.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["classify", "write"])
    ap.add_argument("study")
    ap.add_argument("--prompts", default="recipes")
    ap.add_argument("--engine", choices=["codex", "claude", "fake"], default="codex")
    ap.add_argument("--model", default="gpt-6-luna")
    ap.add_argument("--effort", default="medium")
    ap.add_argument("--per-tag", type=int, default=3, help="excerpts shown per tag, spread across recipes")
    a = ap.parse_args()
    ca.ENGINE = a.engine
    ca.PROMPTS = HERE / "prompts" / a.prompts
    if a.engine == "claude" and a.model == "gpt-6-luna":
        a.model = "claude-sonnet-5-5"
    {"classify": cmd_classify, "write": cmd_write}[a.step](a)


if __name__ == "__main__":
    main()
