#!/usr/bin/env python3
"""Write two invented run logs for the home-cooks demo into examples/runs/, so the viewer's Live tab can be shown
without real data. They use the real prompt templates from pipeline/prompts, filled with the invented interviews.
Every run says it is invented, and its times and token counts are illustrative, not measured.

Usage: python3 thematic/examples/make_demo_runs.py
"""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROMPTS = HERE.parents[1] / "pipeline" / "prompts"
OUT = HERE / "runs"
T0 = datetime(2026, 11, 21, 10, 20, 0, tzinfo=timezone(timedelta(hours=2)))
NOTE = "Invented demo run. The interviews are made up, and the times and token counts are illustrative, not measured."

INTERVIEWS = {
    "i1": ("Interview 1: student, 21", [
        (12, "Honestly I never learned from a book."),
        (42, "I just copied what my flatmate did, standing next to her."),
        (95, "She never explained much, I watched her hands."),
        (188, "burning the rice three times taught me more than any video"),
        (240, "Now I set a timer, which sounds obvious."),
        (402, "I cook the same pasta every Sunday so I can change one thing"),
        (430, "One week less salt, the next week more garlic."),
    ], [
        ("Learn by cooking beside someone and copying what they do.", "I just copied what my flatmate did, standing next to her.", 2, 2, "do", ["watching others"]),
        ("Treat a failed dish as the lesson, not as a sign to stop.", "burning the rice three times taught me more than any video", 4, 4, "principle", ["learning from failure"]),
        ("Repeat one dish and change a single thing each time.", "I cook the same pasta every Sunday so I can change one thing", 6, 6, "exercise", ["deliberate practice"]),
    ]),
    "i2": ("Interview 2: parent, 38", [
        (20, "With two kids there is not much time."),
        (65, "my kids rate dinner out of ten, so I know what worked"),
        (120, "A seven is fine on a Tuesday."),
        (310, "I only try new recipes on Saturdays when there's no rush"),
        (520, "my mother never measured anything, she tasted"),
        (560, "I still can't tell you how much salt I use."),
    ], [
        ("Ask the people who eat your food to rate it.", "my kids rate dinner out of ten, so I know what worked", 2, 2, "do", ["family feedback"]),
        ("Try new recipes only when there is no time pressure.", "I only try new recipes on Saturdays when there's no rush", 4, 4, "do", ["low pressure"]),
        ("Learn to judge by tasting rather than measuring.", "my mother never measured anything, she tasted", 5, 5, "principle", ["tasting"]),
    ]),
    "i3": ("Interview 3: retiree, 67", [
        (30, "after forty years I still ask the butcher what to do"),
        (70, "They know the meat better than any recipe."),
        (250, "I write the changes in the margin of the book"),
        (300, "My cookbooks are full of pencil."),
    ], [
        ("Ask shopkeepers who know the ingredients for advice.", "after forty years I still ask the butcher what to do", 1, 1, "do", ["asking experts"]),
        ("Write down what you changed, next to the recipe.", "I write the changes in the margin of the book", 3, 3, "do", ["keeping notes"]),
    ]),
}
TREE = [("c:people", "", "Learning from people"), ("c:watch", "c:people", "Cook alongside someone"), ("c:feedback", "c:people", "Ask eaters for feedback"),
        ("c:ask", "c:people", "Ask experts"), ("c:practice", "", "Deliberate practice"), ("c:repeat", "c:practice", "Repeat and vary one thing"),
        ("c:fail", "c:practice", "Learn from failure"), ("c:notes", "c:practice", "Write down what changed"), ("c:taste", "c:practice", "Taste, don't measure"),
        ("c:safe", "c:practice", "Make room to experiment")]
PLACE = {"i1#1": ("c:watch", "good"), "i1#2": ("c:fail", "good"), "i1#3": ("c:repeat", "good"), "i2#1": ("c:feedback", "good"),
         "i2#2": ("c:safe", "good"), "i2#3": ("c:taste", "loose"), "i3#1": ("c:ask", "good"), "i3#2": ("c:notes", "good")}


class Log:
    def __init__(self, rid, step):
        self.rid, self.step, self.lines, self.seq = rid, step, [], 0

    def emit(self, at, event, **f):
        self.seq += 1
        self.lines.append({"t": (T0 + timedelta(seconds=at)).isoformat(timespec="milliseconds"), "seq": self.seq, "run": self.rid, "type": event, **f})


def prompt_meta(name):
    p = PROMPTS / f"{name}.md"
    return {"path": f"pipeline/prompts/{p.name}", "sha256": hashlib.sha256(p.read_bytes()).hexdigest(), "text": p.read_text(),
            "parts": json.loads((PROMPTS / f"{name}.parts.json").read_text())}


def extract_run():
    log = Log("demo-extract", "extract")
    log.emit(0, "run.start", step="extract", creator="home-cooks", model="small-coder", effort="medium", prompt=prompt_meta("extract-advice"),
             tasks=[{"id": k, "label": v[0]} for k, v in INTERVIEWS.items()], about="3 invented interviews, 2 at a time", demo=NOTE)
    plan = {"i1": (0.2, 34), "i2": (0.4, 47), "i3": (35.2, 29)}  # start, seconds the model takes
    template = (PROMPTS / "extract-advice.md").read_text()
    for k, (label, segs, items) in INTERVIEWS.items():
        s0, took = plan[k]
        lines = "\n".join(f"[{i + 1}] {t}" for i, (_, t) in enumerate(segs))
        prompt = template.replace("{creator_name}", "Home cooks").replace("{creator}", "home-cooks").replace("{date}", "2026-10-02") \
            .replace("{caption}", "").replace("{transcript}", lines)
        log.emit(s0, "task.start", task=k, label=label, input={"kind": "transcript", "seconds": segs[-1][0] + 30, "words": sum(len(t.split()) for _, t in segs),
                                                             "caption": "", "segments": [{"n": i + 1, "start": st, "text": t} for i, (st, t) in enumerate(segs)]})
        log.emit(s0 + 0.3, "task.prompt", task=k, text=prompt)
        log.emit(s0 + took * 0.6, "task.model", task=k, item={"type": "reasoning", "text": "Looking for each piece of advice and the exact words that carry it."})
        answer = {"items": [{"advice": a, "quote": q, "source": "transcript", "from": f, "to": t, "why": "", "example": "", "applies_to": "cooking at home", "kind": kd, "labels": lb}
                            for a, q, f, t, kd, lb in items], "note": f"An interview with {len(items)} pieces of advice about learning to cook."}
        log.emit(s0 + took, "task.model", task=k, item={"type": "agent_message", "text": json.dumps(answer, ensure_ascii=False)})
        log.emit(s0 + took + 0.1, "task.usage", task=k, usage={"input_tokens": 2400 + 40 * len(segs), "cached_input_tokens": 1800, "output_tokens": 160 * len(items) + 300, "reasoning_output_tokens": 300})
        log.emit(s0 + took + 0.3, "task.result", task=k, kind="quotes", rows=[{"advice": a, "quote": q, "from": f, "to": t, "source": "transcript", "kind": kd, "quote_ok": True, "labels": lb}
                                                                          for a, q, f, t, kd, lb in items])
        log.emit(s0 + took + 0.4, "task.done", task=k, seconds=round(took))
    log.emit(64.8, "run.done", status="done", summary={"done": 3, "failed": 0})
    return log


def assign_run():
    log = Log("demo-assign", "assign")
    a0 = 80
    rows = [{"key": f"{k}#{i + 1}", "advice": it[0]} for k, (_, _, items) in INTERVIEWS.items() for i, it in enumerate(items)]
    log.emit(a0, "run.start", step="assign", creator="home-cooks", model="small-coder", effort="medium", prompt=prompt_meta("assign-tags"),
             tasks=[{"id": "b1", "label": "Batch 1 of 1"}], about="8 items in one batch, on a tree of 10 nodes", demo=NOTE)
    tree = "\n".join(("  " if p else "") + f"{i}  {n}" for i, p, n in TREE)
    prompt = (PROMPTS / "assign-tags.md").read_text().replace("{creator_name}", "Home cooks").replace("{creator}", "home-cooks").replace("{tree}", tree) \
        .replace("{items}", "\n".join(f"{r['key']} | {r['advice']}" for r in rows))
    log.emit(a0 + 0.2, "task.start", task="b1", label="Batch 1 of 1", input={"kind": "items", "rows": rows})
    log.emit(a0 + 0.4, "task.prompt", task="b1", text=prompt)
    names = {i: n for i, _, n in TREE}
    parents = {i: p for i, p, _ in TREE}
    answer = {"assignments": [{"key": r["key"], "tag": PLACE[r["key"]][0], "also": "", "fit": PLACE[r["key"]][1], "comment": ""} for r in rows]}
    log.emit(a0 + 27, "task.model", task="b1", item={"type": "agent_message", "text": json.dumps(answer)})
    log.emit(a0 + 27.1, "task.usage", task="b1", usage={"input_tokens": 1900, "cached_input_tokens": 1200, "output_tokens": 420, "reasoning_output_tokens": 120})
    log.emit(a0 + 27.3, "task.result", task="b1", kind="placements", rows=[
        {"key": r["key"], "advice": r["advice"], "tag": PLACE[r["key"]][0], "tag_name": names[PLACE[r["key"]][0]],
         "path": [names[parents[PLACE[r["key"]][0]]], names[PLACE[r["key"]][0]]], "fit": PLACE[r["key"]][1], "also": None, "comment": ""} for r in rows])
    log.emit(a0 + 27.4, "task.done", task="b1", seconds=27)
    log.emit(a0 + 27.6, "run.done", status="done", summary={"assigned": 8, "left": 0})
    return log


def main():
    OUT.mkdir(exist_ok=True)
    index = []
    for log in (extract_run(), assign_run()):
        f = OUT / f"{log.rid}.events.jsonl"
        f.write_text("\n".join(json.dumps(e, ensure_ascii=False) for e in log.lines) + "\n", encoding="utf-8")
        start, end = log.lines[0]["t"], log.lines[-1]["t"]
        index.append({"id": log.rid, "step": log.step, "creator": "home-cooks", "model": "small-coder", "effort": "medium", "started": start, "ended": end,
                      "status": "done", "events": f.name, "demo": True})
    (OUT / "index.json").write_text(json.dumps({"runs": index}, indent=1))
    print(f"wrote {len(index)} invented runs to {OUT}")


if __name__ == "__main__":
    main()
