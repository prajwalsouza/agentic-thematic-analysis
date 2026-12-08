# Your first Thematic file

A Thematic file is a notebook where nobody ever rubs anything out. Each line is one small note, signed with a name and a time. When someone changes their mind, they write a new line underneath instead of erasing the old one, so the notebook shows both what everyone thinks now and how they got there.

Three people talked about how they learned to cook, and a model sorted what they said into themes. Open the result below, expand **Deliberate practice** and click **Write down what changed**. The tag opens as its own page, with the evidence behind it and who made each judgement, including the moment two people renamed it at once.

```demo tree
The invented home-cooks demo, opened in the Thematic viewer. Everything you see is computed from one file of JSON lines.
```

## What you are looking at

The real terms stay close to the notebook. Each line of the file is a *record*, a small piece of JSON that says what it is, who wrote it, when, and what it was derived from. The people, models and scripts that write records are called *agents*. A change, such as moving a tag or fixing a label, is a new record added at the end of the file. Reading the file in order gives the current analysis, and the file itself is its history.

## Run the demo on your own computer

Open `thematic/viewer.html` and choose **Open the demo**. The page carries its own copy of the invented cooking study, so the tag tree opens without a server or a model. To see the demo’s linked image and PDF, start a small web server from the repository folder.

```sh
python3 -m http.server 4290 --bind 127.0.0.1
```

Open `http://localhost:4290/thematic/viewer.html` and choose **Open the demo**. The viewer reads `thematic/examples/home-cooks.thematic.jsonl`, the same file shown above. The viewer is a single HTML page, so nothing is installed and the file never leaves your computer.

## Read one line

> **In plain words.** Every line answers the same few questions. What is this? Where is the evidence? Who wrote it, when, and from what?

Open `thematic/examples/home-cooks.thematic.jsonl` in a text editor. Near the middle you will find the excerpt that a model took from a note stuck on a fridge. An *excerpt* is one piece of evidence, the exact words someone wrote or said.

```json
{"type": "excerpt", "id": "x:fridge#1", "source": "s:fridge", "loc": {"box": [0.13, 0.3, 0.55, 0.27]}, "quote": "less salt in the water / garlic last, not first", "check": "ok", "say": "Writes down one change per attempt on the fridge.", "inputs": ["s:fridge"], "by": "model:small-coder", "at": "2026-11-21T10:20:00+02:00"}
```

The `type` and `id` say what the record is. The `source` and `loc` say where the evidence is, here a region of an image given as fractions of its width and height. The `quote` holds the exact words, and `check` records that a tool found them in the source. The `say` field is the observation in plain words.

The last three fields carry the provenance, the trail that shows where the line came from. `inputs` lists what the line was derived from, `by` names the agent that wrote it, and `at` gives the time.

The agent `model:small-coder` is itself a line earlier in the file. It records the model, its settings and a fingerprint of the prompt, so every judgement it made can be traced to exactly how it was made.

## Make a change and see it recorded

> **In plain words.** Changing your mind in Thematic means writing one more line. Try it now.

In the viewer, drag **Ask experts** onto **Deliberate practice**. The tag moves, the counts update, and the sidebar shows two unsaved lines. Open **History** to see them. The first line introduces you as an agent. The second line moves the tag, and it looks like this.

```json
{"type":"code","id":"c:ask","parent":"c:practice","order":5,"why":"Moved into Deliberate practice","base":"c1136e706cfb","by":"human:me","at":"2026-11-21T16:05:12+02:00"}
```

The line contains only the fields that changed. The `base` field holds the *revision* of the version you moved, a short fingerprint of that earlier line. It is how Thematic notices when two people change the same thing at once. Press **⌘Z** to take the move back, because nothing has been saved yet.

## Check a file

> **In plain words.** A checker reads the whole notebook and tells you if anything does not add up, such as a line signed by someone who was never introduced.

The repository includes such a checker, the reference reader. It checks references, the tag tree, variables, file fingerprints and concurrent edits.

```sh
python3 thematic/thematic.py check thematic/examples/home-cooks.thematic.jsonl
```

A valid file prints `0 problems; 0 quotes not verified; 0 open conflicts`. Any problem is reported with its line number.

## Where to go next

The [guide to records](guides/records.md) explains each kind of line and the one rule that combines them. If you have data to analyse, [code transcripts with a model](guides/models.md) shows the pipeline that turns videos or reels into a Thematic file. The [specification](../spec/thematic-0.1.md) is the complete reference.
