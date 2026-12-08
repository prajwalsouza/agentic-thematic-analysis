#!/usr/bin/env python3
"""Turn a package (a folder or a zip of one) into a Thematic file.

A package holds the cases in sources/, optional ready text in text/ (matched by file name), and an optional
sources.csv with one row per source. See "Packages" in spec/thematic-0.1.md.

    python3 thematic/importer.py PACKAGE [--out FILE] [--name NAME] [--yes]

A zip is unpacked into a folder beside it first, because a Thematic file points at its sources by relative path.
The tool prints what it guessed (the words for sources and excerpts, each variable's kind) and asks before writing,
since guesses become declarations once they are in the file. --yes writes without asking. Importing into a file
that already exists adds only the sources it does not have yet.
"""
import argparse
import csv
import hashlib
import json
import mimetypes
import os
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path

KIND_BY_EXT = {
    "video": {".mp4", ".mov", ".webm", ".mkv", ".m4v"},
    "audio": {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"},
    "pdf": {".pdf"},
    "document": {".docx", ".doc", ".odt", ".rtf"},
    "text": {".txt", ".md"},
    "image": {".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic"},
    "web": {".html", ".htm"},
    "spreadsheet": {".csv", ".xlsx", ".xls", ".ods"},
}
# what a study made of one kind of source usually calls them; a mix is called "sources"
TERMS_BY_KIND = {"video": ["video", "videos"], "audio": ["recording", "recordings"], "pdf": ["document", "documents"],
                 "document": ["document", "documents"], "text": ["document", "documents"], "image": ["image", "images"],
                 "web": ["page", "pages"], "spreadsheet": ["table", "tables"]}


def kind_of(path):
    ext = path.suffix.lower()
    return next((k for k, exts in KIND_BY_EXT.items() if ext in exts), "file")


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def pdf_pages(path):
    """A rough page count from the PDF's page objects; good enough for locators, never used to judge anything."""
    try:
        n = len(re.findall(rb"/Type\s*/Page(?![s\w])", path.read_bytes()))
        return n or None
    except OSError:
        return None


def coerce(v):
    """A CSV cell as the value it most likely is: a whole number, a number, yes/no, or text. Empty is missing."""
    s = (v or "").strip()
    if s == "":
        return None
    if re.fullmatch(r"-?\d+", s):
        return int(s)
    if re.fullmatch(r"-?\d*\.\d+(e-?\d+)?|-?\d+e-?\d+", s, re.I):
        return float(s)
    if s.lower() in ("yes", "true", "y"):
        return True
    if s.lower() in ("no", "false", "n"):
        return False
    return s


def infer_kind(vals):
    """The spec's inference rules: booleans are binary, whole numbers >= 0 counts, other numbers ratio or interval,
    ISO dates date or datetime, text with few distinct values nominal. Anything else is left undeclared (text)."""
    vals = [v for v in vals if v is not None]
    if len(vals) < 2:
        return None
    if all(isinstance(v, bool) for v in vals):
        return "binary"
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vals):
        if all(isinstance(v, int) and v >= 0 for v in vals):
            return "count"
        return "ratio" if all(v >= 0 for v in vals) else "interval"
    if all(isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) for v in vals):
        return "date"
    if all(isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\S+", v) for v in vals):
        return "datetime"
    if all(isinstance(v, str) for v in vals) and len(set(vals)) <= 12 and len(set(vals)) < len(vals):
        return "nominal"  # few values that repeat; a column of all-different values (links, titles) stays text
    return None


def unpack(pkg):
    """A zip is unpacked into a folder beside it (once); a folder is used as it is. Paths that would leave the
    folder are refused, so a crafted zip cannot write elsewhere."""
    if pkg.is_dir():
        return pkg
    if pkg.suffix.lower() != ".zip":
        sys.exit(f"{pkg}: give a folder or a .zip")
    dest = pkg.with_suffix("")
    with zipfile.ZipFile(pkg) as z:
        names = [n for n in z.namelist() if not Path(n).name.startswith("._") and "__MACOSX" not in n]
        for n in names:
            if Path(n).is_absolute() or ".." in Path(n).parts:
                sys.exit(f"{pkg}: refusing the path {n!r}, which leaves the package")
        # a zip of a folder holds one top folder; use it as the package root
        tops = {Path(n).parts[0] for n in names if Path(n).parts}
        root = dest / tops.pop() if len(tops) == 1 and any("/" in n for n in names) else dest
        if not dest.exists():
            for n in names:
                z.extract(n, dest)
    return root


def read_existing(out):
    """The ids already in the file by type, its text, and the folded records (later lines merged into earlier ones)."""
    if not out.exists():
        return {}, [], {}
    recs, folded = {}, {}
    for line in out.read_text(encoding="utf-8").split("\n"):
        if line.strip() and not line.strip().startswith("//"):
            r = json.loads(line)
            recs.setdefault(r.get("type"), set()).add(r.get("id"))
            folded.setdefault(r.get("id"), {}).update(r)
    return recs, out.read_text(encoding="utf-8"), folded


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("package", type=Path)
    ap.add_argument("--out", type=Path, help="the Thematic file to write (default: study.thematic.jsonl in the package)")
    ap.add_argument("--name", help="the study's name (default: the package's name)")
    ap.add_argument("--yes", action="store_true", help="write without asking")
    a = ap.parse_args()

    root = unpack(a.package.resolve())
    src_dir = root / "sources"
    if not src_dir.is_dir():
        sys.exit(f"{root}: no sources/ folder. A package keeps its cases in sources/ (see Packages in the spec).")
    out = (a.out or root / "study.thematic.jsonl").resolve()
    have, old_text, folded = read_existing(out)
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    rel = lambda p: Path(os.path.relpath(p.resolve(), out.parent)).as_posix()  # sources are found relative to the file

    files = sorted(p for p in src_dir.rglob("*") if p.is_file() and not p.name.startswith(".") and not p.name.startswith("._"))
    texts = {p.stem: p for p in (root / "text").glob("*") if p.is_file() and not p.name.startswith(".")} if (root / "text").is_dir() else {}
    rows = {}
    if (root / "sources.csv").exists():
        with open(root / "sources.csv", newline="", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                if row.get("file"):
                    rows[Path(row["file"]).name] = row

    lines = []

    def emit(**r):
        clean = lambda v: {k: clean(x) for k, x in v.items() if x is not None} if isinstance(v, dict) else v
        lines.append({k: clean(v) for k, v in r.items() if v is not None and v != {} and v != []})

    kinds = [kind_of(p) for p in files]
    terms = {"source": TERMS_BY_KIND.get(kinds[0], ["source", "sources"]) if kinds and len(set(kinds)) == 1 else ["source", "sources"],
             "excerpt": ["excerpt", "excerpts"], "code": ["tag", "tags"]}
    columns = [c for c in (next(iter(rows.values())).keys() if rows else []) if c not in ("file", "title", "date")]
    guessed = {c: infer_kind([coerce(r.get(c)) for r in rows.values()]) for c in columns}

    if "project" not in have:
        emit(type="project", id="project", thematic="0.1", name=a.name or root.name.replace("-", " ").replace("_", " "),
             terms=terms, origin={"from": a.package.name, "sha256": sha(a.package) if a.package.is_file() else None},
             by="tool:import", at=now)
    if "tool:import" not in have.get("agent", set()):
        emit(type="agent", id="tool:import", kind="tool", name="Thematic import", tool="thematic/importer.py", by="tool:import", at=now)
    for c, k in guessed.items():
        old = folded.get(f"p:{c}")
        if old and old.get("kind") == "nominal" and old.get("levels") is not None:  # a package that grew can bring new values
            vals = {str(coerce(r.get(c))) for r in rows.values() if coerce(r.get(c)) is not None}
            if k != "nominal":
                emit(type="param", id=f"p:{c}", kind="text", levels=None, why="The package grew and this column no longer has a few repeating values", by="tool:import", at=now)
            elif not vals <= set(old["levels"]):
                emit(type="param", id=f"p:{c}", levels=sorted(set(old["levels"]) | vals), why="New sources brought new values", by="tool:import", at=now)
        if k and f"p:{c}" not in have.get("param", set()):
            extra = {"levels": sorted({str(coerce(r.get(c))) for r in rows.values() if coerce(r.get(c)) is not None})} if k == "nominal" else {}
            emit(type="param", id=f"p:{c}", of="source", key=f"attrs.{c}", label=c.replace("_", " ").capitalize(), kind=k, **extra,
                 about="Kind guessed from the values in sources.csv", by="tool:import", at=now)
    added = 0
    for p in files:
        sid = f"s:{p.stem}"
        if sid in have.get("source", set()):
            row = rows.get(p.name, {})  # a source imported before sources.csv described it gets its attrs now, as a new line
            stored = folded.get(sid, {}).get("attrs") or {}
            more = {c: coerce(row.get(c)) for c in columns if coerce(row.get(c)) is not None and c not in stored}
            title = (row.get("title") or "").strip()
            title = title if title and folded.get(sid, {}).get("title") == p.stem else None  # only a title that was the file name
            if more or title:
                emit(type="source", id=sid, title=title, attrs={**stored, **more} if more else None, why="sources.csv now describes this source", by="tool:import", at=now)
            continue
        k, mime = kind_of(p), mimetypes.guess_type(p.name)[0]
        row = rows.get(p.name, {})
        attrs = {c: coerce(row.get(c)) for c in columns if coerce(row.get(c)) is not None}
        text = texts.get(p.stem)
        emit(type="source", id=sid, kind=k, title=(row.get("title") or "").strip() or p.stem, date=(row.get("date") or "").strip() or None,
             file={"path": rel(p), "sha256": sha(p), "bytes": p.stat().st_size, "mime": mime, "pages": pdf_pages(p) if k == "pdf" else None},
             text={"path": rel(text)} if text else None, attrs=attrs, by="tool:import", at=now)
        added += 1

    # show the guesses before they become declarations
    print(f"Package {root}")
    print(f"  {len(files)} files in sources/: " + ", ".join(f"{kinds.count(k)} {k}" for k in sorted(set(kinds))))
    ready = [p for p in files if p.stem in texts or kind_of(p) == "text"]
    print(f"  {len(ready)} with text ready ({len(texts)} in text/, the rest are text files); {len(files) - len(ready)} still need text")
    if "project" not in have:
        print(f"  words: sources are \"{terms['source'][1]}\", excerpts \"{terms['excerpt'][1]}\", codes \"{terms['code'][1]}\" (edit terms in the project line to change them)")
    for c, k in guessed.items():
        print(f"  variable {c}: {k or 'left as text (no kind fits)'}")
    print(f"  {added} new sources to add to {out}")
    if not lines:
        print("Nothing new to add.")
        return
    if not a.yes:
        if input("Write these lines? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Nothing written.")
            return
    with open(out, "a", encoding="utf-8") as f:
        if old_text and not old_text.endswith("\n"):
            f.write("\n")
        for r in lines:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"Wrote {len(lines)} lines to {out}")


if __name__ == "__main__":
    main()
