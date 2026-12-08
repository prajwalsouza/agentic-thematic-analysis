#!/usr/bin/env python3
"""Search: find and gather a study's sources when nobody has handed them over (spec: "Search").

Two layers, as the method's search stage describes:
  find    one call reads the study's question and brief, searches the web and lists candidate pages
  gather  one fresh call per candidate fetches that one page and copies out what the study needs, word for word

The result is an ordinary package (spec: "Packages"), so importing it works as for any folder of material:
  data/packages/<study>/sources/<slug>.md   one gathered page each
  data/packages/<study>/sources.csv         one row per source: url, site, variant, language, fetched, facts
  data/packages/<study>/search.json         every candidate and what became of it

    .venv/bin/python pipeline/search.py run chicken-biryani --name "Chicken biryani" \\
        --question "How is chicken biryani made, and what do the ways of making it share?" \\
        --brief "Chicken biryani recipes from as many regions, cultures and kinds of website as possible" \\
        --needs "The recipe: ingredients and method, plus anything the page says about where the dish comes from" \\
        --want 16

Calls go through `claude -p` with only the web tool the layer needs (WebSearch to find, WebFetch to gather), in an
empty folder, with no settings, memory or MCP servers. Every answer is written to the run log the moment it arrives.
The gathered text is other people's words, so packages stay in data/, which Git ignores.
"""
import argparse
import csv
import datetime as dt
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlparse

import method as methods
from runlog import RunLog

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "data"
DEFAULT_METHOD = HERE / "methods" / "search-then-blind.json"


def now():
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def slug(text, n=48):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", text.lower())).strip("-")[:n].strip("-") or "page"


def claude_web(prompt, schema, model, tool, timeout=900, log=None):
    """One call through `claude -p` that may use one web tool and nothing else."""
    if log:
        log("task.prompt", text=prompt)
    with tempfile.TemporaryDirectory() as tmp:
        cmd = ["claude", "-p", "--output-format", "json", "--json-schema", (HERE / "schemas" / schema).read_text(),
               "--tools", tool, "--allowedTools", tool, "--strict-mcp-config", "--no-session-persistence",
               "--setting-sources", "", "--model", model]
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


def page_text(c, g, fetched):
    """The gathered page as a Markdown file: where it came from, then its own sections word for word."""
    lines = [f"# {g.get('title') or c['title']}", "", f"Source: {c['url']}", f"Site: {g.get('site') or c['site']}"]
    if g.get("author"):
        lines.append(f"Author: {g['author']}")
    lines += [f"Fetched: {fetched}", ""]
    for f in g.get("facts") or []:
        lines.append(f"- {f['name']}: {f['value']}")
    if g.get("facts"):
        lines.append("")
    for s in g.get("sections") or []:
        lines += [f"## {s['heading']}", ""] + [ln for ln in s["lines"]] + [""]
    return "\n".join(lines).rstrip() + "\n"


def cmd_run(a):
    M = json.loads(Path(a.method).read_text())
    st = methods.stage(M, "search")
    if not st:
        sys.exit(f"{a.method} has no search stage")
    brief, want = a.brief or st.get("brief", ""), a.want or st.get("want", 12)
    out = DATA / "packages" / a.study
    (out / "sources").mkdir(parents=True, exist_ok=True)
    find_p, gather_p = HERE / "prompts" / "find-sources.md", HERE / "prompts" / "gather-source.md"
    msha = methods.sha(M)
    rl = RunLog(DATA / "runs", "search", a.study, a.model, "default", prompt_path=gather_p, tasks=[("find", "Find pages")],
                about=f"Search for {a.name}: one call finds up to {want} pages, then one fresh call per page copies it out.",
                method={"sha256": msha, "stages": M["stages"]}, engine="claude")
    print(f"run {rl.id}", flush=True)
    rl.stage(st["id"], "search")

    # find
    q = {"unit": "query", **{k: v for k, v in st.items() if k != "unit"}}
    tried = json.loads((out / "search.json").read_text())["candidates"] if (out / "search.json").exists() else []
    already = ("Pages already tried by earlier searches (" + str(len(tried)) + "), so do not list them again:\n" + "\n".join(c["url"] for c in tried) + "\n\n") if tried else ""
    prompt = find_p.read_text().format(rule=methods.rule(q, terms=("recipe", "recipes")), name=a.name, question=a.question, brief=brief, want=want, already=already)
    log = rl.task("find", "Find pages", stage=st["id"], kind="query", brief=brief, want=want)
    t0 = dt.datetime.now()
    try:
        found = claude_web(prompt, "find-sources.schema.json", a.model, "WebSearch", log=log)
    except Exception as e:
        log("task.failed", error=str(e)[:400]); rl.done(status="failed"); sys.exit(f"find failed: {e}")
    earlier = json.loads((out / "search.json").read_text())["candidates"] if (out / "search.json").exists() else []
    seen, cands = {c["url"] for c in earlier}, []  # a later search adds to the package; pages tried before are not tried again
    for c in found.get("candidates", []):
        u = c["url"].strip()
        if not u.startswith("http") or u in seen:
            continue
        seen.add(u); cands.append({**c, "url": u})
    cands = cands[:want]
    log("task.result", kind="candidates", rows=[{"url": c["url"], "site": c["site"], "title": c["title"], "variant": c["variant"]} for c in cands])
    log("task.done", seconds=round((dt.datetime.now() - t0).total_seconds(), 1))
    print(f"found {len(cands)} pages", flush=True)

    # gather, one fresh call per candidate
    rl.add_tasks(len(cands))
    used = {p.stem for p in (out / "sources").glob("*.md")}
    for c in cands:
        base = slug(f"{urlparse(c['url']).netloc.removeprefix('www.').split('.')[0]}-{c['title']}")
        name, i = base, 2
        while name in used:
            name, i = f"{base}-{i}", i + 1
        used.add(name); c["file"] = f"{name}.md"
    study_file = DATA / "thematic" / f"{a.study}.thematic.jsonl"  # when the study's file exists, each kept page goes into it at once
    lock = threading.Lock()

    def keep(c, g, fetched):
        """A page is kept: its row goes into sources.csv and, if the study has a file, it is imported straight away."""
        with lock:
            csv_path = out / "sources.csv"
            new = not csv_path.exists()
            with csv_path.open("a", newline="", encoding="utf-8") as fh:
                w = csv.writer(fh)
                if new:
                    w.writerow(["file", "title", "url", "site", "variant", "language", "fetched"])
                w.writerow([c["file"], c["title"], c["url"], c["site"], c["variant"], g.get("language", ""), fetched])
            if study_file.exists():
                subprocess.run([sys.executable, str(ROOT / "thematic" / "importer.py"), str(out), "--out", str(study_file), "--yes"], capture_output=True, text=True)

    g_rule = methods.rule({"unit": "candidate", **{k: v for k, v in st.items() if k != "unit"}}, terms=("recipe", "recipes"))

    def gather(k, c):
        tid = f"gather-{k + 1}"
        log = rl.task(tid, c["title"] or c["url"], stage=st["id"], kind="candidate", url=c["url"], site=c["site"])
        t0 = dt.datetime.now()
        prompt = gather_p.read_text().format(rule=g_rule, name=a.name, question=a.question, needs=a.needs, url=c["url"], title=c["title"], site=c["site"])
        try:
            g = claude_web(prompt, "gather-source.schema.json", a.model, "WebFetch", log=log)
        except Exception as e:
            log("task.failed", error=str(e)[:400]); return c, None, str(e)[:200]
        fetched = now()
        if g.get("found") and g.get("sections"):
            (out / "sources" / c["file"]).write_text(page_text(c, g, fetched), encoding="utf-8")
            keep(c, g, fetched)
            n = sum(len(s["lines"]) for s in g["sections"])
            log("task.result", kind="gathered", rows=[{"file": c["file"], "url": c["url"], "sections": len(g["sections"]), "lines": n, "language": g.get("language", "")}])
        else:
            log("task.result", kind="dropped", rows=[{"url": c["url"], "problem": g.get("problem") or "the page did not hold a source"}])
        log("task.done", seconds=round((dt.datetime.now() - t0).total_seconds(), 1))
        return c, {**g, "fetched": fetched}, None

    results = []
    with ThreadPoolExecutor(max_workers=min(a.parallel, st.get("parallel", 1))) as ex:
        futs = [ex.submit(gather, k, c) for k, c in enumerate(cands)]
        for f in as_completed(futs):
            c, g, err = f.result()
            ok = bool(g and g.get("found") and g.get("sections"))
            results.append({**c, "status": "gathered" if ok else ("failed" if err else "dropped"),
                            "problem": err or (g or {}).get("problem", ""), "language": (g or {}).get("language", ""),
                            "fetched": (g or {}).get("fetched", ""), "facts": (g or {}).get("facts", [])})
            print(f"  {results[-1]['status']:8} {c['url']}", flush=True)

    results = earlier + results
    rows = sorted([r for r in results if r["status"] == "gathered"], key=lambda r: r["file"])
    with (out / "sources.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["file", "title", "url", "site", "variant", "language", "fetched"])
        for r in rows:
            w.writerow([r["file"], r["title"], r["url"], r["site"], r["variant"], r["language"], r["fetched"]])
    runs = (json.loads((out / "search.json").read_text()).get("runs", []) if (out / "search.json").exists() else []) + [rl.id]
    (out / "search.json").write_text(json.dumps({"study": a.name, "question": a.question, "brief": brief, "needs": a.needs, "model": a.model,
                                                 "runs": runs, "method_sha256": msha, "candidates": results}, indent=1, ensure_ascii=False), encoding="utf-8")
    new = results[len(earlier):]
    rl.stage(st["id"], "search", event="done", summary={"candidates": len(cands), "gathered": sum(r["status"] == "gathered" for r in new)})
    rl.done(candidates=len(cands), gathered=sum(r["status"] == "gathered" for r in new), dropped=sum(r["status"] == "dropped" for r in new), failed=sum(r["status"] == "failed" for r in new))
    print(f"gathered {sum(r['status'] == 'gathered' for r in new)} of {len(cands)}; the package now holds {len(rows)} sources in {out.relative_to(ROOT)}", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="find pages, then gather each one into a package")
    r.add_argument("study", help="a short name for the package folder, e.g. chicken-biryani")
    r.add_argument("--name", required=True)
    r.add_argument("--question", required=True)
    r.add_argument("--brief", default="")
    r.add_argument("--needs", required=True, help="what each page must hold, and what to copy from it")
    r.add_argument("--want", type=int, default=0)
    r.add_argument("--model", default="claude-haiku-5-5")
    r.add_argument("--parallel", type=int, default=3, help="at most this many at once, and never more than the method's parallel")
    r.add_argument("--method", default=str(DEFAULT_METHOD))
    a = ap.parse_args()
    cmd_run(a)


if __name__ == "__main__":
    main()
