# Thematic 0.1: a small, LLM-native format for thematic analysis

Imagine a notebook where nobody ever rubs anything out. Each line is one small note, signed with a name and a time, and it can say which earlier notes it was based on. When someone changes their mind, they write a new line instead of erasing the old one. Thematic is that notebook for thematic analysis, and this document is its exact rulebook.

Status: draft standard, 21 November 2026. The key words MUST, SHOULD and MAY are used as in RFC 2119.

Thematic stores a thematic analysis as **one append-only file of JSON lines**. Every line is a small record that says what it is, who made it, when, and from what. Models, scripts and people all write the same kind of line. Nothing is ever overwritten, and a change is a new line. The current state is what you get by reading the file top to bottom. The history is the file itself.

Views such as a tag tree, an outliner report, a flowchart or a source list are not stored. They are transforms of that state, computed by any reader.

## Why another format

Existing tools save where an analysis ended up. Thematic is for analyses where models do part of the work, and where you need to see how every decision was made.

Qualitative tools (NVivo, ATLAS.ti, MAXQDA, and their exchange format REFI-QDA) are built for one analyst clicking through documents. LLM-assisted analysis needs four things they do not give.

1. **Provenance on every judgement.** Which model, at what setting, with which prompt, read what, and proposed this tag? Which person later moved it, and why?
2. **A format a model can write directly.** Short, flat, self-contained lines. No deep nesting, no cross-file references, no XML. A model can emit one record per line and a script can check each one.
3. **History in the file, and safe with version control.** Trees change many times: a model proposes, another revises, a person drags a branch. Every step must stay visible and reversible, several people must be able to edit at once, and the file must merge cleanly in Git.
4. **Deep provenance into the evidence.** A judgement must point to the exact place it came from, in any kind of file: a page and line of a PDF, a region of an image, a moment and region of a video, a cell of a spreadsheet, a passage of a web page. And the file pointed to must be the same file that was read.

Thematic keeps everything else as simple as possible: ten record types, one merge rule, and plain JSON.

## The file

> **In plain words.** A Thematic file is a plain text file with one note per line, and you only ever add notes at the end.

- UTF-8 text, one JSON object per line, extension `.thematic.jsonl`.
- The first line is a `project` record with `"thematic": "0.1"`.
- Lines are only ever appended. Tools never rewrite or delete earlier lines.
- Blank lines and lines starting with `//` are ignored, so a file can carry short comments.

### Every line has

Every note, whatever it is about, carries the same few labels that say what it is and who wrote it.

| Field | Required | Meaning |
| --- | --- | --- |
| `type` | yes | One of `project`, `agent`, `source`, `excerpt`, `code`, `assign`, `link`, `note`, `param`, `view`. |
| `id` | yes | Stable identifier, unique within the file. Short and readable is best (`c:a1.t2.g3`, `x:DaM9#2`). |
| `by` | yes | The `id` of the `agent` that wrote this line. Who made it is never optional. |
| `at` | yes | ISO 8601 time with offset, when the line was written. |
| `inputs` | no | Ids this line was derived from. An excerpt's inputs are its source; a code's inputs are the excerpts that suggested it; an assignment's inputs are the excerpt and code. |
| `why` | no | One sentence on why this line exists or why this change was made. |
| `base` | no | For a line that changes an existing record: the `rev` of the latest line for that record its writer had seen. Writers that edit interactively MUST set it; it is how concurrent edits are detected (see *Several writers*). |
| `status` | no | Absent means in use. `proposed` (a suggestion awaiting review), `accepted`, `rejected`, or `retired` (removed from views but kept in history). |

### The one rule: later lines merge into earlier ones

When a new note is about something that already exists, it only changes what it mentions and leaves the rest alone.

When a line has an `id` that appeared before, its fields **overwrite** those fields of the earlier record. Fields it leaves out stay as they were. A field set to `null` is removed. The `type` must match. `by`, `at`, `inputs` and `why` describe that change, and the reader keeps every version.

So moving a tag under another theme is one line:

```json
{"type":"code","id":"c:a1.t4.g2","parent":"c:a1.t2","by":"human:reviewer","at":"2026-11-21T16:02:11+02:00","why":"The napkin test is about finding the point, not only detail"}
```

Retiring a tag is one line with `"status":"retired"`. Undo is one more line restoring the old values.

### Line revisions

Each line gets a short fingerprint, so anyone can point to one exact version of one note.

Every line has a **revision**, `rev`: the first 12 hexadecimal characters of the SHA-256 of the line exactly as stored (UTF-8, without the newline). It is computed, never written. It identifies a line across copies of the file, so a later line can say which version it edited (`base`), a merge can drop duplicate lines, and anyone can cite one exact change.

## Record types

> **In plain words.** There are ten kinds of note. Some say what the study is and who is working on it, some hold the evidence, and some sort the evidence into tags.

### `project`: what the study is

The first note names the study and the question it asks.

```json
{"type":"project","id":"project","thematic":"0.1","name":"Advice from @example-comedy-workshop","question":"What advice does this creator give, and how is it organised?","by":"tool:thematic","at":"2026-11-21T15:00:00+02:00"}
```

Optional: `about` (a paragraph), `counting` (`"primary"` or `"all"`, see Counts), `levels` (names for tree depths, e.g. `["Area","Theme","Tag"]`), `questions`, `terms`, `origin` and `method`.

**Questions.** `question` is the study's question in one line. `questions` lists everything the study asks, when there is more than one thing: each item is a string, or an object with `text` and its own `questions` for the sub-questions under it. Either may be left out, since many studies begin without questions. Viewers show the questions at the top of the tag tree, under a branch called Questions, so a reader sees what the study asks before what it found. They are not codes: nothing is placed on them.

```json
{"type":"project","id":"project","questions":["Is there one standard way to make it?",{"text":"Where do recipes differ?","questions":["In the rice","In the chicken"]}],"by":"human:reviewer","at":"…"}
```

**Terms.** A study has its own words for what it reads and what it finds: videos and pieces of advice, interviews and quotes, reports and passages. `terms` names them so readers can use the study's words instead of the format's:

```json
{"type":"project","id":"project","thematic":"0.1","name":"Teaching with humour","terms":{"source":["interview","interviews"],"excerpt":["quote","quotes"],"code":["theme","themes"]},"by":"human:reviewer","at":"…"}
```

Each of `source`, `excerpt` and `code` is a word, or a pair of singular and plural forms. Each is optional; a reader uses "source", "excerpt" and "code" (or "tag") for any it lacks. A reader may guess terms when there are none, for example "video" when every source's `kind` is a video or reel, but a declaration wins over a guess. `levels` still names the depths of the tree; `terms.code` is the general word.

**Origin.** `origin` says where the material came from, as provenance only: `from` (a package, folder, URL or list of links), and optionally `sha256` of that package and `collector` (the tool that gathered it). Nothing in a file depends on it.

**Method.** `method` says how the study is worked: which stages run, in what order, what each call is allowed to see and how many calls run at once. It is declared before the work starts, and the tools that do the work follow it. The section [Method](#method-how-the-study-is-worked) below defines it.

### `agent`: who or what wrote lines

Every signature must belong to someone the file has introduced, whether a person, a model or a script.

Every `by` points to one. A model agent is one model, at one setting, with one prompt. A different prompt makes a different agent, so a change of prompt shows in the provenance.

```json
{"type":"agent","id":"model:luna-extract","kind":"model","name":"Advice extraction","model":"gpt-6-luna","effort":"medium","tool":"codex exec 0.170.0","prompt":{"path":"prompts/extract-advice.md","sha256":"9f2c…"},"by":"tool:thematic","at":"…"}
{"type":"agent","id":"human:reviewer","kind":"human","name":"Example reviewer","by":"human:reviewer","at":"…"}
```

`kind` is `human`, `model` or `tool`. Optional: `params` (any other settings), `about`.

### `source`: a case that was read

A source is the thing that was read or watched, such as an interview or a video.

A source can be a video, reel, interview, PDF, image, web page or spreadsheet. Thematic does not embed full source text by default, because transcripts are often third-party content. `text` may point to a local file instead.

**File provenance.** A locator is only meaningful for the exact file it was made on. A source that is a file SHOULD carry a `file` fingerprint; one that is a web page SHOULD carry `url` and `retrieved`:

```json
{"type":"source","id":"s:report","kind":"pdf","title":"Workshop report","file":{"path":"sources/report.pdf","sha256":"3f9a…","bytes":482113,"mime":"application/pdf","pages":12},"by":"tool:import","at":"…"}
{"type":"source","id":"s:photo","kind":"image","file":{"path":"sources/whiteboard.jpg","sha256":"b71c…","mime":"image/jpeg","width":4032,"height":3024},"by":"tool:import","at":"…"}
```

`file` holds `path` (relative to the Thematic file) or `url`, `sha256`, `bytes`, `mime`, and what locators need: `pages` for a PDF, `width`/`height` in pixels for an image or video, `duration` in seconds for media. If a tool finds the file's hash no longer matches, every locator into it is **stale** and is reported, never silently trusted. A new version of a file is a new source (or a `file` update line, which marks earlier excerpts stale until re-checked).

```json
{"type":"source","id":"s:example-reel-01","kind":"reel","title":"How to make a reset feel natural (invented)","url":"https://example.invalid/reel/example-reel-01/","date":"2026-06-30","text":{"path":"data/transcripts/example-comedy-workshop/example-reel-01.json"},"attrs":{"seconds":90,"likes":120,"creator":"example-comedy-workshop"},"by":"tool:transcribe","at":"…"}
```

**Progress.** Whether a source has been worked on is read from its own record, so any reader can show what is done and what is still to come without knowing the pipeline that made the file:

| Stage | A source is at this stage when |
| --- | --- |
| found | it has a line (a listed link with no text yet is still a source) |
| text ready | it has `text`, or its `file` is itself text |
| read | it has `"read": true` |
| placed | its excerpts have been placed on codes |

`read` is set by a later line from whoever read the source, so its `by` and `at` say who read it and when: `{"type":"source","id":"s:p01","read":true,"by":"model:luna-extract","at":"…"}`. A source that has been read and has no excerpts was read and gave nothing, which is different from a source nobody has read. Readers do not guess why a source gave nothing; a `note` can say.

`attrs` holds the values of **parametric tags**: numbers, dates and categories that views can filter by (duration, likes, channel, participant role). A `param` record says what each one is (see below).

### `excerpt`: a piece of evidence

An excerpt is one piece of evidence inside a source, like a sentence underlined in a book.

The unit that gets coded: a span of a source with the exact words and what it says.

```json
{"type":"excerpt","id":"x:example-reel-01#2","source":"s:example-reel-01","loc":{"start":31.4,"end":38.0,"seg":[7,8]},"quote":"take a breath and reset","check":"ok","say":"Pause briefly and restart instead of hurrying.","attrs":{"kind":"do","why":"Pausing helps the speaker settle."},"inputs":["s:example-reel-01"],"by":"model:luna-extract","at":"…"}
```

- `quote`: exact words from the source. `check` records whether a tool found them there: `ok`, `mismatch` or `unchecked`. Models paraphrase; the check is what makes a quote trustworthy.
- `loc`: where it is in the source; see *Locators* below.
- `say`: the observation or paraphrase in plain words (here, the advice as an instruction).
- `attrs`: anything else the study records per excerpt.

### Locators and deep links

A locator is a small address that says exactly where in a source the evidence is.

A locator (`loc`) points to the exact place in a source. It is a small object whose fields depend on the kind of file. Several fields MAY be combined (a page *and* a region; a time *and* a region of the frame). Coordinates for regions are **fractions of the page, image or frame** (0 to 1, from the top left), so they survive resizing and resolution changes; pixel or point values MAY be given as well.

| Source | Fields | Example | Deep link a reader builds |
| --- | --- | --- | --- |
| Plain text, transcript | `line`, `lines` [a, b], `chars` [a, b], `seg` [a, b] | `{"lines":[41,44]}` | `file.txt#line=41,44` (RFC 5147) |
| PDF | `page`, `line` (line on that page), `lines`, `chars`, `box` [x, y, w, h] | `{"page":7,"line":12,"box":[0.12,0.40,0.70,0.06]}` | `file.pdf#page=7` (PDF open parameters), with the box drawn by the reader |
| Image | `box` [x, y, w, h], or `poly` [[x, y], …] | `{"box":[0.31,0.22,0.18,0.25]}` | `file.jpg#xywh=percent:31,22,18,25` (Media Fragments) |
| Audio | `start`, `end` (seconds) | `{"start":95.2,"end":101}` | `file.mp3#t=95.2,101` (Media Fragments) |
| Video | `start`, `end`, optional `box` within the frame | `{"start":12,"end":15,"box":[0.5,0.1,0.4,0.4]}` | `file.mp4#t=12,15`; YouTube `?t=12` |
| Web page | `quote`, with `before` / `after` to disambiguate, or `selector` (CSS) | `{"quote":"take a breath and reset"}` | `url#:~:text=take%20a%20breath%20and%20reset` (text fragments) |
| Spreadsheet | `sheet`, `cells` | `{"sheet":"Round 2","cells":"B4:D9"}` | `file.xlsx#Round 2!B4:D9`, opened by the reader |
| Code or structured text | `path`, `line`, `lines` | `{"path":"src/app.js","lines":[10,24]}` | `src/app.js#L10-L24` |
| A metadata field | `field` | `{"field":"caption"}` | the source's URL, with the field named |

Rules:

- The **quote** stays the anchor of last resort: `excerpt.quote` is the exact words, and `check` records whether a tool found them at the locator. Positions can drift; quotes can be searched for again.
- A reader that cannot follow a locator still shows it in words ("page 7, line 12").
- Where the source allows, readers SHOULD show the evidence itself: the cropped image region, the PDF page with its box, the video at its time.
- `excerpt.loc` MAY hold several places as a list when one piece of evidence spans them (for example a slide and the moment it is shown).

### `code`: a node of the tag tree

Codes are the tags, and they nest inside each other like boxes inside boxes.

```json
{"type":"code","id":"c:a5.t4.g5","label":"Pause and reset","def":"After an awkward moment, pause briefly before restarting.","parent":"c:a5.t4","order":5,"inputs":["x:example-reel-01#2","x:example-reel-02#4"],"by":"model:luna-tree","at":"…"}
```

- `parent` is another code's id, or `null` for a top-level code. The tree is the codes linked by `parent`, sorted by `order` then `label`.
- `def` is the rule for what belongs here. A grouping code may have a `def` and no direct assignments.
- Optional: `kind` (free text such as `area`, `theme`, `tag`, `theme-statement`), `color`, `aliases`, `attrs`.

A **theme** in the analytic sense (a claim about a pattern of meaning) is a code with `kind: "theme"` whose `def` states the claim, linked to its supporting codes with `link` records.

### `assign`: an excerpt placed on a code

An assignment puts one piece of evidence into one tag. It is kept separate from the tree, so the tree can change without losing who coded what.

```json
{"type":"assign","id":"a:example-reel-01#2","excerpt":"x:example-reel-01#2","code":"c:a5.t4.g5","fit":"good","primary":true,"inputs":["x:example-reel-01#2","c:a5.t4.g5"],"by":"model:luna-assign","at":"…"}
```

- `fit`: `good`, `loose`, or omitted. `primary`: `true` for the main placement, `false` for a secondary one.
- Optional: `note`, `confidence` (0–1, a model's own estimate, not calibrated).
- Two coders on the same excerpt are two `assign` lines with different ids and agents; disagreement stays visible.

### `link`: a relation between two things

A link draws an arrow from one thing to another and says what the arrow means. It connects two codes (for flowcharts and theme maps) or two excerpts (a question and its later answer).

```json
{"type":"link","id":"l:1","from":"c:a1.t1","to":"c:a1.t2","rel":"leads to","why":"She teaches noticing first, then finding what you think about it.","inputs":["x:DZGB6PLNeZU#1"],"by":"model:luna-links","at":"…"}
```

`rel` is free text, written to read from `from` to `to` ("leads to", "answers", "contrasts with", "supports"). Optional: `weight`.

### `note`: a memo on anything

A note is a memo that a person or tool pins to any record.

```json
{"type":"note","id":"n:1","on":"c:a3.t3","text":"Character advice overlaps heavily with voice; revisit after the second creator.","by":"human:reviewer","at":"…"}
```

### `report`: the written answer

> **In plain words.** The tag tree is the box of sorted notes. The report is the essay written from them: it answers the study's questions in sentences, and every sentence points back to the boxes and the exact words it rests on.

A report is a tree of blocks, like an outline. A `section` has a heading, a `paragraph` holds sentences, and a `sentence` makes one claim and says what it rests on. Each block is one record with a `parent` and an `order`, the same way codes form the tag tree, so a report is revised one line at a time and keeps its history like everything else.

```json
{"type":"report","id":"r:1","kind":"section","parent":null,"order":1,"text":"The core every biryani shares","answers":[2],"by":"model:luna-write","at":"…"}
{"type":"report","id":"r:1.1","kind":"paragraph","parent":"r:1","order":1,"by":"model:luna-write","at":"…"}
{"type":"report","id":"r:1.1.1","kind":"sentence","parent":"r:1.1","order":1,"text":"Nearly every recipe marinates the chicken in yogurt and spices before it meets the rice.","cites":["c:n12","x:hungrylankan-sri-lankan-chicken-biryani#4","x:vaya-dindigul-chicken-biriyani-recipe#2"],"by":"model:luna-write","at":"…"}
```

- `kind`: `section`, `paragraph` or `sentence`. A section's `level` (1, 2, 3…) is its depth unless given.
- `text`: a section's heading or a sentence's words. A paragraph has none of its own; its sentences are its text.
- `cites`: what a sentence rests on, as ids of codes (the tags whose evidence it summarises) and of excerpts (the exact words it quotes or paraphrases). A reader opens a sentence to see each cited tag, each cited excerpt with its quote and source, and the passage around the quote.
- `answers`: on a section, the numbers of the project's `questions` it answers (1 for the first), so a reader can go from a question to its answer.
- Optional: `role` on a sentence, one of `finding` (what the evidence shows), `interpretation` (what the writer makes of it) or `caution` (a limit of the evidence), and `why`.

A sentence with no `cites` is the writer's own framing, and viewers show it as such. A cited excerpt or code that does not exist is a problem that `thematic.py check` reports. The report is a reading of the coded study, not a new judgement about the sources: it is written from the tree and its excerpts, and every claim stays one step from the exact words.

### `param`: a parametric tag (a variable)

Some things about a case are facts you can count or measure, such as a video's length, rather than judgements.

Codes are judgements; parametric tags are **variables**: measurements, counts, dates and fixed categories attached to sources or excerpts. A `param` declares one variable precisely enough that any reader knows which values are valid, which summaries are meaningful, and how to show it. The values stay on the records, in `attrs` (or a field such as `date` or `loc.start`).

```json
{"type":"param","id":"p:likes","of":"source","key":"attrs.likes","label":"Likes","kind":"count","unit":"likes","scale":"log","about":"Platform count on 21 Nov 2026","by":"tool:thematic","at":"…"}
{"type":"param","id":"p:agree","of":"source","key":"attrs.q3","label":"Humour helps at work","kind":"ordinal","levels":[{"value":1,"label":"Strongly disagree"},{"value":2,"label":"Disagree"},{"value":3,"label":"Neutral"},{"value":4,"label":"Agree"},{"value":5,"label":"Strongly agree"}],"missing":[-99],"by":"tool:thematic","at":"…"}
{"type":"param","id":"p:kind","of":"excerpt","key":"attrs.kind","label":"Advice type","kind":"nominal","levels":["do","dont","principle","exercise"],"by":"tool:thematic","at":"…"}
```

#### Kinds

The kind says what sort of value it is, so readers know which maths makes sense.

Each `kind` fixes the level of measurement (Stevens: nominal, ordinal, interval, ratio), whether values are discrete or continuous, what a valid value is, which summaries are meaningful, and how readers filter it.

| `kind` | Level | Values | Example | Meaningful summaries | Filter control |
| --- | --- | --- | --- | --- | --- |
| `binary` | nominal, 2 values | `true`/`false`, or one of exactly two `levels` | has a call to action | count, proportion | two chips |
| `nominal` | nominal | one value, from `levels` if given | platform, participant role | counts, mode | chips |
| `multi` | nominal, multiple response | a list of values | topics mentioned | counts per value (they can sum past 100%) | chips, match any |
| `ordinal` | ordinal | one of `levels`, in order | Likert item, education level | counts, median, percentiles | slider over the levels with a bar per level |
| `rank` | ordinal | an integer position, 1 = first | position in a playlist | median, percentiles | slider over positions |
| `count` | ratio, discrete | an integer ≥ 0 | likes, words, number of jokes | median, mean, percentiles | slider over a histogram |
| `ratio` | ratio, continuous | a number ≥ 0 with a true zero | words per minute | median, mean, geometric mean | slider over a histogram |
| `interval` | interval | a number; zero is arbitrary, differences matter | temperature, a score centred on zero | mean, standard deviation | slider over a histogram |
| `proportion` | ratio, bounded | a number from 0 to 1 (or 0 to 100 with `"unit":"%"`) | share of runtime spent on examples | mean, median | slider from 0 to 100% |
| `duration` | ratio | seconds as a number, or ISO 8601 (`PT1M30S`) | video length, time into a video | median, mean | slider shown as h:mm:ss |
| `date` | interval | ISO date `YYYY-MM-DD` | upload date | range, median | slider over a timeline |
| `datetime` | interval | ISO date and time with offset | when a comment was posted | range, median | slider over a timeline |
| `text` | none | free text | a participant's own label | none; searchable only | search |

`number`, `category` and `boolean` are accepted as older names for `ratio`, `nominal` and `binary`.

#### Fields

These fields describe one variable in full.

| Field | Meaning |
| --- | --- |
| `of` | `source` or `excerpt`: which records carry the value. An excerpt filter on a source variable uses its source's value. |
| `key` | Where the value is: a dotted path such as `attrs.likes`, `date` or `loc.start`. |
| `label` | The name a reader sees, in the study's own terms (for example *YouTuber*, *Participant role*, *Video length*). |
| `kind` | One of the kinds above. |
| `levels` | For `binary`, `nominal`, `multi` and `ordinal`: the allowed values, in display order. Each is a value or `{"value":…,"label":…}`. For `ordinal`, the order *is* the scale. Required for `ordinal`. |
| `unit` | What one unit is (`seconds`, `likes`, `words`, `%`). |
| `scale` | `linear` (default) or `log`, for skewed counts such as views or likes. Sliders and histograms follow it. |
| `precision` | Decimal places to show. |
| `min`, `max` | Fixed bounds; otherwise readers use the observed range. A value outside fixed bounds is invalid. |
| `bins` | Histogram bin count, or explicit bin edges as a list. |
| `missing` | Values that mean "missing" (survey codes such as `-99` or `"N/A"`). They are treated exactly like an absent value. |
| `group` | Where the variable sits among the others in a reader's tree, as a path such as `"Platform/Engagement"`. Readers put variables under their own branch of the tag tree, first by `of`, then by `group`. Grouping is for reading only and never changes values. |
| `about` | How the value was obtained ("the platform's own count on 21 Nov 2026", "end of the last caption, not the true duration"). Provenance for a measurement, beside the line's `by`. |

#### Rules

These rules keep summaries and filters honest.

- **Missing is not zero.** An absent value, `null`, or a declared `missing` code is *missing*. Readers show how many are missing and let a person include or exclude them; a range filter never silently drops or keeps them.
- **Estimated values say so.** Put `"<key>_estimated": true` beside the value in the same `attrs` (for example `"seconds": 94, "seconds_estimated": true`), or describe it in `about`.
- **Summaries follow the level.** Readers do not average nominal or ordinal values, and report medians rather than means by default for skewed counts.
- **Buckets are queries.** A histogram bin or slider range is a view over the recorded values, never a replacement for them.
- **Inference is allowed, declaration wins.** Without `param` records, a reader may infer variables from the data: booleans as `binary`, non-negative integers as `count`, other numbers as `ratio` or `interval`, ISO dates as `date` or `datetime`, lists as `multi`, and text with few distinct values that repeat as `nominal` (a column whose every value is different, such as links or titles, stays text). Inference cannot know order or units, so `ordinal`, `rank`, `proportion` and `duration` need a declaration.

Filters apply to every view at once: the tree's counts, the outline, the flowchart, sources and the details panel all show only what passes. Each histogram shows the whole distribution faintly and, strongly, the records that pass the *other* active filters, with the level-appropriate summary of what passes (for example "median 1,240 likes").

### `view`: a saved way of looking

A view remembers how someone liked to look at the data, such as a filter or a flowchart layout.

```json
{"type":"view","id":"v:flow-themes","kind":"flow","title":"How the advice fits together","depth":2,"filter":{"attrs.kind":["do","dont"]},"layout":{"c:a1.t1":[40,80]},"by":"human:reviewer","at":"…"}
```

`kind` is one of the views below. `root` limits a view to one branch; `depth` limits tree depth; `filter` keeps records by parameter: keys are `param` ids (or dotted paths), values are a list of allowed values, `{"min":…,"max":…}` for numbers and dates, and optionally `"missing": true` to keep records without a value; `layout` stores positions a person arranged.

## Packages: a folder or zip of material

> **In plain words.** To start a study, put the files in one folder (or zip it), optionally with a table that describes each one. A tool turns the folder into a Thematic file.

A package is a folder, or a zip of one, laid out like this:

| Path | What it holds |
| --- | --- |
| `sources/` | The cases themselves, one file each, of any type: audio, video, PDF, Word, text, images. |
| `text/` | Optional. Text ready to read, matched to a source by file name (`text/p01.json` belongs to `sources/p01.mp3`): a transcript with timed segments, or plain text. |
| `sources.csv` | Optional. One row per source, with a `file` column naming the file in `sources/`. `title` and `date` fill those fields; every other column becomes a value in the source's `attrs`. |
| `study.thematic.jsonl` | Optional. If present, importing adds new sources to it instead of starting a new file. |

Importing writes a `project` line with `origin` naming the package, one `source` line per file with its `kind` (from the file type), `file` fingerprint and `text` when there is any, and one `param` line per column of `sources.csv` with its kind guessed by the inference rules above. It also writes the guessed `terms`. The tool shows its guesses before writing, because guesses become declarations once they are in the file. A source id is `s:` followed by the file name without its extension, so importing the same package twice adds nothing.

A collector that gathers sources itself, such as a list of links, makes the same lines: a link with no text yet is a source with a `url` and no `text`.

## Reading a file

> **In plain words.** To read a file, start at the top and let each later note update the earlier ones.

1. Read lines in order. Skip blanks and `//` lines. Skip a line whose `rev` has already been read (a duplicate from a merge).
2. For each record, if its `id` is new, store it. Otherwise merge it into the stored record (later fields win, `null` removes) and append it to that id's history.
3. Drop records whose `status` is `retired` or `rejected` from views (keep them in history).

That is the whole reader; conflict detection (below) is an extra check, not a different result. A reference implementation is `thematic.py` (Python) and the viewer (`viewer.html`, JavaScript).

## Views

> **In plain words.** The same notes can be shown as a tree, a report, a flowchart, a list of sources or a timeline. None of these pictures is stored, because any reader can draw them from the notes.

Views are transforms of the current state. A reader can offer any of them; none is stored except as an optional `view` record.

| View | What it shows | Built from |
| --- | --- | --- |
| **Tree** | Codes as a collapsible tag tree with counts. Drag a node to move it; edits append lines. | `code.parent`, `assign` |
| **Outline** | A report: every code with its definition, then its excerpts with quotes and links to the source. Printable. | codes, assigns, excerpts, sources |
| **Flow** | A flowchart of codes at one depth (for example themes), with `link` records as arrows. If there are no links, edges show how often two codes appear in the same source. | `link`, or co-occurrence |
| **Sources** | Each source with its excerpts and their codes, in order. | sources, excerpts, assigns |
| **Filters** | Not a view but a layer over all of them: one control per `param`, a range slider over a histogram for numbers and dates, chips for categories. | `param`, `attrs` |
| **History** | Every line, newest first, filterable by agent and by conflicts, so any judgement can be traced to who made it and from what. | the raw lines |

Selecting anything in any view shows its **provenance**: the agent (with model, setting and prompt), the time, the `why`, the `inputs` (each clickable, back to the source), and every earlier version of the record.

### Counts

A tag's count says how many pieces of evidence sit in it and in the tags below it.

A code's count is the number of distinct excerpts assigned to it **or to any code below it**, using primary assignments only when `project.counting` is `"primary"` (the default) and all when it is `"all"`. A second number gives the distinct sources. With filters active, counts cover only the excerpts that pass. Counts describe coverage in this corpus; they are not evidence of importance or effect.

## Checks

> **In plain words.** A checker reads every line and reports anything that does not fit together.

A file is valid when:

- the first line is a `project` with `thematic`;
- every line has `type`, `id`, `by` and `at`, and every `by` names an agent;
- an id never changes type;
- every reference (`source`, `excerpt`, `code`, `parent`, `from`, `to`, `on`, `inputs`) names a record in the file;
- the tree has no cycles;
- every `base` and `resolves` names the `rev` of an earlier line for the same record;
- where a source's file can be found, its `sha256` matches (otherwise its locators are reported stale);
- open conflicts are reported (a warning, not an error);
- every excerpt has a `quote` or a `say`;
- every `param` has `of`, `key` and a known `kind`; `ordinal` has `levels`; and every present, non-missing value is valid for its kind (counts are whole numbers ≥ 0, ratios ≥ 0, proportions within 0–1 or 0–100 %, dates parse, ordinal and nominal values are among `levels` when given, values sit within `min`/`max`).

`thematic.py check FILE` reports each problem with its line number. It also reports quotes whose `check` is not `ok`. `thematic.py audit FILE [--runs DIR]` checks a declared `method`, and with run logs whether the work followed it (see [Method](#method-how-the-study-is-worked)).

## Method: how the study is worked

> **In plain words.** Imagine a class reading a pile of letters. Each child gets one letter, in a room alone, and writes down what it says. Nobody sees anyone else's notes, so nobody copies. Only when the notes are in does the class sort them into piles. The method is the written rule for how the class works, pinned to the notebook before anyone starts.

A thematic analysis is only as fair as the way it was read. If whoever reads the tenth source has already read the first nine, or has already seen the tags, then what they notice is shaped by what came before. Thematic makes the way of working part of the file. The `method` on the `project` line lists the **stages** of the work in order. A stage is one kind of job, such as coding the sources or building the tree. Each stage says what one **call** works on, where a call is one model request or one person's sitting, what that call is allowed to **see**, whether every call starts with a fresh memory, and how many calls may run at once.

The default way of working is blind coding. Each source is read by its own fresh call that sees that one source and nothing else: no other source, no earlier notes, no tree. The tree is built afterwards from everyone's notes. Coding first and structuring second keeps the first reading of each source independent of all the others.

```json
{"type":"project","id":"project","thematic":"0.1","name":"Teaching with humour","method":{"name":"Code each source blind, then build the tree","stages":[{"id":"code","does":"code","agent":"model:luna-extract","unit":"source","sees":["source"],"parallel":3},{"id":"tree","does":"structure","agent":"model:luna-tree","unit":"all","sees":["excerpt"],"after":"code","early":5},{"id":"place","does":"place","agent":"model:luna-assign","unit":"batch","batch":60,"sees":["code","excerpt"],"with":"code","parallel":2},{"id":"revise","does":"revise","agent":"model:luna-revise","unit":"all","sees":["code","excerpt","assign"],"after":"place","replace":true}]},"by":"human:reviewer","at":"…"}
```

The line is long because a Thematic line is one JSON object on one line. This method codes three sources at a time, each in a call of its own. Once five sources are coded, a first tree is built from their excerpts, and from then on each newly coded source's excerpts are placed on the tree as soon as they arrive. When all sources are placed, the tree is revised from what fit loosely or nowhere, and everything is placed again on the revised tree.

### Stages

Each stage has an `id` and says what it does. The other fields say what a call gets, how many calls run together and when the stage starts.

| Field | Meaning |
| --- | --- |
| `id` | The stage's name, unique within the method. Run logs name it in every event. |
| `does` | The job: `search` (find and gather the sources themselves, when they are not given; see [Search](#search-when-the-sources-are-not-given)), `code` (find excerpts in a source and say what each one is), `structure` (build the tree of codes), `place` (assign excerpts to codes), `revise` (change the tree from the evidence), `link` (relate codes to each other), `describe` (give the sources the variables the questions need, such as a recipe's region), `write` (write the report that answers the questions, see [`report`](#report-the-written-answer)) or `review` (a person's pass). Another word is allowed and is shown as written. |
| `agent` | The agent whose lines this stage writes. Optional when the stage is done by people. |
| `unit` | What one call works on. `query` means one call that looks for candidates, `candidate` means one call for each candidate found, `source` means one call for each source, `batch` means one call for each `batch` excerpts, and `all` means one call over everything the stage sees. |
| `batch` | With `unit: "batch"`, how many excerpts go in one call. |
| `brief`, `want` | For a `search` stage, what to look for and how many sources to aim for. |
| `sees` | The kinds of record a call is given, chosen from `project`, `source`, `excerpt`, `code`, `assign`, `link` and `note`. With `unit: "source"`, `source` means that one source's own text and nothing else. A call is given nothing that is not listed. |
| `context` | `fresh` (the default) means every call starts a new conversation with no memory of any other call. `shared` means the calls of the stage continue one conversation, and the stage is then not blind. |
| `parallel` | The most calls that may run at the same time. The default is 1. |
| `after` | The id of a stage, or a list of ids, that must finish before this stage starts. The default is the stage listed before it. The first stage has none. |
| `with` | The id of a stage whose output this stage takes as it arrives. A `place` stage `with` the `code` stage places each source's excerpts as soon as that source is coded, as long as a tree exists. |
| `early` | With `after`, a number of sources. The stage starts once that many sources are done in the stage it waits for, instead of waiting for all of them, and works from what exists at that moment. What comes later reaches the study through the stages after it, such as a `revise` stage. |
| `replace` | `true` when this stage's result replaces earlier placements, so every excerpt is placed again on the new tree. |

A stage is **blind** to a kind of record when that kind is missing from its `sees`. A `code` stage with `unit: "source"`, `sees: ["source"]` and `context: "fresh"` is blind coding: no call knows any other source, any excerpt from one or any code.

### Search: when the sources are not given

> **In plain words.** Sometimes nobody hands you the letters. Then the first job is to go and find them: look around, make a list of where good ones might be, and fetch each one, copying it down exactly as it was written.

When a study starts from a question rather than from material, a `search` stage comes first. It finds sources and gathers each one into a package (see [Packages](#packages-a-folder-or-zip-of-material)), so the stages after it work exactly as they would on material someone provided. A study that starts from a package has no `search` stage.

Search happens in two layers, and later versions may add more, such as following references or searching a library:

1. **Find.** One call with `unit: "query"` reads the study's question and its `brief`, searches, and returns **candidates**: a link, the site, a title and why it fits. It sees `project` and the search tool's results, nothing else.
2. **Gather.** One fresh call for each candidate, with `unit: "candidate"`, fetches that one page and copies out what the study needs, word for word as the page has it. It says so when the page does not hold what was asked for, and the candidate is then dropped. It never sees another candidate.

The stage's `brief` says what to look for and how wide to cast the net, and `want` says how many sources to aim for. Each gathered source keeps its `url`, the site, the time it was fetched and what the gathering call reported about it, in `sources.csv`. The gathered text is other people's words, so the package lives where the study's private material lives (see [Privacy](#privacy)).

```json
{"id":"search","does":"search","agent":"model:haiku-search","unit":"candidate","sees":["project"],"brief":"Chicken biryani recipes from as many regions, cultures and kinds of website as possible","want":16,"parallel":3}
```

The run log records the find call and each gather call as tasks of the `search` stage, with the link each call was given.

### Rules for whoever does the work

Every tool, script or agent that carries out a method MUST follow these rules. This includes a coding assistant such as Codex or Claude working through a study on someone's behalf, and a person who hands units to helpers.

1. **One fresh call per unit.** With `context: "fresh"`, each unit is a new call: a new process, a new subagent or a new conversation, started with nothing but the stage's prompt and the unit's inputs. An assistant that orchestrates the work starts a separate subagent or process for each unit and does not code units in its own conversation, because its conversation remembers every unit before.
2. **Only what the stage sees.** A call is given the records its stage `sees` and nothing more. It runs where it cannot reach other files, such as an empty, read-only folder with no tools that read the study's data. With `unit: "source"`, it is given exactly one source.
3. **Say the rule in the call.** The prompt of each call states the stage's rule in plain words before the material, so the model knows the conditions it works under. For blind coding the statement is close to this: *You are reading one source of several. You see only this source. Other sources are read separately by readers who cannot see your notes, and the codes are sorted into themes later, from everyone's notes. Write down what this source says; do not guess what other sources say.*
4. **No more than `parallel` at once.** The method's `parallel` is the limit. A tool may run fewer calls at once but never more. The choice is made when the method is written, before the work starts.
5. **In order.** A stage starts only when the stages named in its `after` have finished, or, with `early`, once the stated number of sources is done there. A stage with `with` starts when its first input arrives, and a `place` stage also waits for a tree.
6. **Out loud, as it happens.** Every call's answer is recorded in the run log when the call returns, not at the end of the stage, so a reader can watch the work as it happens (see [Run logs](#run-logs)). A tool SHOULD also append the resulting lines to the Thematic file as each unit finishes.
7. **Signed by stage.** Lines written by a stage are signed by its `agent`. The run log names the stage in every event and gives the method's fingerprint, the SHA-256 of the method written as JSON with sorted keys and no spaces, so each judgement can be traced to the rule it was made under.

A method that is changed during a study is changed like anything else, by a later `project` line with the new `method`. That line's `by` and `at` record who changed the way of working and when, and the old method stays in the file's history.

### Checking the method was followed

A declared method is a claim. The run logs are the evidence. `thematic.py audit FILE` checks the method itself: stage ids are unique, every `after` and `with` names a stage, the order has no loop, every `agent` is in the file, and every `unit`, `sees` and `context` is a known value. With `--runs DIR` it also reads the run logs and checks the work against the method. It checks that each call of a `unit: "source"` stage was given exactly one source, that no stage ran more calls at once than its `parallel`, and that no stage started before the stages it waits for had finished, or, for a stage with `early`, before that many sources were done.

The logs can show what each call was given and when it ran. They cannot prove that a model had no memory of an earlier call. That rests on how the calls were made, which the agent's `tool` field and the run's events record, such as a new process in an empty folder for each call.

## Working with models

> **In plain words.** Models write ordinary lines, but a script, not the model, fills in who wrote them and checks the quotes.

- Give the model the records it needs as JSON lines (the tree as `code` lines, excerpts as `excerpt` lines) and ask for new lines back in the same shape, with a strict schema where the tool supports one.
- A script stamps `by`, `at` and `inputs`, and runs the quote check. The model never writes its own provenance, so it cannot misreport it.
- Model output that changes the tree can be written with `status: "proposed"`. A person accepts it with a one-line `accepted` update, which records who accepted it and when.
- To compare coders, run the same excerpts through two agents. Each writes its own `assign` lines.
- Follow the study's `method` (see [Method](#method-how-the-study-is-worked)): one fresh call per unit, given only what its stage sees, with the stage's rule stated in the prompt.

## Several writers

> **In plain words.** Many people can add lines to one file at once. Thematic only asks a person to step in when two of them changed the same thing in different ways.

Thematic is append-only, so the only operations are appends. **CRUD** maps onto them:

| Operation | Line |
| --- | --- |
| Create | The first line with a new `id`. Ids made by tools and editors SHOULD include something unique (a random suffix), so two writers never create the same id. |
| Read | Fold the file (*Reading a file*). |
| Update | A line with the same `id`, only the changed fields, and `base` set to the `rev` of the latest line for that record the writer had seen. |
| Delete | An update setting `status` to `retired` (or `rejected` for a proposal). Nothing is erased. |
| Restore | An update setting `status` to `null`. |

**Concurrent edits.** Two writers who edit the same record without seeing each other's change produce two lines with the same `base`. That is a **conflict** only if they set the same field to different values; edits to different fields of the same record merge cleanly, because each line carries only the fields it changed. While a conflict is open, the later line in the file wins (so every reader shows the same state), and readers MUST flag it. It is closed by a line that sets the contested fields and lists both revisions in `resolves`:

```json
{"type":"code","id":"c:a1.t4.g2","parent":"c:a1.t2","base":"9e1f20c4ab77","resolves":["9e1f20c4ab77","41c0d2e9f803"],"by":"human:reviewer","at":"…","why":"Kept Ana's move; Ben's rename is folded into the label"}
```

**Saving safely.** An editor that saves to a file others may also change SHOULD re-read the file just before writing. If lines were added since it loaded, it appends its own pending lines after them (its `base` values stay as they were, so any real conflict is detected) and reports what changed. It never overwrites lines it did not write.

## Size, history and Git

> **In plain words.** Keeping every change makes a file grow, but slowly, and Git can store it well. When a file gets large, you make a clean short copy and keep the full history safe.

Files grow because the history is in them: every move, rename and recoding is a line. Lines are small (a few hundred bytes), so even a heavily revised study stays in megabytes; the first real file, 942 coded excerpts with two versions of the tree, is 1.5 MB.

- **Use Git for sharing and backup.** One change is one line, so diffs are readable and Git compresses the repeated text well. Declare the union merge driver so that two people appending to the same file merge without textual conflicts; Thematic's own `base` checks then find the real ones:

  ```
  # .gitattributes
  *.thematic.jsonl merge=union
  ```

- **Compact when a file gets large.** `thematic.py compact` writes a new file with one line per live record (its current state), plus a `project` line recording the `rev` of the last line it includes and where the full log lives (for example a Git commit). The long log stays in Git history; the compact file is what people open day to day.
- **Never rewrite history in place.** If content must be removed for privacy, write a new file (for example with quotes stripped) and record why in its `project` line.

## Run logs

> **In plain words.** A Thematic file says what was decided and by whom. A run log is the recording of a model at work: what it was given, how long it took and what it said.

A run log is a companion file, not part of a Thematic file. A tool that runs models MAY record each run as JSON lines in a `runs/` folder beside the Thematic file or one level above it, with an `index.json` that lists the runs. One folder can hold the runs of several studies, so each run in the index names its study in `creator`, the Thematic file's name without `.thematic.jsonl`, and readers show only the runs of the file they have open. Every event has `t` (ISO time), `seq`, `run` and `type`.

| `type` | Fields | Meaning |
| --- | --- | --- |
| `run.start` | `step`, `creator`, `model`, `effort`, `prompt` (`path`, `sha256`, `text`, `parts`), `tasks`, `about`, `method` (`sha256`, `stages`) | A run begins. `parts` names each part of the prompt template and says why it is there. A run that carries out a whole method has `step` `"run"` and gives the method it follows. |
| `stage.start`, `stage.done` | `stage`, `does`, `early` | A stage of the method begins or ends. `early` is true when the stage started before the stage it waits for had finished, as its `early` allows. A stage can start more than once, for example when everything is placed again after a revision. |
| `task.start` | `task`, `label`, `input`, `stage` | One task, which is one call, begins with what goes in. In a `unit: "source"` stage, `input.sources` lists the one source the call was given. In a batch, `input.rows` lists the excerpts. |
| `task.prompt` | `task`, `text` | The exact prompt sent. |
| `task.model` | `task`, `item` (`type`, `text`) | Something the model tool reported, such as reasoning or the answer. |
| `task.usage` | `task`, `usage` | Token counts: input, cached input, output and reasoning. |
| `task.result` | `task`, `kind`, `rows` | What the step made of the answer: quote checks, placements, nodes or links. |
| `task.done`, `task.failed` | `task`, `seconds` or `error` | The task ends. |
| `run.done` | `status`, `summary` | The run ends. A run whose process stops early is marked `stopped`. |

Events are written when they happen. A `task.result` is written as soon as its call returns, so the log can be read while it grows and shows each new code, placement or tag the moment it exists. Every event of a run that follows a method carries `stage`.

Run logs hold prompts and answers, so the Privacy rules below apply to them as well. The model agent in the Thematic file and the run log name the same prompt by the same SHA-256, which ties every judgement to the run that made it.

## Privacy

Quotes are other people's words, so they need care when a file is shared. Keep `.thematic.jsonl` files that contain quotes out of public repositories. A file can be shared without quotes by dropping `quote` fields. The tree, definitions, counts and provenance remain.

## Relation to other formats

A Thematic file can be turned into the format desktop tools read, but some of what Thematic remembers is lost on the way. Thematic can be exported to REFI-QDA, the exchange format of desktop qualitative-analysis tools, for its current state. Codes become the codebook, sources and excerpts become sources and selections, assignments become codings with their creating user, variables become REFI-QDA variables, and links become links. Provenance beyond user and time, history, quote checks, statuses, levels of measurement and units do not survive that export. A comparison with REFI-QDA and other formats, with sources, is in `docs/comparison.md`.

## Not in 0.1

These features are out of scope for this version.

- Signatures binding a line to its author's key.
- Review digests that bind an acceptance to the exact content reviewed.
- Parameters on codes, for example a code's position in time across a video.
- A case-by-code matrix view.
- Multi-file projects.
- Media embedding.
- Agreement statistics.
