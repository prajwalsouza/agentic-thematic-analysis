# Working in Thematic

This repository holds Thematic, a file format for thematic analysis with provenance on every line, together with its viewer, reference reader, model-coding pipeline and documentation. Start from [README.md](README.md) and [llms.txt](llms.txt).

## Documentation

Before writing, revising or reviewing any documentation, read [the documentation writing standard](docs/documentation-writing.md) and follow it. Give that path to any agent you delegate documentation to. Write every page in layers, as that standard's section *Start simple, then go deeper* describes. Open each page and each major section with a plain picture a five-year-old could follow, then name the real terms and define each one in a sentence, then give the precise fields, rules and edge cases. Keep it beautiful but clear, with short sentences, concrete examples and no padding. The first paragraph after a page's title is the plain picture of the page, and a section may open with one blockquote that begins with the words **In plain words.** in bold. Guides teach Thematic 0.1 and the tools as they exist. Run `.venv/bin/python scripts/check_docs.py` and `.venv/bin/python scripts/docs_site.py` after editing, then read the built pages. Passing checks do not replace reading the page.

## The format

- `spec/thematic-0.1.md` is the normative specification. Change the format there first, then the reader (`thematic/thematic.py`), the viewer (`thematic/viewer/`) and the guides, in that order.
- Never rewrite or reorder lines of a Thematic file. Changes are new lines. Interactive edits carry `base`.
- Rebuild the viewer with `python3 thematic/viewer/build.py` after editing anything in `thematic/viewer/`. Never edit `thematic/viewer.html` by hand.
- Rebuild the demo with `python3 thematic/examples/make_demo.py`. It must pass `python3 thematic/thematic.py check`.

## Data

Transcripts, quotes and Thematic files made from real sources are other people's words. They live in `data/`, which Git ignores, and never go into commits, documentation or examples. When collecting media, download audio only and delete it as soon as the transcript is written.

## Models

The pipeline calls models through `codex exec` (or `claude -p` with `--engine claude`) with a strict output schema in an empty read-only folder. Every prompt is a file in `pipeline/prompts/` and is fingerprinted into the Thematic file's agent records. Do not edit a prompt in the middle of a run without expecting a new agent to appear in the file.

Every study follows its `method` (spec section *Method*; the project line's `method`, else `pipeline/methods/blind-then-tree.json`). When you carry out any stage yourself, as Codex, Claude or any other agent:

- Give each unit (by default each source) its own fresh call: a new process or a new subagent, never your own conversation, and never a thread that has seen another unit.
- Give that call only what its stage `sees`. A coding call gets one source and nothing else: no other sources, no earlier codes, no tree.
- Put the stage's rule at the top of the call's prompt, in plain words (`pipeline/method.py` writes it).
- Run no more calls at once than the stage's `parallel`, and start each stage only when the method says.
- Record every answer in the run log the moment it arrives, so the work can be watched live, then check it with `python3 thematic/thematic.py audit FILE --runs data/runs`.
