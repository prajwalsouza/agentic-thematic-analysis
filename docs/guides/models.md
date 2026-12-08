# Code transcripts with a model

Imagine a helper who watches many short videos, writes down every tip the speaker gives, and then sorts the tips into labelled boxes. That helper is a small language model, and this guide shows the steps it follows. You stay in charge, because every step leaves a record you can check.

This guide follows the pipeline in `pipeline/` from a list of video links to a coded Thematic file. The pipeline was built to collect every piece of advice a creator gives in short videos and organise it into a tag tree. It runs models through the Codex or Claude command-line tools. One command, `run`, carries out the study's whole method, and each step is also a command of its own that can be stopped and resumed. You can adapt the pipeline to other questions by changing its prompts.

## What you need

The pipeline needs Python 3 with `yt-dlp`, the `ffmpeg` and `whisper-cli` programs for local transcription, a Whisper model file, and a signed-in command-line tool for the model. That tool is `codex` by default, or `claude` with `--engine claude`. Create the Python environment once from the repository folder.

```sh
python3 -m venv .venv && .venv/bin/pip install -U yt-dlp markdown
```

Everything the pipeline produces goes into `data/`, which Git ignores. Transcripts and quotes from them are other people's words, so they stay on your computer.

## Find the sources on the web

> **In plain words.** Sometimes nobody gives you the material. Then one helper searches and makes a list of good pages. After that, a separate helper visits each page on the list, alone, and copies it out exactly.

When a study starts from a question instead of a folder of material, its first stage is a search (spec section *Search*). `pipeline/search.py` carries it out in two layers. First, one call with the web search tool reads the question and the brief and lists candidate pages. Then one fresh call per page, with only the page-fetching tool, copies out what the study needs, word for word. A page that does not hold a source, such as an error page or a paywall, is dropped, and the call says why.

```sh
.venv/bin/python pipeline/search.py run chicken-biryani --name "Chicken biryani" \
  --question "How is chicken biryani made around the world, and is there a standard process underneath the variations?" \
  --brief "Chicken biryani recipes from as many regions, cultures and kinds of website as possible" \
  --needs "The recipe: every ingredient list and every method step" --want 16
```

The result is an ordinary package in `data/packages/<study>/`: one Markdown file per page in `sources/`, a `sources.csv` row per page with its `url`, site and the time it was fetched, and `search.json` with every candidate and what became of it. Running the command again adds pages it has not tried yet, so a second, narrower brief fills the gaps. When the study's Thematic file already exists, each kept page goes into it the moment it is kept, so the viewer counts up as the search works. To code the pages, `pipeline/package_text.py STUDY` writes each one as numbered lines, and `pipeline/code_advice.py run STUDY --prompts recipes` codes them with prompts written for recipes. The coding is added to the study's file as new lines, and the file's own sources and project line stay as they are. The calls run through `claude -p` with Claude Haiku by default (`--model` changes it). Each call starts in an empty folder with no settings or memory, and each answer is written to the run log as it arrives.

## Turn videos into transcripts

> **In plain words.** First the computer listens to each video and types out what was said. It keeps the typed words and throws the sound away.

Put one video or reel link per line in a text file, then run the transcriber.

```sh
.venv/bin/python pipeline/transcribe.py --file data/links/creator.txt
```

For each link, the transcriber downloads only the audio, converts it, transcribes it locally with Whisper and writes `data/transcripts/<creator>/<id>.json`. It deletes the audio straight away, including when a step fails, so nothing but the transcript remains on disk. It pauses 20 to 40 seconds between videos and skips any video it has already transcribed, so it can be stopped and run again safely.

## Run the whole method

> **In plain words.** Each video is read by a helper who sees only that one video, in a room alone. As soon as a few videos are read, a first set of boxes is made from the notes, and from then on each new note is put in a box the moment it arrives. At the end the boxes are tidied and everything is sorted again.

The study's *method* is the written rule for how it is worked. It lists the *stages*, such as coding, building the tree and placing, in the order they run. For each stage it says what one model call works on, what that call may see and how many calls run at once. It lives on the `project` line of the Thematic file, so it is decided before the work starts and travels with the results. The specification's section *Method* defines it.

When the file declares no method, the pipeline follows `pipeline/methods/blind-then-tree.json`, or a file you name with `--method`. That method codes each video blind, three at a time. It builds a first tree once five videos are coded, and from then on it places each video's advice as soon as the video is read. When every video is placed, it revises the tree from the advice that fit loosely or nowhere, places everything again and links the branches. The `run` command carries it out as one recorded run.

```sh
.venv/bin/python pipeline/code_advice.py run creator
.venv/bin/python pipeline/code_advice.py run creator --engine claude --model claude-sonnet-5-5
```

Every call is a fresh process in an empty, read-only folder, so it sees nothing but its prompt. Codex runs as `codex exec` with a read-only sandbox. Claude runs as `claude -p` with no tools, no MCP servers, no settings files and no saved session. Every prompt begins with its stage's rule in plain words. For coding, it tells the model that it reads one video of many, that other videos are read by readers who cannot see its notes, and that the sorting into themes happens later. Every answer is written to the run log the moment it arrives, so the viewer's Live tab shows each new piece of advice, each first tree and each placement as it happens, and moves to each stage as it begins.

To try the pipeline and the viewer without calling a model, use `--engine fake`. It answers in the right shape from the prompt alone. Set `THEMATIC_DATA` to another folder so a trial never touches a real study.

```sh
THEMATIC_DATA=$PWD/data/trial .venv/bin/python pipeline/code_advice.py run creator --engine fake
```

The run writes the method it followed into the Thematic file, and its log names the method's fingerprint. Afterwards, `thematic.py audit` checks that the work kept to the method. It confirms that each coding call was given exactly one video, that no stage ran more calls at once than allowed, and that no stage started too early.

```sh
python3 thematic/thematic.py audit data/thematic/creator.thematic.jsonl --runs data/runs
```

The steps below are the same stages, one command each.

## Extract the advice

> **In plain words.** Next the model reads each transcript and lists every tip in it. Then a script checks that the words the model quoted really appear in the transcript.

The first coding step reads one transcript at a time and lists every piece of advice in it. Try it on a few videos first.

```sh
.venv/bin/python pipeline/code_advice.py extract creator --limit 5
```

For each item, the model returns the advice as a plain instruction, the exact words it is based on, the reason and example the creator gave, and a few labels. The script then looks for each quote in the transcript and records whether it found it. In the first real run, 932 of 942 quotes were found word for word. Every prompt begins with the coding stage's rule, so even a single step tells the model that it sees one video and nothing else. When the pilot looks right, run the rest. The number of videos read at once is the method's `parallel`, unless you give `--workers`.

```sh
.venv/bin/python pipeline/code_advice.py extract creator --workers 3
```

## Build, revise and apply the tag tree

> **In plain words.** Now the model makes a set of labelled boxes, puts each tip in the best box, counts what landed where, and then tidies the boxes once.

Four more steps turn the list of advice into a codebook. `tree` gives the model every item at once and asks for a tag tree, each node with a definition. The tree has as many levels as the advice needs, so one branch may stop at two levels while another goes five deep. The model returns it as a flat list of nodes that each name their parent, the same shape a Thematic file uses. `assign` places every item on the most specific node that fits, and sometimes on a second one, in batches of sixty and records whether it fits well or only loosely. `report` counts the items on each tag. `revise` then gives the model the tree with those counts, together with the items that fit nowhere or only loosely, and asks for a cleaner tree. After revising, assign and report again.

```sh
.venv/bin/python pipeline/code_advice.py tree creator
.venv/bin/python pipeline/code_advice.py assign creator --workers 3
.venv/bin/python pipeline/code_advice.py report creator
.venv/bin/python pipeline/code_advice.py revise creator
.venv/bin/python pipeline/code_advice.py assign creator --workers 3
```

Small models tend to add a tag for every odd item, which makes a tree longer without making it better. The revision prompt therefore limits growth. Every added tag must be paid for by a merge, a new tag needs at least two items, and a definition should be widened before a tag is split. The revise step also refuses a revised tree that drops nodes or leaves a node without its parent, and it changes no files when it refuses. In the real run, the first tree had 159 nodes up to five levels deep. The revised tree had 158 nodes up to four levels deep, and the items that fit well rose from 798 to 823 of 942. An earlier version of the pipeline forced exactly three levels and reported 880 good fits, but against broader tags, so the two figures do not compare directly.

## Draw the links and write the Thematic file

The last steps say how the boxes relate to each other and save everything as one Thematic file. The `links` step asks the model how the themes relate, such as which step usually comes before another, for the flowchart. The `report` step writes the Thematic file and a readable catalogue.

```sh
.venv/bin/python pipeline/code_advice.py links creator
.venv/bin/python pipeline/code_advice.py report creator
```

The Thematic file is `data/thematic/<creator>.thematic.jsonl`. Every model step appears in it as its own agent, with the model, the effort setting and the SHA-256 fingerprint of the prompt file. The first tree and its assignments stay in the file, and the revision is recorded as changes to them, so you can see exactly what the revision moved, merged and added.

## Describe the sources and write the report

> **In plain words.** At the end, a helper notes where each source comes from, and another writes the answer to the study's questions, pointing at the evidence for every claim.

Two stages follow the tree. `describe` gives each source the variables the questions need: for recipes, one call reads each recipe's title, site and the style its search recorded, never its text, and gives it a region, a tradition and an approach. They become variables of the sources, so the viewer can filter by region. `write` then sees the questions, the tag tree with how many sources use each tag and from which regions, and a few excerpts per tag, and writes the report: sections that answer the questions, paragraphs of full sentences, and for every finding the tags and excerpts it rests on. Citations that point at nothing are dropped and counted.

```sh
.venv/bin/python pipeline/write_report.py classify chicken-biryani
.venv/bin/python pipeline/write_report.py write chicken-biryani
```

`code_advice.py run` carries out both when the study's method lists them, after the links. A report written again replaces the earlier one with new lines, and the old blocks are retired.

## Read the prompts

> **In plain words.** A prompt is the instruction sheet the model is given. What it says decides what the model looks for, so it is worth reading before you trust the answers.

The prompts are plain Markdown files in `pipeline/prompts/`, and each step's output must match a JSON schema in `pipeline/schemas/`. Read them before trusting the results, because the prompt decides what counts as advice and how strictly quotes must match. To ask a different question, copy a prompt, change it and its schema, and point the step at it. The new prompt gets a new fingerprint, so the Thematic file shows which judgements came from which version.

## What the checks do and do not show

A passing check means the quoted words are really there. It does not mean the model understood them. The quote check shows that a quoted phrase occurs in the transcript near the cited place. It does not show that the paraphrase is faithful or that the item is really advice. The fit labels are the model's own judgement. Read a sample of items against their sources, review the tree with a person, and treat counts as a description of this collection rather than evidence of what matters most.
