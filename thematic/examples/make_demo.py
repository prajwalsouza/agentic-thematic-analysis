#!/usr/bin/env python3
"""Build the invented demo: home-cooks.thematic.jsonl plus two small source files (a PDF and an image) it points into.

Everything here is made up. The demo shows each part of Thematic 0.1: agents, fingerprinted files, locators for a
transcript, a PDF (page and line) and an image (region), variables of every kind, a model's coding, a person's
revision with `base`, and two people editing the same tag at once, resolved by a third.
"""
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from thematic import rev_of  # noqa: E402

SRC = HERE / "sources"
SRC.mkdir(exist_ok=True)


# ---------- source files ----------

def make_pdf(path, pages):
    """A minimal two-page PDF with one text line per row (Helvetica, 14pt, 22pt leading)."""
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []
    for lines in pages:
        body = "BT /F1 14 Tf 22 TL 72 740 Td " + " ".join(f"({l.replace('(', '[').replace(')', ']')}) Tj T*" for l in lines) + " ET"
        objs.append(f"<< /Length {len(body)} >>\nstream\n{body}\nendstream")
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {len(objs)} 0 R >>")
        kids.append(len(objs))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n{o}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.write_bytes(out)


make_pdf(SRC / "cooking-club-notes.pdf", [
    ["Cooking club notes, October (invented)", "", "Members said they learn best side by side.", "Two people burned rice before getting it right.",
     "Several keep a notebook of what they changed.", "Most only try new dishes on weekends."],
    ["Page two", "", "Tasting as you go came up in every session.", "One member asks the fishmonger for advice weekly."]])

(SRC / "fridge-note.svg").write_text("""<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
<rect width="800" height="600" fill="#f6efe2"/><rect x="60" y="50" width="680" height="500" rx="18" fill="#fffdf6" stroke="#d8cdb6" stroke-width="4"/>
<g font-family="Georgia, serif" fill="#3a3326"><text x="110" y="130" font-size="40">Sunday pasta, try 4</text>
<text x="110" y="210" font-size="30">- less salt in the water</text><text x="110" y="270" font-size="30">- garlic last, not first</text>
<text x="110" y="330" font-size="30">- ask Maria about the sauce</text><text x="110" y="440" font-size="34" fill="#7a5c2e">Better! Keep this one.</text></g>
<circle cx="640" cy="120" r="26" fill="#c9b8f0"/></svg>
""")


def fp(path, **extra):
    b = path.read_bytes()
    return {"path": f"sources/{path.name}", "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b), **extra}


# ---------- lines ----------

lines, last_rev = [], {}
T0, T1, T2, T3 = "2026-11-21T10:00:00+02:00", "2026-11-21T10:20:00+02:00", "2026-11-21T11:05:00+02:00", "2026-11-21T11:40:00+02:00"


def emit(base_on=None, **r):
    """Append a line; base_on='latest' sets base to the latest rev of this id (an interactive edit), or a given rev."""
    if base_on == "latest":
        r["base"] = last_rev[r["id"]]
    elif base_on:
        r["base"] = base_on
    s = json.dumps(r, ensure_ascii=False)
    lines.append(s)
    last_rev[r["id"]] = rev_of(s)
    return rev_of(s)


emit(type="project", id="project", thematic="0.1", name="How home cooks learn (invented demo)",
     question="What helps people learn to cook at home?",
     about="Invented data showing every part of Thematic: three interviews, club notes (PDF) and a fridge note (image), coded by a model and revised by people.",
     levels=["Theme", "Code"], counting="primary", by="tool:demo", at=T0)
emit(type="agent", id="tool:demo", kind="tool", name="Demo builder", tool="examples/make_demo.py", by="tool:demo", at=T0)
emit(type="agent", id="model:small-coder", kind="model", name="Open coding", model="small-model", effort="low", tool="any CLI",
     prompt={"path": "prompts/open-code.md", "sha256": "0" * 64}, by="tool:demo", at=T0)
for h in ("ana", "ben", "chen"):
    emit(type="agent", id=f"human:{h}", kind="human", name=h.capitalize(), by=f"human:{h}", at=T0)

P = [("p:date", "source", "date", "Date", "date", {}),
     ("p:kind", "source", "kind", "Kind of source", "nominal", {"levels": ["interview", "pdf", "image"]}),
     ("p:len", "source", "attrs.seconds", "Interview length", "duration", {"unit": "seconds"}),
     ("p:role", "source", "attrs.role", "Role", "nominal", {"levels": ["student", "parent", "retiree"]}),
     ("p:age", "source", "attrs.age", "Age", "ratio", {"unit": "years", "precision": 0}),
     ("p:cpw", "source", "attrs.cooks_per_week", "Meals cooked per week", "count", {"unit": "meals"}),
     ("p:conf", "source", "attrs.confidence", "Confidence in the kitchen", "ordinal",
      {"levels": [{"value": i + 1, "label": l} for i, l in enumerate(["Very low", "Low", "Medium", "High", "Very high"])], "missing": [-99],
       "about": "Self-rated at the end of the interview; -99 = declined"}),
     ("p:share", "source", "attrs.recipe_share", "Meals cooked from a recipe", "proportion", {}),
     ("p:cuis", "source", "attrs.cuisines", "Cuisines cooked", "multi", {}),
     ("p:kids", "source", "attrs.has_children", "Has children", "binary", {}),
     ("p:order", "source", "attrs.order", "Interview order", "rank", {}),
     ("p:since", "source", "attrs.learning_since", "Started cooking", "datetime", {"about": "Approximate, from the interviewee's account"}),
     ("p:at", "excerpt", "loc.start", "Time in interview", "duration", {"unit": "seconds"})]
for pid, of, key, label, kind, ex in P:
    emit(type="param", id=pid, of=of, key=key, label=label, kind=kind, **ex, by="tool:demo", at=T0)

S = [("s:i1", "Interview 1: student, 21", "2026-10-02", {"seconds": 612, "role": "student", "age": 21, "cooks_per_week": 3, "confidence": 2, "recipe_share": 0.8, "cuisines": ["italian", "korean"], "has_children": False, "order": 1, "learning_since": "2024-09-01T18:30:00+03:00"}),
     ("s:i2", "Interview 2: parent, 38", "2026-10-05", {"seconds": 745, "role": "parent", "age": 38, "cooks_per_week": 6, "confidence": 4, "recipe_share": 0.35, "cuisines": ["indian", "italian"], "has_children": True, "order": 2, "learning_since": "2010-03-15T12:00:00+02:00"}),
     ("s:i3", "Interview 3: retiree, 67", "2026-10-09", {"seconds": 530, "role": "retiree", "age": 67, "cooks_per_week": 7, "confidence": -99, "recipe_share": 0.1, "cuisines": ["finnish"], "has_children": True, "order": 3, "learning_since": "1979-06-01T09:00:00+03:00"})]
for sid, title, date, attrs in S:
    emit(type="source", id=sid, kind="interview", title=title, date=date, attrs=attrs, by="tool:demo", at=T0)
emit(type="source", id="s:notes", kind="pdf", title="Cooking club notes, October", date="2026-10-31",
     file=fp(SRC / "cooking-club-notes.pdf", mime="application/pdf", pages=2), by="tool:demo", at=T0)
emit(type="source", id="s:fridge", kind="image", title="Fridge note from interview 1", date="2026-10-02",
     file=fp(SRC / "fridge-note.svg", mime="image/svg+xml", width=800, height=600), by="tool:demo", at=T0)

X = [("x:i1#1", "s:i1", {"start": 42}, "I just copied what my flatmate did, standing next to her.", "Learns by watching someone cook beside them."),
     ("x:i1#2", "s:i1", {"start": 188}, "burning the rice three times taught me more than any video", "Failure in the kitchen teaches more than instructions."),
     ("x:i1#3", "s:i1", {"start": 402}, "I cook the same pasta every Sunday so I can change one thing", "Repeats one dish and changes one thing at a time."),
     ("x:i2#1", "s:i2", {"start": 65}, "my kids rate dinner out of ten, so I know what worked", "Uses family feedback to judge results."),
     ("x:i2#2", "s:i2", {"start": 310}, "I only try new recipes on Saturdays when there's no rush", "Keeps experiments for low-pressure days."),
     ("x:i2#3", "s:i2", {"start": 520}, "my mother never measured anything, she tasted", "Learned to taste rather than measure from a parent."),
     ("x:i3#1", "s:i3", {"start": 30}, "after forty years I still ask the butcher what to do", "Asks experts in shops for advice."),
     ("x:i3#2", "s:i3", {"start": 250}, "I write the changes in the margin of the book", "Keeps notes of what changed between attempts."),
     ("x:notes#1", "s:notes", {"page": 1, "line": 5, "box": [0.11, 0.23, 0.62, 0.03]}, "Several keep a notebook of what they changed.", "The club confirms keeping notes of changes."),
     ("x:notes#2", "s:notes", {"page": 2, "line": 3}, "Tasting as you go came up in every session.", "Tasting while cooking is common across the club."),
     ("x:fridge#1", "s:fridge", {"box": [0.13, 0.30, 0.55, 0.27]}, "less salt in the water / garlic last, not first", "Writes down one change per attempt on the fridge."),
     ("x:fridge#2", "s:fridge", {"box": [0.13, 0.50, 0.55, 0.10]}, "ask Maria about the sauce", "Plans to ask someone who knows.")]
for xid, sid, loc, q, say in X:
    emit(type="excerpt", id=xid, source=sid, loc=loc, quote=q, check="ok", say=say, inputs=[sid], by="model:small-coder", at=T1)

C = [("c:people", "Learning from people", None, 1, "Advice, demonstration or feedback from other people."),
     ("c:watch", "Cook alongside someone", "c:people", 1, "Watching and copying someone in the same kitchen."),
     ("c:feedback", "Ask eaters for feedback", "c:people", 2, "Using the people who eat the food to judge it."),
     ("c:ask", "Ask experts", "c:people", 3, "Asking people with trade knowledge, such as butchers or grocers."),
     ("c:taste", "Taste, don't measure", "c:people", 4, "Judging by taste instead of quantities."),
     ("c:practice", "Deliberate practice", None, 2, "Structured repetition and reflection on attempts."),
     ("c:repeat", "Repeat and vary one thing", "c:practice", 1, "Cooking the same dish and changing one variable."),
     ("c:fail", "Learn from failure", "c:practice", 2, "Mistakes as the main teacher."),
     ("c:notes", "Keep notes", "c:practice", 3, "Recording changes and results between attempts.")]
for cid, label, parent, order, d in C:
    emit(type="code", id=cid, label=label, parent=parent, order=order, **{"def": d}, by="model:small-coder", at=T1)
A = [("x:i1#1", "c:watch"), ("x:i1#2", "c:fail"), ("x:i1#3", "c:repeat"), ("x:i2#1", "c:feedback"), ("x:i2#2", "c:repeat"),
     ("x:i2#3", "c:taste"), ("x:i3#1", "c:ask"), ("x:i3#2", "c:notes"), ("x:notes#1", "c:notes"), ("x:notes#2", "c:taste"),
     ("x:fridge#1", "c:notes"), ("x:fridge#2", "c:ask")]
for x, c in A:
    emit(type="assign", id=f"a:{x}", excerpt=x, code=c, fit="good", primary=True, inputs=[x, c], by="model:small-coder", at=T1)

# Ana revises (each edit carries base: the version she saw)
emit("latest", type="code", id="c:taste", parent="c:practice", order=4, why="Tasting is a skill practised over time, not advice from a person", by="human:ana", at=T2)
emit(type="code", id="c:safe", label="Make room to experiment", parent="c:practice", order=1.5,
     **{"def": "Choosing low-pressure moments for trying new things."}, inputs=["x:i2#2"], by="human:ana", at=T2)
emit("latest", type="assign", id="a:x:i2#2", status="retired", why="Moved to the new code", by="human:ana", at=T2)
emit(type="assign", id="a2:x:i2#2", excerpt="x:i2#2", code="c:safe", primary=True, inputs=["x:i2#2", "c:safe"], by="human:ana", at=T2)
emit(type="link", id="l:1", **{"from": "c:people", "to": "c:practice"}, rel="feeds", why="Advice and feedback from others give practice its next change.",
     inputs=["x:i2#1", "x:i1#3"], by="human:ana", at=T2)
emit(type="link", id="l:2", **{"from": "c:fail", "to": "c:notes"}, rel="leads to", why="Interviewees who learned from failure started writing down what changed.",
     inputs=["x:i3#2", "x:fridge#1"], by="human:ana", at=T2)
emit(type="note", id="n:1", on="c:taste", text="Only one interview mentions this; the club notes support it.", by="human:ana", at=T2)

# Ben and Chen edit "Keep notes" at the same time, from the same version: same base
seen = last_rev["c:notes"]
r_ben = emit(seen, type="code", id="c:notes", label="Keep a cooking log", why="Log is the word the club uses", by="human:ben", at=T3)
r_chen = emit(seen, type="code", id="c:notes", label="Write down what changed", **{"def": "Recording each change and its result, on paper or a fridge note."},
              why="Closer to what people describe", by="human:chen", at="2026-11-21T11:41:00+02:00")
# Ana resolves the label conflict; Chen's definition had no rival and stays
emit(last_rev["c:notes"], type="code", id="c:notes", label="Write down what changed", resolves=[r_ben, r_chen],
     why="Kept Chen's label", by="human:ana", at="2026-11-21T12:10:00+02:00")

(HERE / "home-cooks.thematic.jsonl").write_text("// Invented demo data for Thematic 0.1, built by make_demo.py. Open it in viewer.html.\n" + "\n".join(lines) + "\n", encoding="utf-8")
print(f"wrote home-cooks.thematic.jsonl: {len(lines)} lines, and sources/ ({', '.join(p.name for p in SRC.iterdir())})")
