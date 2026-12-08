# Point to the evidence

When you tell a friend about something you read, they may ask "where does it say that?" A good answer is "page 7, line 12 of this exact book". Thematic writes down that kind of answer for every piece of evidence, and it also remembers which copy of the book you were holding.

A coded excerpt is only as good as the trail back to where it came from. This guide shows how an excerpt points to an exact place in any kind of file, how a reader turns that pointer into a link that opens the place, and how Thematic notices when the file pointed to has changed.

## A locator says where

> **In plain words.** A locator is a little address. For a book it is a page and a line, for a photo it is a spot in the picture, and for a video it is a moment in time.

The `loc` field of an excerpt is a **locator**, a small object whose fields depend on the kind of file. A locator into a PDF gives a page and a line, a locator into an image gives a region, and a locator into a video gives a time. Fields can be combined, so a PDF locator can give a page, a line and a region on that page.

```json
{"type":"excerpt","id":"x:notes#1","source":"s:notes","loc":{"page":1,"line":5,"box":[0.11,0.23,0.62,0.03]},"quote":"Several keep a notebook of what they changed.","check":"ok","say":"The club confirms keeping notes of changes.","inputs":["s:notes"],"by":"model:small-coder","at":"2026-11-21T10:20:00+02:00"}
```

Regions are written as fractions of the page, image or frame, measured from the top left as `[x, y, width, height]`. Fractions stay correct when an image is resized or a page is printed at a different scale. Pixel or point values may be added beside them when they matter.

## Locators for each kind of file

Each kind of file has its own way of saying where, and each one can usually become a link you can click. The table lists the fields for each kind of file and the link a reader builds from them. Each link uses an existing web convention, so it opens the right place in an ordinary browser or viewer where that convention is supported.

| Source | Fields | Example | Link a reader builds |
| --- | --- | --- | --- |
| Text or transcript | `line`, `lines`, `chars`, `seg` | `{"lines":[41,44]}` | `notes.txt#line=41,44` |
| PDF | `page`, `line`, `lines`, `chars`, `box` | `{"page":7,"line":12}` | `report.pdf#page=7` |
| Image | `box`, or `poly` as a list of points | `{"box":[0.31,0.22,0.18,0.25]}` | `photo.jpg#xywh=percent:31,22,18,25` |
| Audio | `start`, `end` in seconds | `{"start":95.2,"end":101}` | `talk.mp3#t=95.2,101` |
| Video | `start`, `end`, and an optional `box` in the frame | `{"start":12,"end":15}` | `clip.mp4#t=12,15`, or `?t=12` on YouTube |
| Web page | `quote`, with `before` and `after` for context | `{"quote":"salt the water"}` | `page#:~:text=salt%20the%20water` |
| Spreadsheet | `sheet`, `cells` | `{"sheet":"Round 2","cells":"B4:D9"}` | The file, with the range named |
| Code | `path`, `line`, `lines` | `{"path":"src/app.js","lines":[10,24]}` | `src/app.js#L10-L24` |
| A metadata field | `field` | `{"field":"caption"}` | The source's own link, with the field named |

When a locator cannot become a link, a reader still describes it in words, such as "page 7, line 12". Positions can drift when a document is re-exported, so the exact quote stays as the anchor of last resort. A tool can always search for the quote again.

## See the evidence in the viewer

Click an excerpt in the viewer and it opens in place with the evidence itself where the browser can. An image appears with its region outlined. A PDF opens at the cited page, and its line and region are described in words because browser PDF viewers cannot draw a box. Video and audio play from the cited moment.

```demo excerpt:x:fridge#1
The fridge note from the demo, with the region the model quoted outlined. The link under the source opens the image at that region.
```

The viewer resolves a relative `path` against the location of the Thematic file. That works when the viewer loads the file from a web server, as in the demo. A file chosen from your disk with the file picker cannot reach the files beside it, so the viewer then shows locators in words only.

## Fingerprint the files you read

> **In plain words.** "Page 7" only helps if everyone has the same edition of the book. A fingerprint is a short code computed from the file itself. If the file changes even a little, the code changes, so Thematic can tell that your page numbers may now be wrong.

A locator such as "page 7, line 12" is only true of one version of a file. Thematic records which version with a `file` fingerprint on the source. The fingerprint holds the path or URL, the SHA-256 hash of the file's bytes, its size and type, and whatever locators need, such as a PDF's page count or an image's size in pixels.

```json
{"type":"source","id":"s:notes","kind":"pdf","title":"Cooking club notes, October","file":{"path":"sources/cooking-club-notes.pdf","sha256":"e1b095da289d5289fbbf005653d4f140acc7dfc12c80addd89b1be776a81ed8d","bytes":1230,"mime":"application/pdf","pages":2},"by":"tool:demo","at":"2026-11-21T10:00:00+02:00"}
```

The reference reader recomputes the hash of every source file it can find. If a file has changed since it was fingerprinted, the reader reports the source as stale, because its pages, lines and regions may no longer point to the same words.

```sh
python3 thematic/thematic.py check thematic/examples/home-cooks.thematic.jsonl
```

A changed file is reported with its line in the Thematic file, such as `source s:fridge: sources/fridge-note.svg has changed since it was fingerprinted; its locators are stale`. To use a new version of a file, add it as a new source, or update the `file` fingerprint and check the excerpts that point into it again.

## Web pages

A web page can change at any moment and has no file to fingerprint, so Thematic remembers the words themselves. Give a web source its `url` and the date it was `retrieved`, and point into it with the exact `quote`. Browsers that support text fragments scroll to and highlight the quoted words when the link opens.
