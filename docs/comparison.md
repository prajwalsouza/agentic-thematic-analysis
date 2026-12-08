# How Thematic compares with other formats

There are already good ways to save a list of tags and the sentences that go with them. What most of them forget is the story behind each tag, such as who chose it, what they were looking at and what changed later. Thematic is built to remember that story, and this page shows where other formats are stronger or weaker.

Qualitative researchers already have formats for codebooks and coded data, and statisticians have formats for describing variables. This page compares Thematic with them, so you can decide when Thematic is the right file and when to export to something else. Each claim was checked on 21 November 2026 against the format's own specification or documentation, listed at the end. Two cells that could not be checked say so.

## The short answer

> **In plain words.** Other formats save where the analysis ended up. Thematic also saves how it got there, including which person or model made each choice and what instructions the model was given.

No existing format records which model, with which settings and prompt, made each judgement in a qualitative analysis, what that judgement was derived from, and every later change by a person, in one file that a model can write a line at a time. That combination is what Thematic adds. REFI-QDA, the shared exchange standard of desktop tools such as ATLAS.ti, MAXQDA and NVivo, stores the current state of a project. It records a user and a time on each coding and each source but nothing on codes, and it keeps no history. The closest published work on language-model-assisted qualitative research is a set of reporting checklists, such as COREQ+LLM, which describe what a paper should report rather than how data should be stored. A short search found no file format with this purpose, but the search was not exhaustive.

## Qualitative-analysis formats

These are the formats that tools for coding interviews and documents already use. The table compares them feature by feature, with Thematic in the first column.

| | **Thematic 0.1** | **REFI-QDA** (`.qdpx`, `.qdc`; v1.0, 2019) | **QualCoder** (SQLite) | **Taguette** (SQLite) | **W3C Web Annotation** (2017) | **Label Studio** (JSON export) |
| --- | --- | --- | --- | --- | --- | --- |
| Purpose | LLM-assisted thematic analysis, kept and exchanged | Exchange between desktop QDA tools | A desktop tool's own store | A web tool's own store | Annotations on any web resource | Labelling data for machine learning |
| Encoding | JSON Lines, append-only | XML in a zip | SQLite tables | SQLite tables | JSON-LD | JSON |
| Code tree | Yes (`parent`) | Yes (nested `Code`) | Yes (categories) | Only by name (`tech.floss`) | No codebook | Label config, flat |
| Who coded each item | Every line has `by` | `creatingUser` on each Coding | `owner` per coding | User on each change | `creator`, `generator` | `completed_by` |
| Who made or changed a code | Every line | No user or date on Code | `owner`, `date` | Change log | n/a | n/a |
| Model, settings and prompt | Yes: `agent` with model, effort, tool, prompt hash | No | No | No | `generator` names software only | `model_version` on predictions |
| What a judgement was derived from | `inputs` on every line | No | No | No | No | No |
| Edit history | The file is the history | Current state only | Current state only | Yes, a `Command` log | `created`, `modified` only | `created_at`, `updated_at` |
| Concurrent edits | `base` revisions, field-level conflict detection, Git union merge | Not addressed (file exchange) | Single user per project file | Server-side, one database | n/a | Server-side |
| Proposed vs accepted | `status` | No | No | No | No | Predictions vs annotations |
| Links between codes or segments | `link` with free relation | `Link` (associative, one-way, two-way), `Graph` | Links | No | `motivation: linking` | Relations |
| Locating evidence | Quote + verified check, plus page and line, image region, media time and region, cell range, web text fragment; file hash | Character, page, pixel, time selections | Character positions | Character positions | Quote, position and media-time selectors | Region per data type |
| Quote verified against the source | Yes (`check`) | No | No | No | No | No |
| Variables | 13 kinds with level of measurement, units, levels, missing codes (see `param`) | `Text`, `Boolean`, `Integer`, `Float`, `Date`, `DateTime` | `character` or `numeric` | No | No | No |
| Saved views and filters | `view` | `Sets` (groups of codes or sources) | No | No | No | Filters in the app |
| Readable and writable by a model | Yes: short, self-contained lines | Hard: one nested XML document | Needs SQL | Needs SQL | Yes | Yes |
| Tool support | The Thematic viewer and `thematic.py` only | ATLAS.ti, MAXQDA, NVivo, QDA Miner, Dedoose, QualCoder, Quirkos, Transana and others | QualCoder | Taguette | Many annotation tools | Label Studio |

## Variable formats

> **In plain words.** Facts you can count or measure, like age or likes, have been described carefully by statisticians for decades. Thematic borrows their way of doing it rather than inventing a new one.

Thematic's `param` kinds follow the levels of measurement used by survey and statistics metadata standards, so a Thematic variable maps onto these directly.

| | **Thematic `param`** | **DDI Codebook 2.5** | **SPSS `.sav`** | **Frictionless Table Schema v2** | **REFI-QDA** |
| --- | --- | --- | --- | --- | --- |
| Level of measurement | From `kind` (nominal, ordinal, interval, ratio) | `nature`: nominal, ordinal, interval, ratio, percent, other | Nominal, ordinal, scale | No (types only) | No |
| Discrete vs continuous | From `kind` (`count`, `rank` discrete) | `intrvl`: discrete or continuous | No | `integer` vs `number` | `Integer` vs `Float` |
| Ordered categories with labels | `ordinal` + `levels` | `catgry` with labels | Value labels | `categories`, `categoriesOrdered` | No |
| Multiple response | `multi` | Not checked | Multiple-response sets (not checked) | `list` type | No |
| Missing-value codes | `missing` | `catgry@missing`, `invalrng` | Up to three user-missing values or a range | `missingValues` | No |
| Units | `unit` | Free text | No | No | No |
| Durations, proportions | `duration`, `proportion` | `percent` | No | `duration` | No |
| How the value was obtained | `about` and the line's `by` | Question text, source notes | Labels | `description` | No |


## What Thematic borrows

Most of Thematic's ideas come from standards that already exist, and the new part is putting them together in one file. Thematic takes its tag tree and links from REFI-QDA. Its provenance fields correspond to the W3C PROV model, where an agent is a `prov:Agent`, `inputs` expresses `prov:wasDerivedFrom` and `by` expresses `prov:wasAttributedTo`. Its quote anchors follow the text-quote selector of the W3C Web Annotation model, and its region and time locators follow the W3C Media Fragments syntax. Its variable kinds follow the levels of measurement used by DDI and SPSS. Its separation of proposals from accepted records, and its habit of keeping discarded records, come from InsightPlan, an earlier research prototype in Project Ashwini.

## Where Thematic is weaker

Thematic is young, so other formats have far more tools that can open them. Only one viewer and one reference reader support Thematic, while REFI-QDA is read by about ten tools. The viewer previews images, PDF pages and media times, but it describes a PDF region in words instead of drawing it, and it does not yet preview spreadsheets or web pages. Conflicting edits are found and shown, but a person must settle them, because Thematic cannot merge two meanings automatically. Desktop qualitative tools cannot open a Thematic file until it is exported to REFI-QDA, and that export loses the provenance that Thematic exists to keep.

## Sources

Each comparison above was checked against these documents.

- [REFI-QDA 1.5 specification with the v1.0 schemas](https://openqda.github.io/refi-tools/docs/standard/REFI-QDA-1-5.pdf), and the tool lists for [projects](https://www.qdasoftware.org/project) and [codebooks](https://www.qdasoftware.org/refi-qda-codebook).
- [QualCoder's SQLite data structure](https://github.com/ccbogel/QualCoder/wiki/7.4.-SQlite-Data-Structure), documented for schema version 8.
- [Taguette's source code](https://gitlab.com/remram44/taguette).
- [W3C Web Annotation Data Model](https://www.w3.org/TR/annotation-model/).
- [Label Studio export formats](https://labelstud.io/guide/export).
- [Frictionless Table Schema v1](https://specs.frictionlessdata.io/table-schema/) and [v2](https://datapackage.org/standard/table-schema/).
- [DDI Codebook 2.5 variable type](https://docs.ddialliance.org/DDI-Codebook/2.5/xmlschema/schemas/codebook_xsd/complexTypes/varType.html) and [category type](https://docs.ddialliance.org/DDI-Codebook/2.5/xmlschema/schemas/codebook_xsd/complexTypes/catgryType.html).
- IBM SPSS Statistics 31 documentation on [measurement level](https://www.ibm.com/docs/en/spss-statistics/31.0.0?topic=view-variable-measurement-level) and [missing values](https://www.ibm.com/docs/en/spss-statistics/31.0.0?topic=view-missing-values).
- [W3C PROV-O](https://www.w3.org/TR/prov-o/).
- [COREQ+LLM protocol](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12508663/), JMIR Research Protocols, 2025.
