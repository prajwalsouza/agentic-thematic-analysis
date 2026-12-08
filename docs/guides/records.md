# Write a Thematic file

A Thematic file is like a stack of sticky notes in a row. Each note says one thing, carries a signature and a date, and can point to the notes it was based on. In this guide you write the notes yourself, one at a time.

Each step adds one kind of record and says what it is for. By the end you will have a file with a project, three agents, a source, an excerpt, a tag and an assignment, and you will change the tag the way every change in Thematic is made. You need a text editor and the reference reader, `thematic/thematic.py`, to check the result.

## One record per line

> **In plain words.** One line of the file is one sticky note. Every note is signed and dated, and it can say which other notes it was based on.

The real name for one of those notes is a *record*. A Thematic file is UTF-8 text with one JSON object on each line and the extension `.thematic.jsonl`. Every line has four fields that are never optional. The `type` says what kind of record it is, `id` names the record, `by` names the agent that wrote the line and `at` gives the time with its offset from UTC. Two optional fields carry the rest of the provenance. `inputs` lists the ids the line was derived from, and `why` explains in one sentence why the line exists.

The first line of every file is the project. It names the study, states its question and declares the Thematic version.

```json
{"type":"project","id":"project","thematic":"0.1","name":"Advice in cooking videos","question":"What advice do home-cooking creators give?","levels":["Theme","Tag"],"by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
```

The `levels` field names the depths of the tag tree, so readers can call the first level a theme and the second a tag.

## Say who writes lines

> **In plain words.** Every note needs a signature, and every signature must belong to someone the file has introduced. So before anyone writes a judgement, the file says who they are.

Every `by` must name an *agent*, and agents are records too. A person, a model and a script are each an agent. The lines below add the setup script, one person and one model. A model agent records the model, its settings, the tool that ran it and a fingerprint of the prompt it was given.

```json
{"type":"agent","id":"tool:setup","kind":"tool","name":"Setup script","by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
{"type":"agent","id":"human:ana","kind":"human","name":"Ana","by":"human:ana","at":"2026-11-21T09:00:00+02:00"}
{"type":"agent","id":"model:coder","kind":"model","name":"Advice extraction","model":"gpt-6-luna","effort":"medium","tool":"codex exec","prompt":{"path":"pipeline/prompts/extract-advice.md","sha256":"b5292b42f258c5599a4d5ba7e48babd03c9be0a6dffe1a8493583986f02c8717"},"by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
```

A model with a different prompt is a different agent. If you change the prompt halfway through a study, the lines written before and after the change name different agents, and anyone reading the file can see which judgements came from which prompt.

## Say how the study is worked

> **In plain words.** Before anyone starts reading, the notebook says how the reading will be done. For example, each source is read by someone who sees only that source, and the sorting into themes comes later.

The `project` line can carry a `method`, the written rule for how the study is worked. It lists the stages in order. Each stage says what it does, what one call works on (`unit`), what that call may see (`sees`), whether every call starts fresh (`context`) and how many calls may run at once (`parallel`). The line below declares blind coding, one source per call and three at a time, followed by a tree built from the excerpts alone.

```json
{"type":"project","id":"project","method":{"name":"Code each source blind, then build the tree","stages":[{"id":"code","does":"code","agent":"model:coder","unit":"source","sees":["source"],"context":"fresh","parallel":3},{"id":"tree","does":"structure","unit":"all","sees":["excerpt"],"after":"code"}]},"base":"987634595bdb","by":"human:ana","at":"2026-11-21T09:05:00+02:00"}
```

The line carries `base`, the revision of the project line it changes, because a person's edit always names what it edits. Whoever does the work, whether a script, a coding assistant or a person, follows the method. Each source gets a new call that sees nothing else, and the stage's rule is stated in the prompt. Changing the method later is a new `project` line, so the file records who changed the way of working and when. The specification's section *Method* lists every field and rule, and `thematic.py audit` checks the run logs against the method.

## Add a source and the evidence in it

> **In plain words.** Think of a source as a book on the table and an excerpt as a sentence you underlined in it. The underlined sentence is what you will later sort into themes.

A *source* is a case that was read, such as a video, an interview, a PDF or an image. An *excerpt* is one piece of evidence inside a source. The excerpt keeps the exact words in `quote`, says in `loc` where they are, and gives the observation in plain words in `say`.

```json
{"type":"source","id":"s:v1","kind":"video","title":"Weeknight pasta","url":"https://www.youtube.com/watch?v=EXAMPLE","date":"2026-05-02","by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
{"type":"excerpt","id":"x:v1#1","source":"s:v1","loc":{"start":74,"end":81},"quote":"salt the water like the sea","check":"ok","say":"Salt pasta water generously.","inputs":["s:v1"],"by":"model:coder","at":"2026-11-21T09:12:00+02:00"}
```

The `check` field records whether a tool found the quote in the source. Models paraphrase even when asked to quote, so a quote is only trusted once something has checked it. The [guide to locators](locators.md) covers `loc` for every kind of file.

## Build the tree and place the evidence on it

> **In plain words.** Tags work like labelled boxes, and boxes can sit inside bigger boxes. Placing evidence is putting an underlined sentence into one of the boxes.

Tags are `code` records. A tag with a `parent` sits inside that tag, and a tag without one is at the top of the tree. Each tag has a definition in `def`, which states the rule for what belongs there. Placing an excerpt on a tag is an `assign` record.

```json
{"type":"code","id":"c:basics","label":"Get the basics right","order":1,"def":"Advice about fundamentals that every dish depends on.","by":"model:coder","at":"2026-11-21T09:15:00+02:00"}
{"type":"code","id":"c:season","label":"Season early","parent":"c:basics","order":1,"def":"Add salt and seasoning at the start, not only at the end.","by":"model:coder","at":"2026-11-21T09:15:00+02:00"}
{"type":"assign","id":"a:x:v1#1","excerpt":"x:v1#1","code":"c:season","fit":"good","primary":true,"inputs":["x:v1#1","c:season"],"by":"model:coder","at":"2026-11-21T09:16:00+02:00"}
```

The assignment is a separate record from the tag. That separation means the tree can be reorganised without losing who placed which excerpt where, and two coders can place the same excerpt on different tags with their disagreement still visible.

## Change something

> **In plain words.** You never rub anything out in Thematic. To change your mind, you write a new note that says only what is different.

To change a record, you add a line with the same `id` and only the fields that change. Later lines win field by field, a field set to `null` is removed, and every earlier version stays in the file. Renaming the tag is therefore one line.

```json
{"type":"code","id":"c:season","label":"Season the water","base":"8b2f426500f0","why":"Every example is about pasta water","by":"human:ana","at":"2026-11-21T10:02:00+02:00"}
```

The `base` field holds the revision of the line the editor had seen when making the change. A *revision* is the first twelve hexadecimal characters of the SHA-256 hash of a line exactly as stored, so it identifies one version of one record in every copy of the file. Interactive editors must write `base`, because it is how two people's simultaneous edits are detected. The [guide to working together](collaboration.md) explains what happens then. Removing a tag is the same kind of line with `"status":"retired"`, and it stays in the history.

To find a real `base` for your own file, run the reader once and copy the revision it reports for the record's latest line, or let the viewer write the line for you.

## Check the file

> **In plain words.** The reference reader is a careful proofreader. It reads every line and points to anything that does not fit together.

Run the reference reader on your file from the repository folder.

```sh
python3 thematic/thematic.py check my-study.thematic.jsonl
```

The reader reports each problem with its line number. Typical problems are a `by` that names no agent, a reference to an id that does not exist, a tag that is its own ancestor and a `base` that matches no earlier line. A file with no problems prints `0 problems`.

## Other records

Four more types complete the format. A `link` relates two tags or two excerpts and drives the flowchart view. A `note` attaches a memo to any record. A `param` declares a variable, such as a video's length or an interviewee's role, and the [guide to variables](variables.md) covers it. A `view` saves a way of looking, such as a set of filters or a flowchart layout. The [specification](../../spec/thematic-0.1.md) defines all ten types.
