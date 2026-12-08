"""Record what a pipeline run does, as it happens, so the viewer's Live tab can tell its story.

A run is one step of the pipeline (extract, tree, assign, revise, links) over one creator. It is made of tasks, such as
one video or one batch of sixty items, which may run side by side. Every event is one JSON line in
data/runs/<run>.events.jsonl, and data/runs/index.json lists the runs. The events hold the prompts and the model's
answers, which quote other people's words, so the files stay in data/ and are never committed.

Events, each with "t" (ISO time), "seq" and "run"; in a run that follows a whole method, task events also carry "stage":
  run.start    step, creator, model, effort, prompt {path, sha256, parts}, tasks [{id, label}], about, method, engine
  stage.start  stage, does                                 a stage of the study's method begins (step "run" only)
  stage.done   stage, does, summary
  task.start   task, label, input {kind, ...}             what goes in, in a form the page can show
  task.prompt  task, text                                  the exact prompt sent to the model
  task.model   task, item                                  each event the model tool reports (reasoning, answer)
  task.usage   task, usage                                 tokens: input, cached, output, reasoning
  task.output  task, output                                the parsed answer
  task.result  task, kind, rows                            what the step made of it: quote checks, placements, nodes
  task.done    task, seconds                               or task.failed with error
  run.done     status, summary
  run.note     text, by                                    a message someone sent the run while it worked
  run.stopping by                                          a stop was asked for: running tasks finish, the rest are skipped
  run.paused, run.resumed                                  the server paused or resumed the run's processes
  task.skipped task                                        a task that did not start because the run is stopping

A run is steered through data/runs/<run>.control.jsonl. The server appends lines such as {"type": "stop"} or
{"type": "note", "text": "..."}; the run reads them about twice a second and records each one as an event.
"""
import atexit
import hashlib
import json
import threading
import uuid
from datetime import datetime
from pathlib import Path


def now():
    return datetime.now().astimezone().isoformat(timespec="milliseconds")


class RunLog:
    def __init__(self, runs_dir, step, creator, model, effort, prompt_path=None, tasks=(), about="", method=None, engine=None):
        self.dir = Path(runs_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.id = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{step}-{uuid.uuid4().hex[:4]}"
        self.file = self.dir / f"{self.id}.events.jsonl"
        self.control = self.dir / f"{self.id}.control.jsonl"
        self.stopping = False
        self._read = 0
        self.lock = threading.Lock()
        self.seq = 0
        self.counts = {"tasks": len(tasks), "done": 0, "failed": 0, "input_tokens": 0, "output_tokens": 0}
        self.meta = {"id": self.id, "step": step, "creator": creator, "model": model, "effort": effort,
                     "started": now(), "status": "running", "events": self.file.name}
        prompt = None
        if prompt_path:
            p = Path(prompt_path)
            parts = p.with_suffix(".parts.json")
            prompt = {"path": p.resolve().relative_to(Path(__file__).resolve().parents[1]).as_posix() if p.resolve().is_relative_to(Path(__file__).resolve().parents[1]) else p.name, "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
                      "text": p.read_text(), "parts": json.loads(parts.read_text()) if parts.exists() else []}
        self.emit("run.start", step=step, creator=creator, model=model, effort=effort, prompt=prompt,
                  tasks=[{"id": t[0], "label": t[1]} for t in tasks], about=about, method=method, engine=engine)
        self._index()
        atexit.register(self._exit)
        try:  # a stop from the server ends the process with SIGTERM; exit normally so the run is marked stopped
            import signal
            import sys
            def on_term(*_):  # record the stop first: a process waiting on a model call may be killed before it exits
                self._exit()
                sys.exit(143)
            signal.signal(signal.SIGTERM, on_term)
            signal.signal(signal.SIGHUP, on_term)
        except ValueError:  # not the main thread
            pass
        print(f"{now()} run {self.id} recording to data/runs/", flush=True)  # the server reads this to steer the run
        threading.Thread(target=self._watch, daemon=True).start()

    def _watch(self):
        """Read the control file as the server appends to it, and record what it says."""
        import time
        while self.meta["status"] == "running":
            try:
                text = self.control.read_text(encoding="utf-8") if self.control.exists() else ""
            except OSError:
                text = ""
            for line in text[self._read:].splitlines():
                try:
                    c = json.loads(line)
                except ValueError:
                    continue
                kind, by, at = c.get("type"), c.get("by", "you"), c.get("t")
                if kind == "stop" and not self.stopping:
                    self.stopping = True
                    self.emit("run.stopping", by=by, at=at)
                elif kind == "note":
                    self.emit("run.note", text=str(c.get("text", ""))[:2000], by=by, at=at)
                elif kind in ("paused", "resumed"):
                    self.emit(f"run.{kind}", by=by, at=at)
            self._read = len(text)
            time.sleep(0.5)

    def skip(self, task_id):
        """True when the run is stopping, after recording that this task was skipped."""
        if self.stopping:
            self.emit("task.skipped", task=task_id)
        return self.stopping

    def _exit(self):
        # a run whose process ends without finishing (a crash, Ctrl-C) is marked stopped, not left running
        if self.meta["status"] == "running":
            self.done(status="stopped", **{k: self.counts[k] for k in ("done", "failed")})

    def emit(self, event, **fields):
        with self.lock:
            self.seq += 1
            line = json.dumps({"t": now(), "seq": self.seq, "run": self.id, "type": event, **fields}, ensure_ascii=False)
            with self.file.open("a", encoding="utf-8") as fh:
                fh.write(line + "\n")
            if event == "task.done":
                self.counts["done"] += 1
            elif event == "task.failed":
                self.counts["failed"] += 1
            elif event == "task.usage":
                u = fields.get("usage") or {}
                self.counts["input_tokens"] += u.get("input_tokens", 0)
                self.counts["output_tokens"] += u.get("output_tokens", 0)
        if event in ("task.done", "task.failed"):
            self._index()

    def task(self, task_id, label, stage=None, **inp):
        extra = {"stage": stage} if stage else {}
        self.emit("task.start", task=task_id, label=label, input=inp, **extra)
        return lambda event, **f: self.emit(event, task=task_id, **extra, **f)

    def stage(self, sid, does, event="start", **f):
        """A stage of the method begins or ends."""
        self.emit(f"stage.{event}", stage=sid, does=does, **f)
        self._index()

    def add_tasks(self, n=1):
        """Tasks that are only known once the run is under way, such as batches placed as sources are read."""
        with self.lock:
            self.counts["tasks"] += n

    def done(self, status="done", **summary):
        if self.stopping and status == "done":
            status = "stopped"
        self.meta.update(status=status, ended=now())
        self.emit("run.done", status=status, summary=summary)
        self._index()

    def _index(self):
        with self.lock:
            idx_file = self.dir / "index.json"
            try:
                idx = json.loads(idx_file.read_text())
            except (OSError, ValueError):
                idx = {"runs": []}
            entry = {**self.meta, **self.counts}
            idx["runs"] = [r for r in idx["runs"] if r["id"] != self.id] + [entry]
            tmp = idx_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(idx, ensure_ascii=False, indent=1))
            tmp.replace(idx_file)
