#!/usr/bin/env python3
"""Check that every reference implementation of Thematic gives the same results for the same files.

Each implementation is run with --json on the files in tests/fixtures and on the demo. Their outputs are parsed and
compared with the Python reader's, which is the reference. merge and compact write files, and those are compared
line by line as parsed JSON. An implementation that is not installed (no node, or no built Rust binary) is skipped
and reported as skipped, never as passing.

Usage: python3 tests/conformance.py [--json]
       --json prints every comparison (implementation, file, command, whether it matched) as one JSON document.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = sorted((ROOT / "tests" / "fixtures").glob("*.thematic.jsonl")) + [ROOT / "thematic" / "examples" / "home-cooks.thematic.jsonl"]
RUST = ROOT / "thematic" / "rust" / "target" / "release" / "thematic"

IMPLS = {"python": [sys.executable, str(ROOT / "thematic" / "thematic.py")]}
if shutil.which("node"):
    IMPLS["javascript"] = ["node", str(ROOT / "thematic" / "thematic.js")]
if RUST.exists():
    IMPLS["rust"] = [str(RUST)]
SKIPPED = [n for n in ("javascript", "rust") if n not in IMPLS]


def run(cmd, *args):
    p = subprocess.run(cmd + list(args), capture_output=True, text=True, cwd=ROOT)
    return p.returncode, p.stdout, p.stderr


def cases(f):
    yield ("check", str(f), "--json")
    yield ("conflicts", str(f), "--json")
    yield ("stats", str(f), "--json")
    yield ("fold", str(f))
    yield ("outline", str(f), "--json")
    yield ("outline", str(f), "--quotes", "--json")
    ids = {json.loads(l)["id"] for l in f.read_text(encoding="utf-8").split("\n") if l.strip() and not l.strip().startswith("//")}
    for rid in sorted(ids)[:6]:
        yield ("revs", str(f), rid, "--json")


def file_cases(f, tmp):
    other = f.with_name("outline-other.thematic.jsonl")
    yield "compact", lambda out: ("compact", str(f), out, "--log", "git abc1234")
    if f.name == "outline.thematic.jsonl":
        yield "merge", lambda out: ("merge", str(f), str(other), out)


def main():
    as_json = "--json" in sys.argv
    failures, checked, rows = [], 0, []

    def note(name, f, what, ok):
        rows.append({"engine": name, "file": Path(f).name, "command": what, "match": ok})
    for f in FILES:
        for args in cases(f):
            ref_code, ref_out, ref_err = run(IMPLS["python"], *args)
            try:
                ref = json.loads(ref_out)
            except json.JSONDecodeError:
                failures.append(f"python {' '.join(args)}: no JSON ({ref_err.strip()[:200]})")
                continue
            for name, cmd in IMPLS.items():
                if name == "python":
                    continue
                code, out, err = run(cmd, *args)
                checked += 1
                what = " ".join(a for a in args if not a.endswith(".jsonl") and a != "--json")
                try:
                    got = json.loads(out)
                except json.JSONDecodeError:
                    failures.append(f"{name} {args[0]} {Path(args[1]).name}: no JSON ({err.strip()[:200]})")
                    note(name, args[1], what, False)
                    continue
                note(name, args[1], what, got == ref and code == ref_code)
                if got != ref or code != ref_code:
                    failures.append(f"{name} {' '.join(a if not a.endswith('.jsonl') else Path(a).name for a in args)}: "
                                    f"differs from python (exit {code} vs {ref_code})")
        with tempfile.TemporaryDirectory() as tmp:
            for label, make in file_cases(f, tmp):
                outs = {}
                for name, cmd in IMPLS.items():
                    out = str(Path(tmp) / f"{name}-{label}.jsonl")
                    run(cmd, *make(out))
                    outs[name] = [json.loads(l) for l in Path(out).read_text(encoding="utf-8").split("\n") if l.strip()] if Path(out).exists() else None
                for name in IMPLS:
                    if name != "python":
                        checked += 1
                        note(name, f, label, outs[name] == outs["python"])
                        if outs[name] != outs["python"]:
                            failures.append(f"{name} {label} {f.name}: file differs from python")
    if as_json:
        print(json.dumps({"checked": checked, "matched": checked - len(failures), "skipped": SKIPPED, "comparisons": rows}))
        sys.exit(1 if failures or checked == 0 else 0)
    for msg in failures:
        print("FAIL", msg)
    print(f"\n{checked - len(failures)} of {checked} comparisons match python"
          f" ({', '.join(n for n in IMPLS if n != 'python') or 'no other implementation'} checked"
          f"{'; skipped: ' + ', '.join(SKIPPED) if SKIPPED else ''})")
    sys.exit(1 if failures or checked == 0 else 0)


if __name__ == "__main__":
    main()
