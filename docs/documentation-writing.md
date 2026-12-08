# Documentation writing standard

Read this before writing, revising or reviewing Thematic documentation. It applies to people, Codex, Claude and any delegated agent. When you hand documentation work to an agent, give it this path and ask it to read the file first. The standard adapts ExplainerKit's documentation standard to a file format and its tools.

A reader should be able to do a task and understand its result without piecing the explanation together from the specification. Correct terms and passing checks do not show that a page explains anything. The finished page needs a meaning review and a reader review.

## Begin with the reader's task

Say what the reader can make, inspect or decide before introducing a record type or a list of fields. Name what the example needs first, such as a file, a folder or a running server. Say where each command runs, what it produces and how the reader can tell it worked.

Choose small tasks that add up to something larger. A section often moves from the task to the idea it needs, then to an example and its result, and then to the next thing the reader might do. Use that order where it helps rather than repeating the same headings on every page.

## Start simple, then go deeper

Every page, and every major section of a page, is written in layers. A reader should be able to stop after the first layer and still have understood something true. A reader who keeps going should never have to unlearn what the first layer said.

The first layer is a plain picture that a five-year-old could follow. It uses an everyday image or comparison and no jargon at all. A Thematic file, for instance, is like a notebook where you never rub anything out. When you change your mind, you write the new idea on the next line, so the notebook shows both what you think now and how you got there.

The second layer names the real things. It takes the picture and attaches the terms the reader will meet in the files and the tools, such as record, agent, excerpt and revision. Each term is defined in one sentence the first time it appears, through what it does. A term never arrives before the picture that explains it.

The third layer gives the precise detail. This is where the field names, the exact rules, the JSON examples, the commands and the edge cases live. It can be as exact as the subject needs, because by now the reader knows what each detail is for.

The first paragraph after a page's title is the plain picture of the whole page. The documentation site shows it as a large opening paragraph, so it should make sense to someone who reads nothing else. Inside a section, a plain picture can be a blockquote that begins with **In plain words.**, which the site shows as a highlighted callout. Use at most one such callout in a major section, and only where a simple picture helps before the detail. Any other blockquote appears as a quiet aside. A section can also let the layers flow from one paragraph to the next without a callout. Either way, order the material from the simple to the detailed. Move a table of fields after the paragraph that says why the fields exist.

Write beautifully, but never at the cost of being clear. Prefer short sentences, concrete examples and familiar words. Cut padding, such as sentences that announce what the next sentence will say. A good comparison is short and accurate, and it is dropped as soon as the real terms can carry the idea. Do not stretch an analogy past the point where it stops being true.

## Develop one idea in each paragraph

Give each paragraph one purpose. Start from something the reader already knows, explain the next relationship and stop where the following paragraph can continue. Split a paragraph that changes subject, such as moving from revisions to Git. Let length follow the thought, and do not replace a clear paragraph with a list of fragments.

## Explain terms through their meaning

Prefer familiar words when they stay precise. Define a necessary term where it is first used, through what it does or an example. A *revision*, for instance, is a short fingerprint of one line of the file, so two copies of the file can tell whether they hold the same line. Avoid invented abbreviations and long chains of nouns.

## Write complete, natural sentences

Explanatory prose uses full sentences with a subject and a verb. Avoid definitions that start with a colon, chains joined by semicolons and asides set off by dashes. This applies to paragraphs, captions, notes and table cells that explain behaviour. Keep the punctuation that code, JSON, paths, URLs and quotations need.

## Use examples and tables deliberately

Explain what a table compares before the table. Tables suit exact field names, kinds, values and comparisons, and those literal cells may stay short. Give every example enough context to run, and say what it shows. Keep JSON examples valid, and keep them consistent with the specification.

## Describe what exists

Guides describe Thematic 0.1 and the tools in this repository as they are. Keep plans, history and ideas that are not built out of the reading path. Say plainly where a reader or tool does less than the specification allows, for example that the viewer describes a PDF region in words instead of drawing it.

## Check facts and keep data private

Check every claim about the format against `spec/thematic-0.1.md`, and every claim about a tool against its code or a run. Comparisons with other formats cite those formats' own specifications or documentation. Never put transcripts, quotes from them or files made from them into the documentation. Use the invented demo in `thematic/examples/` instead.

## Finish with both reviews

The meaning review checks each changed claim, field name, example and limit against its source. The reader review reads the final page in order and asks whether the page and each major section open with a plain picture, whether each term arrives after what it needs, whether each paragraph does one job, and whether the example answers the task the page opened with.

Run `.venv/bin/python scripts/check_docs.py` and `.venv/bin/python scripts/docs_site.py` after the final edits, then open the built pages. The checks find broken links and invalid examples. They cannot tell whether a page explains its subject well.
