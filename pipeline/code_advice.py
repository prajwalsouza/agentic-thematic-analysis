#!/usr/bin/env python3
"""Turn a creator's transcripts into a coded catalogue of their advice, structured as a tag tree.

Every model call is a fresh process with a strict output schema, in an empty scratch folder with no tools that reach
the study's data, so the model sees only the prompt. The engine is the Codex CLI (`codex exec`, the default, GPT-6 Luna
at medium effort), the Claude CLI (`claude -p`, --engine claude) or a stand-in that answers without a model
(--engine fake), for trying the pipeline and the viewer. Every prompt starts with the rule of its stage in the study's
method (see method.py), so the model is told what it sees and that other calls cannot see its work.

Steps (each resumable; outputs in data/advice/<creator>/, ignored by Git because they quote transcripts):
  extract   one call per video: every piece of advice, with an exact quote checked against the transcript
  tree      one call over all advice: propose a tag tree of any depth, as a flat list of nodes with parents
  revise    one call: improve the tree from unplaced and loosely fitting items (keeps the old version)
  assign    calls in batches: place every advice item on one or two tags of the tree
  links     one call: directed links between branches, for a flowchart
  report    write tree.json (tree + counts + items) and advice.md (readable catalogue)
  run       the whole method, stage by stage, as one recorded run: code each video blind, build the tree once enough
            are coded, place each video's advice as soon as it is read, revise, place again, link, report

The method is the one the study's Thematic file declares (project.method), else --method FILE, else
methods/blind-then-tree.json. It sets the order of the stages and how many calls run at once; --workers is used only
by the single steps, and only when the method does not set a stage's parallel.

Usage:
  .venv/bin/python pipeline/code_advice.py extract example-comedy-workshop --limit 5     pilot
  .venv/bin/python pipeline/code_advice.py extract example-comedy-workshop --workers 3
  .venv/bin/python pipeline/code_advice.py tree example-comedy-workshop
  .venv/bin/python pipeline/code_advice.py assign example-comedy-workshop
  .venv/bin/python pipeline/code_advice.py report example-comedy-workshop
  .venv/bin/python pipeline/code_advice.py run example-comedy-workshop --engine claude --model claude-sonnet-5-5
  THEMATIC_DATA=/tmp/try .venv/bin/python pipeline/code_advice.py run somebody --engine fake     a dry run elsewhere
"""
import argparse
import datetime as dt
import json
import os
import random
import re
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import method as methods
from runlog import RunLog

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = Path(os.environ.get("THEMATIC_DATA") or ROOT / "data")  # another folder for trial runs, so real studies stay untouched
TRANSCRIPTS = DATA / "transcripts"
ADVICE = DATA / "advice"
RUNS = DATA / "runs"  # what each run did, for the viewer's Live tab (see runlog.py)
ENGINE = "codex"
PROMPTS = HERE / "prompts"  # the prompt set; a study about other material uses its own folder (--prompts recipes)
METHOD, METHOD_FROM = None, None


def now():
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def norm(t):
    t = t.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"[^a-z0-9' ]", "", re.sub(r"\s+", " ", t.lower())).strip()


def call_model(prompt, schema, model, effort, timeout=1800, log=None):
    """One model call, as a fresh process that sees only the prompt, through the chosen engine."""
    return {"codex": codex, "claude": claude, "fake": fake}[ENGINE](prompt, schema, model, effort, timeout=timeout, log=log)


def claude(prompt, schema, model, effort, timeout=1800, log=None):
    """Run one call through `claude -p`: no tools, no MCP servers, no settings or memory files, no saved session,
    in an empty folder, so the model sees only the prompt."""
    if log:
        log("task.prompt", text=prompt)
    with tempfile.TemporaryDirectory() as tmp:
        cmd = ["claude", "-p", "--output-format", "json", "--json-schema", (HERE / "schemas" / schema).read_text(),
               "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", "",
               "--model", model, "--effort", effort]
        p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, cwd=tmp, timeout=timeout)
    try:
        res = json.loads(p.stdout)
    except ValueError:
        raise RuntimeError(f"claude exited {p.returncode}: {(p.stderr or p.stdout)[-400:]}")
    if res.get("is_error") or p.returncode != 0:
        raise RuntimeError(f"claude: {str(res.get('result') or p.stderr)[-400:]}")
    out = res.get("structured_output")
    if out is None:
        out = json.loads(res.get("result") or "{}")
    if log:
        log("task.model", item={"type": "agent_message", "text": json.dumps(out, ensure_ascii=False)[:4000]})
        u = res.get("usage") or {}
        log("task.usage", usage={"input_tokens": u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0),
                                 "cached_input_tokens": u.get("cache_read_input_tokens", 0), "output_tokens": u.get("output_tokens", 0)})
    return out


def fake(prompt, schema, model, effort, timeout=1800, log=None):
    """A stand-in for a model, for trying the pipeline and the viewer without calling one. It answers in the right
    shape from the prompt alone: lines of the transcript become advice, quoted word for word."""
    if log:
        log("task.prompt", text=prompt)
    time.sleep(random.uniform(1.0, 3.0))
    rnd = random.Random(hashlib_of(prompt))
    if schema.startswith("extract"):
        segs = [(int(m.group(1)), m.group(2)) for m in re.finditer(r"^\[(\d+)\] (.+)$", prompt, re.M)]
        segs = [x for x in segs if len(x[1].split()) >= 6]
        pick = rnd.sample(segs, min(len(segs), rnd.randint(1, 4))) if segs else []
        out = {"note": "", "items": [{"advice": " ".join(t.split()[:9]).rstrip(".,") + ".", "quote": " ".join(t.split()[:8]), "from": n, "to": n,
                                       "why": "", "example": "", "applies_to": "", "kind": rnd.choice(["do", "dont", "principle", "exercise"]),
                                       "labels": [rnd.choice(["voice", "audience", "craft", "habit", "nerves"])], "source": "transcript"} for n, t in sorted(pick)]}
    elif schema.startswith(("build", "revise")):
        names = ["Voice", "Audience", "Craft", "Habits", "Nerves"]
        nodes = [{"id": f"t{i + 1}", "parent": "", "name": nm, "definition": f"Advice about {nm.lower()}."} for i, nm in enumerate(names)]
        nodes += [{"id": f"t{i + 1}.{j + 1}", "parent": f"t{i + 1}", "name": f"{nm} {k}", "definition": f"{nm} advice, {k}."}
                  for i, nm in enumerate(names) for j, k in enumerate(["in practice", "as a principle"])]
        out = {"notes": "A stand-in tree.", "nodes": nodes, "changes": ["Stand-in revision."] if schema.startswith("revise") else []}
        if schema.startswith("build"):
            out.pop("changes")
    elif schema.startswith("assign"):
        tags = re.findall(r"^\s*(t\d+\.\d+)  ", prompt, re.M) or ["none"]
        keys = re.findall(r"^(\S+#\d+) \|", prompt, re.M)
        out = {"assignments": [{"key": k, "tag": rnd.choice(tags + ["none"] if rnd.random() < 0.1 else tags), "also": "",
                                "fit": rnd.choice(["good", "good", "loose"]), "comment": ""} for k in keys]}
    else:
        tops = re.findall(r"^(t\d+)  ", prompt, re.M)
        out = {"links": [{"from": a, "to": b, "rel": "leads to", "why": "Stand-in link.", "evidence": []} for a, b in zip(tops, tops[1:])]}
    if log:
        log("task.model", item={"type": "agent_message", "text": json.dumps(out)[:2000]})
        log("task.usage", usage={"input_tokens": len(prompt) // 4, "output_tokens": len(json.dumps(out)) // 4})
    return out


def hashlib_of(text):
    import hashlib
    return int(hashlib.sha256(text.encode()).hexdigest()[:8], 16)


def codex(prompt, schema, model, effort, timeout=1800, log=None):
    """Run one model call through `codex exec`. With a run log, the prompt, each event the tool reports (reasoning
    notes, the answer) and the token counts are recorded as they arrive. Codex sends the answer whole, not word by word."""
    if log:
        log("task.prompt", text=prompt)
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "out.json"
        cmd = ["codex", "exec", "--json", "-m", model, "-c", f'model_reasoning_effort="{effort}"', "--skip-git-repo-check",
               "-s", "read-only", "--output-schema", str(HERE / "schemas" / schema), "-o", str(out), "-C", tmp, "-"]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        p.stdin.write(prompt)
        p.stdin.close()
        timer = threading.Timer(timeout, p.kill)
        timer.start()
        try:
            for line in p.stdout:
                try:
                    ev = json.loads(line)
                except ValueError:
                    continue
                if not log:
                    continue
                item = ev.get("item") or {}
                if ev.get("type") == "item.completed" and item.get("type") in ("reasoning", "agent_message"):
                    log("task.model", item={"type": item["type"], "text": item.get("text", "")})
                elif ev.get("type") == "turn.completed":
                    log("task.usage", usage=ev.get("usage") or {})
            err = p.stderr.read()
            p.wait()
        finally:
            timer.cancel()
        if p.returncode != 0 or not out.exists():
            raise RuntimeError(f"codex exited {p.returncode}: {err[-400:]}")
        return json.loads(out.read_text())


# ---------- extract ----------

def extract_one(path, out_dir, model, effort, rl=None, stage=None, rule="", task_id=None):
    if rl and rl.skip(task_id or path.stem):
        return 0, 0
    v = json.loads(path.read_text())
    log = rl.task(task_id or v["id"], (v.get("caption") or v["id"]).strip().split("\n")[0][:80], stage=stage, sources=[v["id"]], kind="transcript", url=v.get("url"),
                  seconds=v.get("seconds"), words=len(v["text"].split()), caption=(v.get("caption") or "").strip()[:600],
                  segments=[{"n": i + 1, "start": sg.get("start"), "text": sg["text"]} for i, sg in enumerate(v["segments"])]) if rl else None
    segs = v["segments"]
    lines = "\n".join(f"[{i + 1}] {s['text']}" for i, s in enumerate(segs))
    prompt = rule + ((PROMPTS / "extract-advice.md").read_text()
              .replace("{creator_name}", v.get("creator_name") or "").replace("{creator}", v["creator"])
              .replace("{date}", v.get("date") or "").replace("{caption}", (v.get("caption") or "").strip())
              .replace("{transcript}", lines))
    t0 = time.time()
    try:
        res = call_model(prompt, "extract-advice.schema.json", model, effort, log=log)
    except Exception as e:
        if log:
            log("task.failed", error=str(e)[:400])
        raise
    for it in res["items"]:  # quote check: exact (normalised) words inside the cited segments (one segment of slack) or caption
        a, b = max(1, it["from"] - 1), min(len(segs), it["to"] + 1)
        where = (v.get("caption") or "") if it["source"] == "caption" else " ".join(s["text"] for s in segs[a - 1:b])
        it["quote_ok"] = bool(norm(it["quote"])) and norm(it["quote"]) in norm(where)
        it["start"] = segs[it["from"] - 1]["start"] if 1 <= it["from"] <= len(segs) else None
    rec = {"id": v["id"], "url": v["url"], "date": v.get("date"), "likes": v.get("likes"), "model": model, "effort": effort,
           "coded_at": now(), "seconds_taken": round(time.time() - t0), "words": len(v["text"].split()), **res}
    (out_dir / f"{v['id']}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1))
    if log:
        log("task.result", kind="quotes", rows=[{k: it.get(k) for k in ("advice", "quote", "from", "to", "source", "kind", "quote_ok", "labels")}
                                                for it in res["items"]])
        log("task.done", seconds=rec["seconds_taken"])
    return len(res["items"]), sum(i["quote_ok"] for i in res["items"])


def cmd_extract(a):
    out_dir = ADVICE / a.creator / "extract"
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted((TRANSCRIPTS / a.creator).glob("*.json"))
    files = [f for f in files if (not a.only or f.stem in a.only) and not (out_dir / f.name).exists()]
    def has_text(f):  # skip videos with neither speech nor a caption worth reading
        v = json.loads(f.read_text())
        return len(v["text"].split()) >= 15 or len((v.get("caption") or "").split()) >= 30
    files = [f for f in files if has_text(f)]
    if a.limit:
        files = files[: a.limit]
    print(f"{now()} extracting advice from {len(files)} videos with {a.model} ({a.effort}), {a.workers} at a time", flush=True)
    rl = RunLog(RUNS, "extract", a.creator, a.model, a.effort, PROMPTS / "extract-advice.md",
                tasks=[(f.stem, f.stem) for f in files], about=f"{len(files)} videos, {a.workers} at a time", engine=ENGINE)
    st = methods.stage(METHOD, "code") or {"id": "code", "unit": "source", "sees": ["source"]}
    rule = methods.rule(st, len(list((TRANSCRIPTS / a.creator).glob("*.json"))))
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        fut = {pool.submit(extract_one, f, out_dir, a.model, a.effort, rl, None, rule): f.stem for f in files}
        for f in as_completed(fut):
            try:
                n, ok = f.result()
                print(f"{now()} ok      {fut[f]}  items {n}  quotes ok {ok}/{n}", flush=True)
            except Exception as e:  # noqa: BLE001
                print(f"{now()} failed  {fut[f]}  {str(e)[:200]}", flush=True)
    rl.done(**{k: rl.counts[k] for k in ("done", "failed")})


# ---------- shared ----------

def load_items(creator):
    items = []
    for f in sorted((ADVICE / creator / "extract").glob("*.json")):
        r = json.loads(f.read_text())
        for k, it in enumerate(r["items"]):
            items.append({"key": f"{r['id']}#{k + 1}", "video": r["id"], "url": r["url"], "date": r["date"], **it})
    return items


def creator_name(creator):
    f = next((TRANSCRIPTS / creator).glob("*.json"))
    return json.loads(f.read_text()).get("creator_name") or creator


def nodes_of(tree):
    """The tree as a flat list of nodes {id, parent, name, definition}. Older trees were three fixed levels
    (areas > themes > tags); those are converted so earlier versions can still be read."""
    if "nodes" in tree:
        return tree["nodes"]
    out = []
    for ar in tree["areas"]:
        out.append({"id": ar["id"], "parent": "", "name": ar["name"], "definition": ar["definition"]})
        for th in ar["themes"]:
            out.append({"id": th["id"], "parent": ar["id"], "name": th["name"], "definition": th["definition"]})
            out += [{"id": g["id"], "parent": th["id"], "name": g["name"], "definition": g["definition"]} for g in th["tags"]]
    return out


def children_of(tree):
    kids = {}
    for n in nodes_of(tree):
        kids.setdefault(n["parent"] or "", []).append(n)
    return kids


def walk(tree):
    """Nodes in reading order, each with its depth (0 at the top)."""
    kids = children_of(tree)

    def go(pid, d):
        for n in kids.get(pid, []):
            yield n, d
            yield from go(n["id"], d + 1)
    return list(go("", 0))


def subtree(tree, nid):
    kids, out, stack = children_of(tree), [], [nid]
    while stack:
        x = stack.pop()
        out.append(x)
        stack += [k["id"] for k in kids.get(x, [])]
    return out


def walk_path(tree, nid):
    """The nodes from the top of the tree down to nid."""
    by_id = tags_of(tree)
    out = []
    while nid in by_id:
        out.append(by_id[nid])
        nid = by_id[nid]["parent"]
    return out[::-1]


def tree_text(tree, counts=None):
    out = []
    for n, d in walk(tree):
        count = f" [{counts.get(n['id'], 0)}]" if counts is not None else ""
        out.append(f"{'  ' * d}{n['id']}  {n['name']}{count}: {n['definition']}")
    return "\n".join(out)


def tags_of(tree):
    return {n["id"]: n for n in nodes_of(tree)}


def describe(tree):
    w = walk(tree)
    kids = children_of(tree)
    return f"{len(w)} nodes, {sum(1 for n, _ in w if n['id'] not in kids)} leaves, depth {1 + max(d for _, d in w)}"


# ---------- tree ----------

def study_questions(creator):
    """The study's questions from its Thematic file (project question and questions), one a line, for the prompts."""
    f = DATA / "thematic" / f"{creator}.thematic.jsonl"
    proj = {}
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get("type") == "project":
                proj.update(r)
    out = []
    def walk(qs, pre=""):
        for i, q in enumerate(qs or [], 1):
            text, kids = (q, []) if isinstance(q, str) else (q.get("text", ""), q.get("questions", []))
            out.append(f"{pre}{i}. {text}")
            walk(kids, f"{pre}{i}.")
    walk(proj.get("questions"))
    if not out and proj.get("question"):
        out.append(proj["question"])
    return "\n".join(out) or "(the study states no questions)"


def build_tree(a, items, rl, stage=None, rule="", task_id="tree"):
    """One call over the advice so far: propose a tree. Writes tree-proposed.json and returns the tree."""
    vids = {i["video"] for i in items}
    lines = "\n".join(f"{i['key']} | {i['advice']} | {', '.join(i['labels'])}" for i in items)
    prompt = rule + ((PROMPTS / "build-tree.md").read_text().replace("{n_videos}", str(len(vids)))
                     .replace("{creator_name}", creator_name(a.creator)).replace("{creator}", a.creator).replace("{items}", lines)
                     .replace("{questions}", study_questions(a.creator)))
    print(f"{now()} building tree from {len(items)} items ({len(prompt):,} chars) with {a.model} ({a.effort})", flush=True)
    for attempt in range(1, 4):  # a large call is sometimes answered with notes and no tree; ask again
        t0 = time.time()
        tid = task_id if attempt == 1 else f"{task_id}-{attempt}"
        log = rl.task(tid, "The whole tree" + (f", try {attempt}" if attempt > 1 else ""), stage=stage, kind="items", sources=sorted(vids), rows=[{"key": i["key"], "advice": i["advice"]} for i in items])
        if attempt > 1:
            rl.add_tasks(1)
        try:
            tree = call_model(prompt, "build-tree.schema.json", a.model, a.effort, timeout=3600, log=log)
        except Exception as e:
            log("task.failed", error=str(e)[:400])
            raise
        log("task.result", kind="nodes", rows=nodes_of(tree), notes=tree.get("notes"))
        log("task.done", seconds=round(time.time() - t0))
        if len(nodes_of(tree)) >= 5:
            break
        print(f"{now()} tree try {attempt} came back with {len(nodes_of(tree))} nodes; asking again", flush=True)
    else:
        raise RuntimeError("the tree came back nearly empty three times")
    tree.update({"model": a.model, "effort": a.effort, "built_at": now(), "seconds_taken": round(time.time() - t0), "from_items": len(items)})
    (ADVICE / a.creator / "tree-proposed.json").write_text(json.dumps(tree, ensure_ascii=False, indent=1))
    print(f"{now()} tree: {describe(tree)}", flush=True)
    return tree


def cmd_tree(a):
    items = load_items(a.creator)
    rl = RunLog(RUNS, "tree", a.creator, a.model, a.effort, PROMPTS / "build-tree.md", tasks=[("tree", "The whole tree")],
                about=f"{len(items)} pieces of advice from {len({i['video'] for i in items})} videos, in one call", engine=ENGINE)
    st = methods.stage(METHOD, "structure") or {"id": "tree", "unit": "all", "sees": ["excerpt"]}
    tree = build_tree(a, items, rl, None, methods.rule(st))
    rl.done(nodes=len(nodes_of(tree)), shape=describe(tree))
    print(tree_text(tree))


# ---------- revise ----------

def cmd_revise(a):
    """Revise the tree using the evidence from the last assignment (unplaced and loose items), then start a new version."""
    rl = RunLog(RUNS, "revise", a.creator, a.model, a.effort, PROMPTS / "revise-tree.md", tasks=[("revise", "Revise the tree")],
                about="from the advice that fit loosely or nowhere", engine=ENGINE)
    st = methods.stage(METHOD, "revise") or {"id": "revise", "unit": "all", "sees": ["code", "excerpt", "assign"]}
    try:
        new = revise_tree(a, rl, None, methods.rule(st))
    except RuntimeError as e:
        rl.done(status="failed")
        sys.exit(str(e))
    rl.done(nodes=len(new.get("nodes", [])), changes=len(new.get("changes", [])))
    print("\n".join(new["changes"]))


def spread(rows, n, key=None):
    """At most n rows, taken evenly through the list, or evenly across groups when key gives each row's group."""
    if len(rows) <= n:
        return rows
    if not key:
        return [rows[round(i * len(rows) / n)] for i in range(n)]
    groups = {}
    for r in rows:
        groups.setdefault(key(r), []).append(r)
    out, i = [], 0
    while len(out) < n:  # one from each group in turn, so a crowded tag cannot crowd out the rest
        for g in groups.values():
            if i < len(g) and len(out) < n:
                out.append(g[i])
        i += 1
    return out


def revise_tree(a, rl, stage=None, rule="", task_id="revise"):
    """One call: a new version of the tree from the advice that fit loosely or nowhere. The old files are kept beside it."""
    d = ADVICE / a.creator
    tree = json.loads((d / "tree.json").read_text())  # report output: tree with counts
    asg = json.loads((d / "assignments.json").read_text())
    items = {i["key"]: i for i in load_items(a.creator)}
    tags = tags_of(tree)
    rows = tree_text(tree, tree.get("counts", {})).split("\n")
    unplaced = [f"{items[k]['advice']} | {r['comment']}" for k, r in asg.items() if r["tag"] == "none"]
    loose = [f"{r['tag']} {tags[r['tag']]['name']} | {items[k]['advice']} | {r['comment']}"
             for k, r in asg.items() if r["fit"] == "loose" and r["tag"] in tags]
    unplaced, n_unplaced = spread(unplaced, 400), len(unplaced)  # a fair sample keeps the call small enough to answer in full
    loose, n_loose = spread(loose, 400, key=lambda x: x.split(" ", 1)[0]), len(loose)
    prompt = rule + ((PROMPTS / "revise-tree.md").read_text().replace("{creator_name}", creator_name(a.creator))
              .replace("{creator}", a.creator).replace("{n_items}", str(len(items))).replace("{tree}", "\n".join(rows)).replace("{questions}", study_questions(a.creator))
              .replace("{unplaced}", ("\n".join(unplaced) + (f"\n(a sample of {len(unplaced)} of {n_unplaced})" if n_unplaced > len(unplaced) else "")) or "(none)")
              .replace("{loose}", ("\n".join(loose) + (f"\n(a sample of {len(loose)} of {n_loose}, spread across tags)" if n_loose > len(loose) else "")) or "(none)"))
    v = 1 + max([int(p.stem.split("-v")[1]) for p in d.glob("tree-v*.json")] or [0])
    print(f"{now()} revising tree v{v} with {n_unplaced} unplaced and {n_loose} loose items ({len(unplaced)} and {len(loose)} shown)", flush=True)
    old_n = len(nodes_of(tree))
    for attempt in range(1, 4):  # a model sometimes answers a large call with its notes and no tree; such an answer is kept and asked again
        tid = task_id if attempt == 1 else f"{task_id}-{attempt}"
        t0 = time.time()
        log = rl.task(tid, "Revise the tree" + (f", try {attempt}" if attempt > 1 else ""), stage=stage, kind="tree",
                      rows=[{**n, "depth": dp, "count": tree.get("counts", {}).get(n["id"], 0)} for n, dp in walk(tree)], unplaced=unplaced, loose=loose)
        if attempt > 1:
            rl.add_tasks(1)
        try:
            new = call_model(prompt, "revise-tree.schema.json", a.model, a.effort, timeout=3600, log=log)
        except Exception as e:
            log("task.failed", error=str(e)[:400])
            raise RuntimeError(f"revision failed: {e}")
        log("task.result", kind="nodes", rows=new.get("nodes", []), changes=new.get("changes", []), notes=new.get("notes"))
        log("task.done", seconds=round(time.time() - t0))
        new.update({"model": a.model, "effort": a.effort, "built_at": now(), "seconds_taken": round(time.time() - t0),
                    "from_items": len(items), "revision_of": f"v{v}", "attempt": attempt})
        new_ids = {n["id"] for n in new.get("nodes", [])}
        orphans = [n["id"] for n in new.get("nodes", []) if n["parent"] and n["parent"] not in new_ids]
        if not (len(new_ids) < old_n * 0.6 or orphans or not any(not n["parent"] for n in new.get("nodes", []))):
            break
        bad = d / f"tree-revision-rejected-{attempt}.json"
        bad.write_text(json.dumps(new, ensure_ascii=False, indent=1))
        print(f"{now()} revision try {attempt} rejected: {len(new_ids)} nodes for a tree of {old_n}, {len(orphans)} with a missing parent ({bad.name})", flush=True)
    else:
        raise RuntimeError(f"{now()} revision rejected three times and nothing changed; the answers are in tree-revision-rejected-*.json")
    for name in ("tree-proposed.json", "assignments.json", "tree.json", "advice.md"):  # keep the old version beside the new
        p = d / name
        if p.exists():
            p.rename(d / f"{p.stem}-v{v}{p.suffix}")
    (d / "tree-proposed.json").write_text(json.dumps(new, ensure_ascii=False, indent=1))
    print(f"{now()} tree v{v + 1}: {describe(new)}", flush=True)
    return new


# ---------- links ----------

def cmd_links(a):
    """Propose directed links between themes for the Flow view."""
    rl = RunLog(RUNS, "links", a.creator, a.model, a.effort, PROMPTS / "link-themes.md", tasks=[("links", "Link the branches")],
                about="the branches, each with a few examples", engine=ENGINE)
    st = methods.stage(METHOD, "link") or {"id": "links", "unit": "all", "sees": ["code", "excerpt"]}
    res = link_tree(a, rl, None, methods.rule(st))
    rl.done(links=len(res["links"]))
    for l in res["links"]:
        print(f"{l['from']} --{l['rel']}--> {l['to']}")


def link_tree(a, rl, stage=None, rule="", task_id="links", per_theme=6):
    d = ADVICE / a.creator
    tree = json.loads((d / "tree-proposed.json").read_text())
    asg = json.loads((d / "assignments.json").read_text())
    items = {i["key"]: i for i in load_items(a.creator)}
    kids = children_of(tree)
    branches = [(n, d) for n, d in walk(tree) if n["id"] in kids]
    rows = []
    for n, depth in branches:
        rows.append(f"{'  ' * depth}{n['id']}  {n['name']}: {n['definition']}")
        inside = set(subtree(tree, n["id"]))
        rows += [f"{'  ' * depth}    {k} | {items[k]['advice']}" for k, r in asg.items() if r["tag"] in inside][:per_theme]
    prompt = rule + ((PROMPTS / "link-themes.md").read_text().replace("{creator_name}", creator_name(a.creator))
              .replace("{creator}", a.creator).replace("{themes}", "\n".join(rows)).replace("{questions}", study_questions(a.creator)))
    t0 = time.time()
    log = rl.task(task_id, "Link the branches", stage=stage, kind="tree", rows=[{**n, "depth": dp} for n, dp in branches])
    try:
        res = call_model(prompt, "link-themes.schema.json", a.model, a.effort, log=log)
    except Exception as e:
        log("task.failed", error=str(e)[:400])
        raise
    ids = {n["id"] for n, _ in branches}
    res["links"] = [l for l in res["links"] if l["from"] in ids and l["to"] in ids and l["from"] != l["to"]]
    res.update({"model": a.model, "effort": a.effort, "built_at": now(), "seconds_taken": round(time.time() - t0)})
    names = {n["id"]: n["name"] for n, _ in branches}
    log("task.result", kind="links", rows=[{**l, "from_name": names.get(l["from"]), "to_name": names.get(l["to"])} for l in res["links"]])
    log("task.done", seconds=res["seconds_taken"])
    (d / "links.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    return res


# ---------- assign ----------

def assign_batch(batch, tree, a, start=None, rl=None, task_id=None, rule=""):
    if rl and rl.skip(task_id):
        return []
    log = start() if start else None
    lines = "\n".join(f"{i['key']} | {i['advice']} | {i['applies_to'] or 'general'} | {i['quote']}" for i in batch)
    prompt = rule + ((PROMPTS / "assign-tags.md").read_text().replace("{creator_name}", creator_name(a.creator))
              .replace("{creator}", a.creator).replace("{tree}", tree_text(tree)).replace("{items}", lines))
    return call_model(prompt, "assign-tags.schema.json", a.model, a.effort, log=log)["assignments"]


def cmd_assign(a, size=60):
    tree = json.loads((ADVICE / a.creator / "tree-proposed.json").read_text())
    valid = set(tags_of(tree)) | {"none"}
    out_file = ADVICE / a.creator / "assignments.json"
    done = json.loads(out_file.read_text()) if out_file.exists() else {}
    if getattr(a, "redo", False) and done:  # start again from nothing; keep what was there for comparison
        out_file.rename(out_file.with_name(f"assignments-before-redo-{dt.datetime.now().strftime('%Y%m%d-%H%M%S')}.json"))
        done = {}
    todo = [i for i in load_items(a.creator) if i["key"] not in done]
    batches = [todo[k:k + size] for k in range(0, len(todo), size)]
    print(f"{now()} assigning {len(todo)} items in {len(batches)} batches", flush=True)
    rl = RunLog(RUNS, "assign", a.creator, a.model, a.effort, PROMPTS / "assign-tags.md",
                tasks=[(f"b{k + 1}", f"Batch {k + 1} of {len(batches)}") for k in range(len(batches))],
                about=f"{len(todo)} items in batches of {size}, {a.workers} at a time, on a tree of {describe(tree)}", engine=ENGINE)
    st = methods.stage(METHOD, "place") or {"id": "place", "unit": "batch", "sees": ["code", "excerpt"]}
    rule = methods.rule(st)
    names = {n["id"]: n["name"] for n in nodes_of(tree)}
    path_of = {n["id"]: [x["name"] for x in walk_path(tree, n["id"])] for n in nodes_of(tree)}
    logs, t_start = {}, {}

    def starter(k, b):
        def start():  # a batch is marked as started when a worker picks it up, not when it is queued
            t_start[id(b)] = time.time()
            logs[id(b)] = rl.task(f"b{k + 1}", f"Batch {k + 1} of {len(batches)}", kind="items",
                                  rows=[{"key": i["key"], "advice": i["advice"]} for i in b])
            return logs[id(b)]
        return start
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        fut = {pool.submit(assign_batch, b, tree, a, starter(k, b), rl, f"b{k + 1}", rule): b for k, b in enumerate(batches)}
        for f in as_completed(fut):
            keys = {i["key"] for i in fut[f]}
            log = logs.get(id(fut[f]))
            if log is None:  # skipped because the run is stopping
                continue
            try:
                got = [r for r in f.result() if r["key"] in keys and r["tag"] in valid]
                advice = {i["key"]: i["advice"] for i in fut[f]}
                log("task.result", kind="placements", rows=[{"key": r["key"], "advice": advice[r["key"]], "tag": r["tag"],
                                                             "tag_name": names.get(r["tag"]), "path": path_of.get(r["tag"], []),
                                                             "fit": r["fit"], "also": r["also"] or None, "comment": r["comment"]} for r in got])
                log("task.done", seconds=round(time.time() - t_start.get(id(fut[f]), time.time())))
                for r in got:
                    done[r["key"]] = {k: r[k] for k in ("tag", "also", "fit", "comment")}
                out_file.write_text(json.dumps(done, ensure_ascii=False, indent=1))
                print(f"{now()} ok      batch of {len(keys)}: {len(got)} valid", flush=True)
            except Exception as e:  # noqa: BLE001
                log("task.failed", error=str(e)[:400])
                print(f"{now()} failed  batch of {len(keys)}  {str(e)[:200]}", flush=True)
    left = len(load_items(a.creator)) - len(done)
    rl.done(assigned=len(done), left=left)
    print(f"{now()} {len(done)} assigned, {left} still without a tag (rerun to retry)", flush=True)


# ---------- report ----------

def cmd_report(a):
    d = ADVICE / a.creator
    tree = json.loads((d / "tree-proposed.json").read_text())
    asg = json.loads((d / "assignments.json").read_text())
    items = {i["key"]: i for i in load_items(a.creator)}
    tags = tags_of(tree)
    placed = {nid: [] for nid in tags}
    unplaced = []
    for key, r in asg.items():
        if key not in items:
            continue
        it = {k: items[key][k] for k in ("key", "video", "url", "date", "advice", "quote", "quote_ok", "source", "why",
                                          "example", "applies_to", "kind", "labels", "start")} | {"fit": r["fit"], "primary": True}
        if r["tag"] == "none":
            unplaced.append(it | {"comment": r["comment"]})
            continue
        placed[r["tag"]].append(it)
        if r["also"] in tags and r["also"] != r["tag"]:
            placed[r["also"]].append(it | {"primary": False})
    counts, videos = {}, {}
    for nid in tags:  # items placed on a node or anywhere below it (primary placements), and their videos
        inside = [i for x in subtree(tree, nid) for i in placed[x]]
        counts[nid] = len({i["key"] for i in inside if i["primary"]})
        videos[nid] = len({i["video"] for i in inside})
    tree["counts"], tree["videos"] = counts, videos
    tree["unplaced"] = unplaced
    tree["totals"] = {"items": len(items), "assigned": len(asg), "videos": len({i["video"] for i in items.values()}),
                      "quotes_ok": sum(i["quote_ok"] for i in items.values())}
    (d / "tree.json").write_text(json.dumps(tree, ensure_ascii=False, indent=1))

    def clock(s):
        return f"{int(s // 60)}:{int(s % 60):02d}" if s is not None else "caption"
    md = [f"# Advice from {creator_name(a.creator)} (@{a.creator})", "",
          f"{tree['totals']['items']} pieces of advice from {tree['totals']['videos']} videos, coded by {tree['model']} ({tree['effort']}). "
          "Counts are items (videos in brackets). Quotes are exact transcript words, checked automatically.", "", tree["notes"], ""]
    for n, depth in walk(tree):
        md += [f"{'#' * min(depth + 2, 6)} {n['name']} · {counts[n['id']]} ({videos[n['id']]})", "", f"*{n['definition']}*", ""]
        for i in sorted(placed[n["id"]], key=lambda x: x["date"] or ""):
            md.append(f"- {i['advice']} — \"{i['quote']}\" ([{i['date']}, {clock(i['start'])}]({i['url']})){'' if i['primary'] else ' *(also)*'}")
        if placed[n["id"]]:
            md.append("")
    if unplaced:
        md += ["## Not yet placed", ""] + [f"- {i['advice']} — {i['comment']}" for i in unplaced]
    (d / "advice.md").write_text("\n".join(md))
    print(f"wrote {d / 'tree.json'} and {d / 'advice.md'}: {len(asg)} of {len(items)} items placed, {len(unplaced)} unplaced")
    sys.path.insert(0, str(ROOT / "thematic"))
    import thematic  # noqa: E402  the Thematic file is the main output; tree.json and advice.md stay for quick reading
    (DATA / "thematic").mkdir(parents=True, exist_ok=True)
    out = DATA / "thematic" / f"{a.creator}.thematic.jsonl"
    if not out.exists() or made_by_pipeline(out):
        thematic.from_advice(a.creator, out, data=DATA)
    else:  # a study that began elsewhere (a search, an import): its file is kept, and the coding is added as new lines
        tmp = d / "coded.thematic.jsonl"
        thematic.from_advice(a.creator, tmp, data=DATA)
        n = merge_coding(tmp, out)
        print(f"added {n} lines of coding to {out}")


def made_by_pipeline(path):
    """Whether a Thematic file was written by this pipeline's converter (and so may be written again whole)."""
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if r.get("type") == "project":
            return r.get("by") == "tool:thematic"
    return False


def merge_coding(coded, study):
    """Append to the study's file every record of the coded file that is new or has changed, as new lines. Nothing
    already in the file is rewritten. The study keeps its own project line and sources; from the converter's source
    lines only what the coding adds is taken: the read mark, the numbered text the quotes point into, and the note."""
    def fold(path):
        recs = {}
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip() and not line.startswith("//"):
                r = json.loads(line)
                recs.setdefault((r.get("type"), r.get("id")), {}).update(r)
        return recs
    have, add, new = fold(study), [], fold(coded)
    META = {"type", "id", "by", "at", "inputs", "why", "base", "resolves", "status"}
    for (typ, rid), r in new.items():
        if typ == "project":
            continue
        if typ == "source":
            if (typ, rid) not in have:
                continue
            r = {"type": "source", "id": rid, **{k: r[k] for k in ("read", "text", "note") if k in r}, "by": r.get("by"), "at": r.get("at")}
        old = have.get((typ, rid), {})
        changed = {k: v for k, v in r.items() if k not in ("by", "at") and old.get(k) != v}
        if typ in ("code", "assign", "link", "excerpt"):  # a field the new version no longer has is removed (spec: null removes)
            changed.update({k: None for k in old if k not in META and k not in r and old.get(k) is not None})
            if old.get("status") == "retired" and "status" not in r:
                changed["status"] = None
        if changed:
            add.append({"type": typ, "id": rid, **changed, "by": r.get("by") or "tool:thematic", "at": r.get("at") or now()})
    # what the pipeline wrote before and the current coding no longer has is retired, never deleted
    made = {"tool:thematic"} | {k[1] for k, v in new.items() if k[0] == "agent"}
    for (typ, rid), old in have.items():
        if typ in ("code", "assign", "link") and (typ, rid) not in new and old.get("status") != "retired" and old.get("by") in made:
            add.append({"type": typ, "id": rid, "status": "retired", "why": "Not in the current version of the coding", "by": "tool:thematic", "at": now()})
    if add:
        with study.open("a", encoding="utf-8") as fh:
            for r in add:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    return len(add)


# ---------- run: the whole method ----------

def items_of(path):
    r = json.loads(Path(path).read_text())
    return [{"key": f"{r['id']}#{k + 1}", "video": r["id"], "url": r["url"], "date": r["date"], **it} for k, it in enumerate(r["items"])]


def cmd_run(a):
    """Carry out the study's method as one recorded run. Stages start in the method's order; a stage never runs more
    calls at once than its parallel; every call is a fresh process given only what its stage sees, with the stage's
    rule at the top of its prompt; and every answer is recorded the moment it arrives."""
    M = METHOD
    st = {k: methods.stage(M, k) for k in ("code", "structure", "place", "revise", "link", "describe", "write")}
    code, tst, pst, rst, lst = st["code"], st["structure"], st["place"], st["revise"], st["link"]
    if not code:
        sys.exit("the method has no stage that codes the sources")
    for x in M["stages"]:
        if x.get("does") not in st and x.get("does") != "search":  # a search stage was carried out by search.py before
            sys.exit(f"stage {x.get('id')} does {x.get('does')!r}; this pipeline can run code, structure, place, revise and link")
    d = ADVICE / a.creator
    out_dir = d / "extract"
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    for name in ("tree-proposed.json", "assignments.json", "tree.json", "advice.md", "links.json"):  # a run starts its own tree
        if (d / name).exists():
            (d / name).rename(d / f"{Path(name).stem}-before-run-{stamp}{Path(name).suffix}")
    (d / "method.json").write_text(json.dumps({"method": M, "from": METHOD_FROM, "engine": ENGINE, "prompts": str(PROMPTS.relative_to(ROOT)), "model": a.model, "effort": a.effort,
                                               "started": now()}, ensure_ascii=False, indent=1))
    every = sorted((TRANSCRIPTS / a.creator).glob("*.json"))
    def has_text(f):
        v = json.loads(f.read_text())
        return len(v["text"].split()) >= 15 or len((v.get("caption") or "").split()) >= 30
    readable = [f for f in every if has_text(f)]
    done_before = [f for f in readable if (out_dir / f.name).exists()]
    todo = [f for f in readable if not (out_dir / f.name).exists()]
    if a.limit:
        todo = todo[: a.limit]
    total = len(done_before) + len(todo)
    rl = RunLog(RUNS, "run", a.creator, a.model, a.effort, None, tasks=[(f"code:{f.stem}", f.stem) for f in todo],
                about=f"{M.get('name') or 'the method'}: {len(todo)} videos to read, {len(done_before)} read before",
                method={"sha256": methods.sha(M), "name": M.get("name"), "from": METHOD_FROM, "stages": M["stages"]}, engine=ENGINE)
    print(f"{now()} run {rl.id}: {M.get('name')}, {len(todo)} videos to read with {ENGINE} {a.model} ({a.effort})", flush=True)
    lock = threading.Lock()
    S = {"tree": None, "coded": len(done_before), "pending": [i for f in done_before for i in items_of(out_dir / f.name)],
         "asg": {}, "batches": 0, "placing": False}
    asg_file = d / "assignments.json"
    place_pool = ThreadPoolExecutor(max_workers=pst.get("parallel", 1)) if pst else None
    place_futs = []

    def place(batch, tid, tree, rule):
        if rl.skip(tid):
            return
        t0 = time.time()
        log = rl.task(tid, f"{len(batch)} pieces of advice from {len({i['video'] for i in batch})} videos", stage=pst["id"], kind="items",
                      rows=[{"key": i["key"], "advice": i["advice"]} for i in batch])
        try:
            got = assign_batch(batch, tree, a, rule=rule, start=lambda: log)
        except Exception as e:  # noqa: BLE001
            log("task.failed", error=str(e)[:400])
            print(f"{now()} failed  {tid}  {str(e)[:200]}", flush=True)
            return
        valid, keys = set(tags_of(tree)) | {"none"}, {i["key"] for i in batch}
        got = [r for r in got if r["key"] in keys and r["tag"] in valid]
        names = {n["id"]: n["name"] for n in nodes_of(tree)}
        advice = {i["key"]: i["advice"] for i in batch}
        log("task.result", kind="placements", rows=[{"key": r["key"], "advice": advice[r["key"]], "tag": r["tag"], "tag_name": names.get(r["tag"]),
                                                     "path": [x["name"] for x in walk_path(tree, r["tag"])], "fit": r["fit"],
                                                     "also": r["also"] or None, "comment": r["comment"]} for r in got])
        log("task.done", seconds=round(time.time() - t0))
        with lock:
            for r in got:
                S["asg"][r["key"]] = {k: r[k] for k in ("tag", "also", "fit", "comment")}
            asg_file.write_text(json.dumps(S["asg"], ensure_ascii=False, indent=1))
        print(f"{now()} placed  {tid}: {len(got)} of {len(batch)}", flush=True)

    def send_to_place(items, prefix="place"):
        if not (pst and S["tree"] and items):
            return
        if not S["placing"]:
            S["placing"] = True
            rl.stage(pst["id"], "place")
        rule = methods.rule(pst)
        size = pst.get("batch", 60)
        for k in range(0, len(items), size):
            S["batches"] += 1
            rl.add_tasks()
            place_futs.append(place_pool.submit(place, items[k:k + size], f"{prefix}:b{S['batches']}", S["tree"], rule))

    def make_tree(early):
        items = list(S["all"])
        rl.stage(tst["id"], "structure", early=early)
        rl.add_tasks()
        S["tree"] = build_tree(a, items, rl, tst["id"], methods.rule(tst, total, S["coded"]), task_id=f"tree:{'early' if early else 'all'}")
        rl.stage(tst["id"], "structure", "done", nodes=len(nodes_of(S["tree"])), from_videos=S["coded"], early=early)

    S["all"] = list(S["pending"])
    streaming = bool(pst and pst.get("with") == code["id"])
    early = tst.get("early") if tst else None
    rl.stage(code["id"], "code", done_before=len(done_before))
    rule = methods.rule(code, total)
    try:
        if tst and early and S["coded"] >= min(early, total) and S["all"]:
            make_tree(True)
        if streaming:
            send_to_place(S["pending"]); S["pending"] = []
        with ThreadPoolExecutor(max_workers=code.get("parallel", 1)) as pool:
            fut = {pool.submit(extract_one, f, out_dir, a.model, a.effort, rl, code["id"], rule, f"code:{f.stem}"): f for f in todo}
            for f in as_completed(fut):
                try:
                    n, ok = f.result()
                except Exception as e:  # noqa: BLE001
                    print(f"{now()} failed  {fut[f].stem}  {str(e)[:200]}", flush=True)
                    continue
                if not (out_dir / fut[f].name).exists():  # skipped because the run is stopping
                    continue
                S["coded"] += 1
                new = items_of(out_dir / fut[f].name)
                S["all"] += new
                S["pending"] += new
                print(f"{now()} coded   {fut[f].stem}: {n} pieces, {ok} quotes found ({S['coded']} of {total})", flush=True)
                if tst and early and not S["tree"] and S["coded"] >= min(early, total) and S["all"]:
                    make_tree(True)  # the readers keep reading meanwhile; their answers wait here
                if streaming and S["tree"]:
                    send_to_place(S["pending"]); S["pending"] = []
        rl.stage(code["id"], "code", "done", videos=S["coded"])
        if rl.stopping:
            raise KeyboardInterrupt
        if tst and not S["tree"] and S["all"]:
            make_tree(False)
        send_to_place(S["pending"]); S["pending"] = []
        for f in place_futs:
            f.result()
        if pst and S["placing"]:
            rl.stage(pst["id"], "place", "done", placed=len(S["asg"]))
        if rst and S["tree"] and not rl.stopping:
            cmd_report(a)  # the revision reads the counts from the report
            rl.stage(rst["id"], "revise")
            rl.add_tasks()
            S["tree"] = revise_tree(a, rl, rst["id"], methods.rule(rst, total, S["coded"]), task_id="revise")
            rl.stage(rst["id"], "revise", "done", nodes=len(nodes_of(S["tree"])))
            if rst.get("replace") and pst:
                S["asg"], S["placing"], place_futs[:] = {}, False, []
                send_to_place(list(S["all"]), "replace")
                for f in place_futs:
                    f.result()
                rl.stage(pst["id"], "place", "done", placed=len(S["asg"]), again=True)
        if lst and S["tree"] and not rl.stopping:
            rl.stage(lst["id"], "link")
            rl.add_tasks()
            link_tree(a, rl, lst["id"], methods.rule(lst))
            rl.stage(lst["id"], "link", "done")
        if S["tree"] and asg_file.exists():
            cmd_report(a)
        # after the tree: describe the sources as the questions need, then write the report that answers them
        import write_report  # noqa: E402
        for does, fn in (("describe", write_report.cmd_classify), ("write", write_report.cmd_write)):
            x = st.get(does)
            if x and S["tree"] and not rl.stopping:
                rl.stage(x["id"], does)
                try:
                    fn(argparse.Namespace(study=a.creator, model=a.model, effort=a.effort, per_tag=3))
                except SystemExit as e:
                    print(f"{now()} {does}: {e}", flush=True)
                rl.stage(x["id"], does, "done")
        rl.done(videos=S["coded"], placed=len(S["asg"]))
    except KeyboardInterrupt:
        rl.done(status="stopped", videos=S["coded"], placed=len(S["asg"]))
    except RuntimeError as e:
        print(f"{now()} {e}", flush=True)
        rl.done(status="failed", videos=S["coded"], placed=len(S["asg"]))
    finally:
        if place_pool:
            place_pool.shutdown(wait=False, cancel_futures=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["extract", "tree", "revise", "assign", "links", "report", "run"])
    ap.add_argument("creator")
    ap.add_argument("--model", default="gpt-6-luna")
    ap.add_argument("--effort", default="medium")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--redo", action="store_true", help="assign: place every item again, keeping the old assignments beside the new")
    ap.add_argument("--engine", choices=["codex", "claude", "fake"], default="codex", help="what makes each model call")
    ap.add_argument("--method", help="a method file to follow when the study's Thematic file declares none")
    ap.add_argument("--prompts", help="a prompt set in pipeline/prompts/, such as recipes, for material other than advice videos")
    a = ap.parse_args()
    global ENGINE, METHOD, METHOD_FROM, PROMPTS
    ENGINE = a.engine
    if a.prompts:
        PROMPTS = HERE / "prompts" / a.prompts
    if a.engine == "claude" and a.model == "gpt-6-luna":
        a.model = "claude-sonnet-5-5"
    METHOD, METHOD_FROM = methods.load(DATA / "thematic" / f"{a.creator}.thematic.jsonl", a.method)
    if a.step in ("extract", "assign") and "--workers" not in sys.argv:  # the method's choice, unless asked otherwise
        a.workers = (methods.stage(METHOD, "code" if a.step == "extract" else "place") or {}).get("parallel", a.workers)
    globals()[f"cmd_{a.step}"](a)


if __name__ == "__main__":
    sys.exit(main())
