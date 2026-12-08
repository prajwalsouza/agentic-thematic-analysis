#!/usr/bin/env python3
"""Give the coding pipeline a package's text documents (such as the pages a search gathered) in the form it reads:
one numbered line per line of the page, so every quote can be checked word for word and located by line.

    .venv/bin/python pipeline/package_text.py chicken-biryani

reads data/packages/<study>/sources/*.md and sources.csv and writes data/transcripts/<study>/<file stem>.json. The
ids match the source ids the importer gave the study's file (s:<file stem>), so the coding lands on the right sources.
Everything stays in data/, which Git ignores.
"""
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main(study):
    pkg = ROOT / "data" / "packages" / study
    out = ROOT / "data" / "transcripts" / study
    out.mkdir(parents=True, exist_ok=True)
    rows = {}
    if (pkg / "sources.csv").exists():
        with open(pkg / "sources.csv", newline="", encoding="utf-8") as fh:
            rows = {r["file"]: r for r in csv.DictReader(fh)}
    name = study.replace("-", " ").capitalize()
    sf = ROOT / "data" / "thematic" / f"{study}.thematic.jsonl"
    if sf.exists():
        for line in sf.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            if r.get("type") == "project" and r.get("name"):
                name = r["name"]
    n = 0
    for f in sorted((pkg / "sources").glob("*.md")):
        lines = [ln.strip() for ln in f.read_text(encoding="utf-8").splitlines()]
        lines = [ln for ln in lines if ln and not ln.startswith(("Source: ", "Fetched: "))]  # where it came from is provenance, not the recipe
        row = rows.get(f.name, {})
        rec = {"id": f.stem, "url": row.get("url", ""), "creator": study, "creator_name": name,
               "date": (row.get("fetched") or "")[:10].replace("-", ""), "language": row.get("language") or None,
               "caption": " · ".join(x for x in (row.get("site"), row.get("variant")) if x),
               "text": "\n".join(lines), "segments": [{"start": None, "text": ln} for ln in lines]}
        (out / f"{f.stem}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
        n += 1
    print(f"wrote {n} documents to {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main(sys.argv[1])
