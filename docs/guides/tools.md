# Check, merge and compact files

The reference reader is a toolbox for Thematic files. One tool proofreads a file, one finds the places where people disagreed, one joins two copies together, and one makes a tidy short copy of a long file.

`thematic/thematic.py` is the reference reader for Thematic files. It is a single Python file with no dependencies beyond the standard library, and it does what a careful reader of the specification would do by hand. This page lists its commands. Run each one from the repository folder.

## check

> **In plain words.** `check` reads every line and tells you about anything that does not fit, such as a note signed by someone nobody introduced, or a pointer to something that is not there.

`check` validates a file and reports each problem with its line number.

```sh
python3 thematic/thematic.py check thematic/examples/home-cooks.thematic.jsonl
```

It confirms that the first line is a project with a Thematic version, that every line has `type`, `id`, `by` and `at`, and that every `by` names an agent. It follows every reference, such as an excerpt's source or a tag's parent, and reports any that lead nowhere. It reports a tag tree that loops back on itself, an excerpt with neither a quote nor a paraphrase, a variable whose values do not fit its kind, a `base` or `resolves` that names no earlier line of the same record, and a source file whose hash no longer matches its fingerprint. It also reports an edit by a person that has no `base`, because such an edit cannot be checked for clashes.

The summary line counts problems, quotes that no tool verified, and open conflicts. The command exits with status 1 when there are problems, so it can guard a commit or a continuous-integration job.

## conflicts

`conflicts` finds the places where two people changed the same thing in different ways without seeing each other's change. More exactly, it lists every pair of edits made from the same version that set the same field to different values.

```sh
python3 thematic/thematic.py conflicts thematic/examples/home-cooks.thematic.jsonl
```

Each line says whether the conflict is open or resolved, and names the record, the fields, the two line numbers, the two agents and the two revisions.

## revs

`revs` shows every version of one record, oldest first, so you can see how it changed. Each line of its output gives the revision, the author, the time and the fields that line set. Use it to find the `base` for an edit you write by hand.

```sh
python3 thematic/thematic.py revs thematic/examples/home-cooks.thematic.jsonl c:notes
```

The latest revision in the list is the one to use as `base`.

## outline

`outline` turns the file into a readable report. It prints the Outline view as Markdown, with every excerpt under its tag and a link to the exact place in its source. Add `--quotes` to include the quoted words.

```sh
python3 thematic/thematic.py outline thematic/examples/home-cooks.thematic.jsonl --quotes
```

## stats

`stats` counts the lines, the records of each type that are in use, and the lines written by each agent. It gives a quick sense of who did how much of the coding.

## merge

`merge` joins two copies of a file that grew apart. It keeps every line of the first copy and then adds the lines of the second that the first lacks, matching lines by revision.

```sh
python3 thematic/thematic.py merge ana.thematic.jsonl ben.thematic.jsonl combined.thematic.jsonl
```

## compact

`compact` makes a short, clean copy that shows only how things stand now. It writes one line for each record in its current state and leaves out retired records. The project line of the copy records the original file, the number of lines and the revision of the last line it includes. `--log` adds where the full history lives.

```sh
python3 thematic/thematic.py compact study.thematic.jsonl study.compact.thematic.jsonl --log "git 3f2a1c9"
```

## audit

> **In plain words.** A study can promise how it was read, for example that each source was read alone. `audit` checks the promise against the recordings of the work.

A study's `method` on its `project` line says how the work is done: which stages run, in what order, what each model call may see and how many calls run at once. `audit` first checks that the method itself makes sense. Every stage needs a unique id and must say what it does. Every `after` and `with` must name a stage, the order must not loop, every named agent must be in the file, and every `unit`, `sees` and `context` must be a known value.

```sh
python3 thematic/thematic.py audit thematic/examples/home-cooks.thematic.jsonl
```

The demo declares no method, so the command says there is nothing to check and exits with status 0. Given the folder of run logs with `--runs`, it also checks each of the study's runs against the method. It confirms that each call of a `unit: "source"` stage was given exactly one source, that no batch was larger than allowed, and that no stage ran more calls at once than its `parallel`. It also confirms that no stage started before the stages it waits for had finished, or, for a stage with `early`, before enough sources were done. A run that followed another version of the method is reported too. The command exits with status 1 when it finds a problem, and `--json` prints the result as one JSON document.

The logs show what each call was given and when it ran. They cannot prove that a model remembered nothing from another call. That depends on how the calls were made, which the run log and the agent's `tool` record.

## Import a folder or zip

> **In plain words.** Put the files you want to study in a folder called `sources`, optionally with a table describing each one, and the importer turns the folder into a Thematic file.

`thematic/importer.py` reads a package (a folder, or a zip of one) laid out as the specification's Packages section describes. It writes one source per file, with its kind, its fingerprint and its text when there is any, and one variable per column of `sources.csv`. It also writes the study's words for its sources, guessed from the file types.

```sh
python3 thematic/importer.py thematic/examples/package-demo --yes
```

Without `--yes`, the importer prints its guesses (what to call the sources, each variable's kind) and asks before writing, because a guess becomes a declaration once it is in the file. Change a guess afterwards by adding a line, for example a `project` line with other `terms`. A zip is unpacked into a folder beside it first, and a path inside the zip that would leave that folder is refused. Importing into a file that already exists adds only the sources it does not have, so running it again after adding files is safe. `thematic/examples/package-demo` is an invented package to try it on.

## from-advice

`from-advice` converts the output of the advice pipeline into a Thematic file. It also writes the study's words (videos, pieces of advice), marks each video the pipeline read as `read`, and adds videos that are listed or transcribed but not read yet, so readers can show what is still to come. The pipeline's `report` step runs it for you, so you only need it when converting by hand. The [model guide](models.md) explains the pipeline.

## The same reader in JavaScript and Rust

> **In plain words.** The reader comes in three languages, like one book printed in three translations. Each gives exactly the same answers, so you can use whichever fits your project.

`thematic/thematic.js` runs on Node 18 or later with no dependencies, and `thematic/rust` is a Rust crate with a `thematic` command. Both offer the same commands as `thematic.py`, apart from `audit`, which so far only the Python reader has. They print the same messages and accept `--json` on `check`, `conflicts`, `revs`, `stats` and `outline`. `fold` prints the current state of every record as JSON in all three.

```sh
node thematic/thematic.js check thematic/examples/home-cooks.thematic.jsonl
cargo build --release --manifest-path thematic/rust/Cargo.toml
thematic/rust/target/release/thematic check thematic/examples/home-cooks.thematic.jsonl
```

The conformance test runs every implementation on the files in `tests/fixtures` and on the demo, then compares each result with the Python reader's. The fixtures cover conflicts, every problem the checker reports, every kind of locator and merging. An implementation that is not installed is reported as skipped, never as passing.

```sh
python3 tests/conformance.py
```

A new implementation in another language counts as conformant when this test passes for it.

## Engines and the server

The three readers are listed in `engines/engines.json`, the same way the server starts them. Each one answers `info` with its name, version, runtime and the version of the specification it reads from `spec/VERSION`. `thematic/server.py` starts engines as separate processes, streams their output to the viewer and passes on pause, resume, stop and messages. The [viewer guide](viewer.md) shows it in use.

## Using the reader from Python

Your own Python code can use the same tools. `read_lines` yields each record with its revision, `fold` applies the merge rule and returns the current records and their history, and `conflicts`, `deep_link` and `where` do what their commands do.

```python
import sys
sys.path.insert(0, "thematic")
from thematic import read_lines, fold

state, history = fold(list(read_lines("thematic/examples/home-cooks.thematic.jsonl")))
print(state["c:notes"]["label"])
```

This prints `Write down what changed`, the label after the conflict was resolved.
