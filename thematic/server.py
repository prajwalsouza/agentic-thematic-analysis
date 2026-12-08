#!/usr/bin/env python3
"""A small local server for the viewer: it serves the repository, starts engines and pipeline steps as separate
processes, streams what they print as it happens, and passes on stop, pause, resume and messages.

It listens on 127.0.0.1 only and starts nothing but the engines in engines/engines.json, the pipeline steps in
pipeline/code_advice.py and the conformance test. It never runs a command it was sent.

Usage: python3 thematic/server.py [--port 4300]
       then open http://127.0.0.1:4300/thematic/viewer.html?src=../data/thematic/FILE.thematic.jsonl
"""
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
ENGINES = json.loads((ROOT / "engines" / "engines.json").read_text())["engines"]
RUNS = ROOT / "data" / "runs"
QUEUE = ROOT / "data" / "queue"  # studies asked for from the viewer's New page, waiting for an agent to take them
PY = str(ROOT / ".venv" / "bin" / "python") if (ROOT / ".venv" / "bin" / "python").exists() else sys.executable
READER_COMMANDS = {"check", "stats", "conflicts", "outline", "fold"}
STEPS = {"extract", "tree", "assign", "report", "revise", "links", "run"}
RUN_ID = re.compile(r"\brun (\d{8}-\d{6}-[a-z]+-[0-9a-f]{4})\b")
JOBS, LOCK = {}, threading.Lock()


def now():
    return datetime.now().astimezone().isoformat(timespec="milliseconds")


def queued():
    """Every study waiting in the queue or taken from it, newest first."""
    QUEUE.mkdir(parents=True, exist_ok=True)
    items = []
    for f in QUEUE.glob("*.json"):
        try:
            items.append(json.loads(f.read_text()))
        except ValueError:
            continue
    return sorted(items, key=lambda x: x.get("asked", ""), reverse=True)


def enqueue(body):
    """A new study from the New page: a topic and questions, either of which may be empty. It is written to
    data/queue/<id>.json with status "queued"; an agent (Codex, Claude) takes it from there."""
    topic = str(body.get("topic", "")).strip()[:2000]
    qs = [q.strip()[:1000] for q in str(body.get("questions", "")).splitlines() if q.strip()][:50]
    if not topic and not qs:
        raise ValueError("write a topic or a question first")
    QUEUE.mkdir(parents=True, exist_ok=True)
    item = {"id": f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}", "topic": topic, "questions": qs,
            "asked": now(), "status": "queued", "by": str(body.get("by", "")).strip()[:80] or None}
    (QUEUE / f"{item['id']}.json").write_text(json.dumps(item, ensure_ascii=False, indent=1))
    return item


def engine(eid):
    e = next((x for x in ENGINES if x["id"] == eid), None)
    if not e:
        raise ValueError(f"unknown engine {eid}")
    return e


def available(e):
    first = e["run"][0]
    return (ROOT / first).exists() if "/" in first else any((Path(d) / first).exists() for d in os.environ.get("PATH", "").split(os.pathsep))


def repo_file(rel):
    """A Thematic file inside the repository, or an error. Paths may be relative to the viewer, as in ../data/x."""
    p = (ROOT / "thematic" / rel).resolve() if not rel.startswith("/") else (ROOT / rel.lstrip("/")).resolve()
    if ROOT not in p.parents or not re.search(r"\.(thematic|sift)\.jsonl$", p.name) or not p.exists():
        raise ValueError("choose a .thematic.jsonl file inside the repository")
    return p


class Job:
    def __init__(self, title, cmd, kind, engine_id=None):
        self.id = uuid.uuid4().hex[:8]
        self.title, self.cmd, self.kind, self.engine = title, cmd, kind, engine_id
        self.lines, self.runs, self.status, self.code = [], [], "running", None
        self.started, self.ended, self.paused, self.stops = now(), None, False, 0
        self.cond = threading.Condition()
        env = {**os.environ, "PYTHONUNBUFFERED": "1"}
        self.p = subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
                                  start_new_session=True, env=env)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.p.stdout:
            line = line.rstrip("\n")
            m = RUN_ID.search(line)
            with self.cond:
                if m and m.group(1) not in self.runs:
                    self.runs.append(m.group(1))
                self.lines.append({"t": now(), "text": line[:4000]})
                del self.lines[:-5000]
                self.cond.notify_all()
        self.code = self.p.wait()
        with self.cond:
            self.status = "done" if self.code == 0 else "stopped" if self.stops else "failed"
            self.ended = now()
            self.cond.notify_all()

    def info(self):
        return {"id": self.id, "title": self.title, "kind": self.kind, "engine": self.engine, "status": self.status,
                "paused": self.paused, "code": self.code, "started": self.started, "ended": self.ended, "runs": self.runs,
                "lines": len(self.lines), "command": " ".join(Path(c).name if i == 0 else c.replace(str(ROOT) + "/", "") for i, c in enumerate(self.cmd))}

    def control(self, line):
        for rid in self.runs:
            with (RUNS / f"{rid}.control.jsonl").open("a", encoding="utf-8") as fh:
                fh.write(json.dumps({"t": now(), **line}, ensure_ascii=False) + "\n")

    def signal(self, sig):
        try:
            os.killpg(self.p.pid, sig)
        except ProcessLookupError:
            pass

    def stop(self):
        """First a polite stop: a pipeline run finishes its running tasks and skips the rest. A second stop, or a job
        that records no run, ends the processes."""
        self.stops += 1
        if self.paused:
            self.resume()
        if self.runs and self.stops == 1:
            self.control({"type": "stop", "by": "you"})
        else:
            self.signal(signal.SIGTERM if self.stops <= 2 else signal.SIGKILL)

    def pause(self):
        if self.status == "running" and not self.paused:
            self.signal(signal.SIGSTOP)
            self.paused = True
            self.control({"type": "paused", "by": "you"})

    def resume(self):
        if self.paused:
            self.signal(signal.SIGCONT)
            self.paused = False
            self.control({"type": "resumed", "by": "you"})


def start(body):
    if body.get("pipeline"):
        step, creator = body["pipeline"].get("step"), body["pipeline"].get("creator", "")
        if step not in STEPS or not re.fullmatch(r"[\w.\-]+", creator) or not (ROOT / "data" / "transcripts" / creator).is_dir():
            raise ValueError("choose a pipeline step and a creator with transcripts")
        workers = max(1, min(8, int(body["pipeline"].get("workers", 3))))
        engine = body["pipeline"].get("engine", "codex")
        if engine not in ("codex", "claude", "fake"):
            raise ValueError("engine must be codex, claude or fake")
        # a whole run takes its parallel from the study's method; single steps may be given workers
        cmd = [PY, "pipeline/code_advice.py", step, creator, "--engine", engine] + (["--workers", str(workers)] if step in ("extract", "assign") and "workers" in body["pipeline"] else []) + \
            (["--redo"] if step == "assign" and body["pipeline"].get("redo") else [])
        return Job(f"{step} · {creator}", cmd, "pipeline", "python")
    if body.get("conformance"):
        return Job("Conformance test", [sys.executable, "tests/conformance.py", "--json"], "conformance")
    if body.get("build"):
        e = engine(body["build"])
        if not e.get("build"):
            raise ValueError(f"the {e['name']} engine needs no build")
        return Job(f"Build {e['name']}", e["build"], "build", e["id"])
    e = engine(body.get("engine", ""))
    command = body.get("command")
    if command not in READER_COMMANDS:
        raise ValueError(f"unknown command {command}")
    f = repo_file(body.get("file", ""))
    cmd = e["run"] + [command, str(f)] + (["--quotes"] if command == "outline" else [])
    return Job(f"{e['name']} · {command} · {f.name}", cmd, "reader", e["id"])


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def send_event(self, name, obj):
        self.wfile.write(f"event: {name}\ndata: {json.dumps(obj, ensure_ascii=False)}\n\n".encode())
        self.wfile.flush()

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return super().do_GET()
        try:
            parts = path.strip("/").split("/")[1:]
            if parts == ["about"]:
                return self.send_json({"name": "Thematic", "spec": (ROOT / "spec" / "VERSION").read_text().strip(), "server": "thematic/server.py"})
            if parts == ["queue"]:
                return self.send_json(queued())
            if parts == ["engines"]:
                return self.send_json([{**{k: e.get(k) for k in ("id", "name", "needs")}, "available": available(e), "buildable": bool(e.get("build"))} for e in ENGINES])
            if len(parts) == 3 and parts[0] == "engines" and parts[2] == "info":
                e, t0 = engine(parts[1]), time.time()
                if not available(e):
                    return self.send_json({"ok": False, "error": f"not installed: {e['needs']}"})
                p = subprocess.run(e["run"] + ["info"], cwd=ROOT, capture_output=True, text=True, timeout=15)
                if p.returncode != 0:
                    return self.send_json({"ok": False, "error": (p.stderr or p.stdout)[-300:]})
                return self.send_json({"ok": True, "ms": round((time.time() - t0) * 1000), **json.loads(p.stdout)})
            if parts == ["creators"]:
                d = ROOT / "data" / "transcripts"
                return self.send_json(sorted(x.name for x in d.iterdir() if x.is_dir()) if d.exists() else [])
            if parts == ["jobs"]:
                with LOCK:
                    return self.send_json([j.info() for j in sorted(JOBS.values(), key=lambda j: j.started, reverse=True)])
            if len(parts) == 3 and parts[0] == "jobs" and parts[2] == "stream":
                return self.stream_job(JOBS[parts[1]])
            if len(parts) == 3 and parts[0] == "runs" and parts[2] == "stream":
                return self.stream_run(parts[1])
            return self.send_json({"error": "not found"}, 404)
        except (KeyError, ValueError, subprocess.TimeoutExpired) as e:
            return self.send_json({"error": str(e)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            return

    def stream_job(self, job):
        """Every line the job printed so far, then each new line as it is printed, then its end."""
        self.sse()
        sent = 0
        try:
            while True:
                with job.cond:
                    while sent == len(job.lines) and job.status == "running":
                        if not job.cond.wait(timeout=15):
                            break
                    new, sent = job.lines[sent:], len(job.lines)
                    info = job.info()
                for ln in new:
                    self.send_event("line", ln)
                self.send_event("job", info)
                if info["status"] != "running" and sent == len(job.lines):
                    return
        except (BrokenPipeError, ConnectionResetError):
            return

    def stream_run(self, rid):
        """A run's events as they are written: the whole file first, then each new line."""
        if not re.fullmatch(r"[\w-]+", rid):
            raise ValueError("bad run id")
        f = RUNS / f"{rid}.events.jsonl"
        self.sse()
        pos, idle = 0, 0
        try:
            while True:
                text = f.read_text(encoding="utf-8") if f.exists() else ""
                chunk = text[pos:]
                cut = chunk.rfind("\n") + 1
                for line in chunk[:cut].splitlines():
                    if line.strip():
                        self.wfile.write(f"event: ev\ndata: {line}\n\n".encode())
                pos += cut
                self.wfile.write(b": keep-alive\n\n")
                self.wfile.flush()
                if '"type": "run.done"' in chunk[:cut] or '"type":"run.done"' in chunk[:cut]:
                    self.send_event("end", {})
                    return
                idle = idle + 1 if not cut else 0
                time.sleep(0.3)
        except (BrokenPipeError, ConnectionResetError):
            return

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            parts = path.strip("/").split("/")[1:]
            if parts == ["queue"]:
                return self.send_json(enqueue(body))
            if parts == ["jobs"]:
                job = start(body)
                with LOCK:
                    JOBS[job.id] = job
                return self.send_json(job.info())
            if len(parts) == 3 and parts[0] == "jobs":
                job = JOBS[parts[1]]
                act = parts[2]
                if act == "stop":
                    job.stop()
                elif act == "pause":
                    job.pause()
                elif act == "resume":
                    job.resume()
                elif act == "message":
                    text = str(body.get("text", "")).strip()[:2000]
                    if not text:
                        raise ValueError("empty message")
                    if not job.runs:
                        raise ValueError("this job records no run, so it cannot read messages")
                    job.control({"type": "note", "text": text, "by": "you"})
                else:
                    raise KeyError(act)
                return self.send_json(job.info())
            return self.send_json({"error": "not found"}, 404)
        except (KeyError, ValueError) as e:
            return self.send_json({"error": str(e)}, 400)


def main():
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 4300
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    print(f"Thematic server on http://127.0.0.1:{port}/thematic/viewer.html (Ctrl-C to stop)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        for j in JOBS.values():
            if j.status == "running":
                j.signal(signal.SIGTERM)


if __name__ == "__main__":
    main()
