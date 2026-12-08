# Describe variables

Some things about a video are opinions, like "this part is about seasoning". Other things are plain facts you can count or measure, like how long the video is or how many people liked it. Thematic keeps the facts too, and it lets you sort and filter by them.

In Thematic, a fact or measurement about a case is a **variable**, also called a parametric tag. A video's length, its number of likes, an interviewee's role and how confident they said they were are all variables. This guide declares a few variables and shows how the viewer turns them into filters with histograms.

## Where the values live

> **In plain words.** The number stays on the thing it describes, like a price sticker on a jar. A separate label card then explains what the sticker means.

A variable's values stay on the records they describe. A video's length goes in the source's `attrs`, and an excerpt's advice type goes in the excerpt's `attrs`. A few values have their own fields, such as a source's `date` or an excerpt's position in `loc.start`.

```json
{"type":"source","id":"s:v1","kind":"video","date":"2026-05-02","attrs":{"seconds":412,"likes":1830,"role":"chef"},"by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
```

A `param` record then declares one variable. It says which records carry it, where the value is, and what kind of variable it is.

```json
{"type":"param","id":"p:likes","of":"source","key":"attrs.likes","label":"Likes","kind":"count","unit":"likes","scale":"log","about":"Platform count on 21 Nov 2026","by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
```

The `of` field is `source` or `excerpt`. The `key` is a dotted path to the value. The `about` field records how the value was obtained, which is the provenance of a measurement. A filter on a source variable also applies to that source's excerpts, so filtering videos by likes also narrows the advice drawn from them.

## Choose the kind

> **In plain words.** Some values are names, like "chef" or "parent". Some are in an order, like small, medium and large. Some are real numbers you can add up. Telling Thematic which is which stops it from doing silly maths, such as averaging names.

The kind tells every reader which values are valid, which summaries make sense and which control to show. Kinds follow the *levels of measurement* used in statistics. A nominal variable only names categories, an ordinal variable puts them in order, an interval variable has meaningful differences, and a ratio variable also has a true zero.

| `kind` | Use it for | Summary the viewer shows |
| --- | --- | --- |
| `binary` | A yes-or-no fact, such as whether a video has a call to action. | The most common value. |
| `nominal` | One category from a set, such as platform or role. | The most common value. |
| `multi` | Several categories at once, such as the topics a video covers. | The most common value. |
| `ordinal` | Ordered categories, such as a Likert item. It needs `levels` in order. | The median level. |
| `rank` | A position, where 1 is first. | The median position. |
| `count` | Whole numbers from zero, such as likes or words. | Median and mean. |
| `ratio` | Measurements with a true zero, such as words per minute. | Median and mean. |
| `interval` | Numbers where zero is arbitrary, such as a score centred on zero. | Mean and standard deviation. |
| `proportion` | A share from 0 to 1, or 0 to 100 with `"unit":"%"`. | Mean and median as percentages. |
| `duration` | A length of time in seconds or as an ISO 8601 duration such as `PT1M30S`. | Median and mean as minutes and seconds. |
| `date`, `datetime` | A point in time, such as an upload date. | The median date. |
| `text` | Free text, searchable but not filtered. | None. |

The summaries follow the kind because some calculations are meaningless for some kinds. An average of roles means nothing, and the average of a skewed count such as likes is pulled far from a typical video, so the viewer leads with the median.

## Declare an ordinal scale with labels and missing codes

> **In plain words.** A survey might ask "how confident are you, from 1 to 5?" The numbers have names, their order matters, and a special number can mean "this person did not answer".

Survey answers are a common case. The answer is stored as a number, the numbers have labels, their order matters, and some numbers mean that no answer was given.

```json
{"type":"param","id":"p:conf","of":"source","key":"attrs.confidence","label":"Confidence in the kitchen","kind":"ordinal","levels":[{"value":1,"label":"Very low"},{"value":2,"label":"Low"},{"value":3,"label":"Medium"},{"value":4,"label":"High"},{"value":5,"label":"Very high"}],"missing":[-99],"about":"Self-rated at the end of the interview; -99 means the person declined","by":"tool:setup","at":"2026-11-21T09:00:00+02:00"}
```

The order of `levels` is the scale. A value of `-99` is treated exactly like an absent value. A missing value is never treated as zero, and the viewer shows how many records lack a value so that you can choose whether to include them in a filter.

## Filter by a variable

> **In plain words.** A filter is a sieve. Slide it, and only the videos or excerpts that fit stay on the screen.

Open the demo in the viewer and choose **Filters**. Each variable has a card. Numbers, durations and dates get a slider over a histogram, ordinal variables get a slider that snaps to their levels, and categories get chips with counts.

```demo tree?filters=1
Every variable in the demo, from interview length to the confidence scale. Drag a slider and the tag counts change with it.
```

Each histogram draws the whole distribution faintly and, more strongly, the records that pass the other active filters. If you limit the demo to parents, the age histogram shows the ages of parents only, and the summary under it changes to match. Filters apply to every view at once, so the tree counts, the outline, the flowchart and the source list all show only what passes. **Save as view** keeps the current filters as a `view` record in the file.

## Let the viewer infer variables

If you never declare a variable, the viewer makes a sensible guess. A file without `param` records still gets filters. The viewer looks at the values and guesses the kind, so true and false become `binary`, whole numbers from zero become `count`, other numbers become `ratio` or `interval`, ISO dates become `date` or `datetime`, lists become `multi`, and text with a few distinct values becomes `nominal`. A guess cannot know an order or a unit, so declare ordinal scales, ranks, proportions and durations yourself.

## Check the values

The reference reader makes sure every value makes sense for its kind. It checks every present value against its declared kind. A count must be a whole number of at least zero, a proportion must lie between 0 and 1, a date must parse, and an ordinal or nominal value must be one of the `levels` when levels are given.

```sh
python3 thematic/thematic.py check my-study.thematic.jsonl
```

A problem names the variable and how many values failed, such as `param p:share: 3 values not within 0–1`.
