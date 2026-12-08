#!/usr/bin/env python3
"""Turn Instagram reels (or any yt-dlp URL) into transcripts, keeping nothing else on disk.

For each URL: read public metadata, download the AUDIO-ONLY stream to a temporary folder, convert it to 16 kHz WAV,
transcribe it locally with whisper.cpp, write the transcript, and delete the audio and WAV straight away (even on
failure). No video is ever downloaded. One reel at a time, with a pause between reels.

Usage:
  .venv/bin/python pipeline/transcribe.py URL [URL ...]
  .venv/bin/python pipeline/transcribe.py --file data/links/<creator>.txt     one URL per line
Output: data/transcripts/<creator>/<id>.json   (ignored by Git; third-party content)
"""
import argparse
import json
import random
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "transcripts"
MODEL = Path.home() / ".cache" / "whisper" / "ggml-large-v3-turbo-q5_0.bin"
YTDLP = ROOT / ".venv" / "bin" / "yt-dlp"
THREADS = 4  # keep the machine responsive


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if p.returncode != 0:
        raise RuntimeError(f"{Path(cmd[0]).name} failed: {(p.stderr or p.stdout)[-300:]}")
    return p.stdout


def transcribe(url):
    short = url.rstrip("/").split("/")[-1]
    done = list(OUT.glob(f"*/{short}.json"))
    if done:  # already transcribed: no request to the site at all
        return done[0], "exists"
    meta = json.loads(run([str(YTDLP), "-J", "--no-warnings", url]))
    creator = meta.get("channel") or meta.get("uploader_id") or "unknown"
    vid = meta["id"]
    dest = OUT / creator / f"{vid}.json"
    if dest.exists():
        return dest, "exists"
    tmp = Path(tempfile.mkdtemp(prefix="reel-", dir=ROOT / "data"))
    try:
        run([str(YTDLP), "-f", "bestaudio", "--no-warnings", "--no-part", "-o", str(tmp / "audio.%(ext)s"), url])
        audio = next(tmp.glob("audio.*"))
        wav = tmp / "audio.wav"
        run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(audio), "-ar", "16000", "-ac", "1", str(wav)])
        audio.unlink()  # the compressed audio is no longer needed
        run(["whisper-cli", "-m", str(MODEL), "-f", str(wav), "-t", str(THREADS), "-l", "auto", "-oj", "-np", "-of", str(tmp / "out")])
        w = json.loads((tmp / "out.json").read_text(errors="replace"))
        segs = [{"start": s["offsets"]["from"] / 1000, "end": s["offsets"]["to"] / 1000, "text": s["text"].strip()} for s in w.get("transcription", [])]
        rec = {
            "id": vid, "url": url, "creator": creator, "creator_name": meta.get("uploader"), "date": meta.get("upload_date"),
            "caption": meta.get("description"), "likes": meta.get("like_count"), "comments": meta.get("comment_count"),
            "seconds": round(segs[-1]["end"], 1) if segs else None, "language": w.get("result", {}).get("language"),
            "transcriber": f"whisper.cpp {MODEL.name}", "segments": segs, "text": " ".join(s["text"] for s in segs),
        }
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(rec, ensure_ascii=False, indent=1))
        return dest, "ok"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)  # never keep audio, WAV or intermediate files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("urls", nargs="*")
    ap.add_argument("--file")
    a = ap.parse_args()
    urls = list(a.urls) + ([l.strip() for l in Path(a.file).read_text().splitlines() if l.strip()] if a.file else [])
    for i, url in enumerate(urls):
        try:
            path, outcome = transcribe(url)
            print(f"{outcome:7} {path.relative_to(ROOT)}", flush=True)
        except Exception as e:  # noqa: BLE001
            outcome = "failed"
            print(f"failed  {url}  {e}", flush=True)
        if i < len(urls) - 1 and outcome != "exists":
            time.sleep(random.uniform(20, 40))


if __name__ == "__main__":
    sys.exit(main())
