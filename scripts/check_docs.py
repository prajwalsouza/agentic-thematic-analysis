#!/usr/bin/env python3
"""Check the documentation: links, demo blocks, JSON examples, the records guide as a real file, and the demo file.

Passing these checks does not mean a page explains its subject well. Read docs/documentation-writing.md and do its
meaning and reader reviews as well.

Usage: .venv/bin/python scripts/check_docs.py
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "thematic"))
from thematic import check, fold, read_lines  # noqa: E402

DOCS = [ROOT / "README.md", *sorted((ROOT / "docs").rglob("*.md")), ROOT / "spec" / "thematic-0.1.md"]
DEMO = ROOT / "thematic" / "examples" / "home-cooks.thematic.jsonl"
DEMO_FORM = re.compile(r"^(tree|outline|flow|sources|history|live)(\?filters=1)?$|^excerpt:\S+$|^history:conflicts$")
problems = []


def where(path, text, index):
    return f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, index) + 1}"


print("Reminder: follow docs/documentation-writing.md. These checks cannot judge whether a page explains well.\n")
demo_state, _ = fold(list(read_lines(DEMO)))

for path in DOCS:
    text = path.read_text(encoding="utf-8")
    # links
    for m in re.finditer(r"\]\(([^)\s]+)\)", text):
        target = m.group(1)
        if re.match(r"^(https?:|mailto:|#)", target):
            continue
        file = (path.parent / target.split("#")[0]).resolve()
        if not file.exists():
            problems.append(f"{where(path, text, m.start())}: link to {target} leads nowhere")
    # demo blocks
    for m in re.finditer(r"```demo ([^\n]*)\n(.*?)```", text, re.S):
        form = m.group(1).strip()
        if not DEMO_FORM.match(form):
            problems.append(f"{where(path, text, m.start())}: unknown demo form {form!r}")
        if form.startswith("excerpt:") and form.split(":", 1)[1] not in demo_state:
            problems.append(f"{where(path, text, m.start())}: demo selects {form.split(':', 1)[1]}, which is not in the demo file")
        if not m.group(2).strip():
            problems.append(f"{where(path, text, m.start())}: demo block has no caption")
    # JSON examples must parse and must not contain placeholders
    for m in re.finditer(r"```json\n(.*?)```", text, re.S):
        for line in m.group(1).strip().splitlines():
            try:
                json.loads(line)
            except json.JSONDecodeError as e:
                problems.append(f"{where(path, text, m.start())}: JSON example does not parse ({e.msg})")
            if "…" in line and path.parent.name != "spec":
                problems.append(f"{where(path, text, m.start())}: JSON example contains a placeholder (…)")
    # prose habits the writing standard asks us to avoid (a hint, not a judgement)
    if path.parent.name in ("docs", "guides") and path.name != "documentation-writing.md":
        in_code = False
        for n, line in enumerate(text.splitlines(), 1):
            if line.startswith("```"):
                in_code = not in_code
            if in_code or line.startswith("|") or line.startswith("    "):
                continue
            prose = re.sub(r"`[^`]*`", "", line)
            if re.search(r";\s|\s[—–]\s", prose):
                problems.append(f"{path.relative_to(ROOT)}:{n}: semicolon or dash in prose; split it into sentences")

# the records guide, assembled line by line, must be a valid Thematic file
records = (ROOT / "docs" / "guides" / "records.md").read_text(encoding="utf-8")
lines = [l for b in re.findall(r"```json\n(.*?)```", records, re.S) for l in b.strip().splitlines()]
with tempfile.TemporaryDirectory() as tmp:
    f = Path(tmp) / "records.thematic.jsonl"
    f.write_text("\n".join(lines) + "\n", encoding="utf-8")
    found, _ = check(f)
    problems += [f"docs/guides/records.md assembled as a file, line {n}: {msg}" for n, msg in found]

# the demo itself
found, unchecked = check(DEMO)
problems += [f"{DEMO.relative_to(ROOT)}:{n}: {msg}" for n, msg in found]

# the viewer must be current with its sources
built = (ROOT / "thematic" / "viewer.html").stat().st_mtime
for src in (ROOT / "thematic" / "viewer").glob("*.*"):
    if src.stat().st_mtime > built + 1:
        problems.append(f"thematic/viewer/{src.name} is newer than thematic/viewer.html; run python3 thematic/viewer/build.py")

for p in problems:
    print(p)
print(f"\n{len(problems)} problems in {len(DOCS)} pages")
sys.exit(1 if problems else 0)
