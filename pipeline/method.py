"""The study's method, and the rule each model call is told it works under.

A method (spec: "Method: how the study is worked") lists the stages of the work in order. Each stage says what one call
works on (one source, a batch, or everything), what the call may see, whether every call starts fresh, and how many
calls run at once. The pipeline follows it, and every call's prompt begins with the stage's rule in plain words, so the
model knows the conditions it works under (spec rule 3).
"""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT = HERE / "methods" / "blind-then-tree.json"


def sha(method):
    """The method's fingerprint: SHA-256 of its JSON with sorted keys and no spaces (as thematic.py computes it)."""
    return hashlib.sha256(json.dumps(method, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def load(study_file=None, path=None):
    """The method to follow: the one the study's Thematic file declares, else the given file, else the default."""
    if study_file and Path(study_file).exists():
        proj = {}
        for line in Path(study_file).read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get("type") == "project":
                proj.update(r)
        if proj.get("method"):
            return proj["method"], f"{Path(study_file).name} (project.method)"
    p = Path(path) if path else DEFAULT
    return json.loads(p.read_text(encoding="utf-8")), str(p.relative_to(HERE.parent)) if p.is_relative_to(HERE.parent) else str(p)


def stage(method, does):
    return next((s for s in method["stages"] if s.get("does") == does), None)


WHAT = {"project": "the study's question", "source": "the {source} itself", "excerpt": "notes made from the {sources}",
        "code": "the tree of tags", "assign": "where each note was placed", "link": "links between tags", "note": "memos"}


def rule(st, n_sources=None, done=None, terms=("video", "videos")):
    """The stage's rule in plain words, put at the top of every prompt in the stage."""
    one, many = terms
    sees = st.get("sees", [])
    fresh = st.get("context", "fresh") == "fresh"
    out = ["How you are working (the study's method, stage \"" + st["id"] + "\"):"]
    if st.get("unit") == "query":
        out.append("You are finding sources for a study. You see the study's question and what a web search returns, and nothing else.")
        out.append(f"You only make the list. Each {one} on it is fetched and read later, by a separate call that sees only that one.")
    elif st.get("unit") == "candidate":
        out.append(f"You are one of several independent gatherers. You are given one link, and you fetch only that page.")
        out.append(f"Other links are fetched separately, by calls that cannot see your answer. Nobody has analysed anything yet.")
        out.append("Copy out what the page says, word for word. Do not fill gaps from memory or from other pages, and do not improve the text.")
    elif st.get("unit") == "source":
        of = f" of {n_sources}" if n_sources else ""
        out.append(f"You are one of several independent readers. You read one {one}{of}, and you see only this {one}.")
        out.append(f"The other {many} are read separately, by readers who cannot see your notes, and you cannot see theirs.")
        if "code" not in sees:
            out.append("Nobody has sorted anything into themes yet; that happens later, from everyone's notes.")
        out.append(f"Write down what this {one} says. Do not guess what other {many} say, and do not bend your notes to fit any scheme.")
    else:
        given = [WHAT[k].format(source=one, sources=many) for k in sees if k in WHAT]
        out.append(f"You are given {', '.join(given) if given else 'only what is below'}, and nothing else.")
        if "source" not in sees:
            out.append(f"You do not see the {many} themselves. Each note was written by a reader who saw only one {one}.")
        if st.get("unit") == "batch":
            out.append("You see one batch of notes; other batches are handled separately, by calls that cannot see your answers.")
        if done is not None and n_sources and done < n_sources:
            out.append(f"So far {done} of {n_sources} {many} have been read. This is a first version; it will be revised when the rest are in.")
    if fresh:
        out.append("This is a fresh call with no memory of any other call.")
    return "\n".join(out) + "\n\n"
