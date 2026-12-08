# Work together and keep history in Git

Picture a class writing in one shared notebook. Nobody tears out a page, so everyone can keep adding lines, even at the same time. Now and then two people change the same thing in different ways, and someone has to decide which one stays. Thematic notices exactly those moments and leaves everything else alone.

Several people often code one study, sometimes at the same moment. This guide explains how Thematic lets them all add lines to one file, how it finds the edits that really clash, how a person settles them, and how Git stores the history without merge trouble.

## Every operation is an added line

> **In plain words.** In a notebook you cannot erase, you can still do everything you need. You add, you read, you correct and you cross out, and every one of those is just writing another line.

Because a Thematic file only grows, creating, reading, updating and deleting all map onto adding lines or reading them.

| Operation | What a writer does |
| --- | --- |
| Create | Adds the first line with a new `id`. Tools should add something unique to new ids, such as a random suffix, so two writers never create the same one. |
| Read | Reads the lines in order and lets later lines overwrite earlier ones field by field. |
| Update | Adds a line with the same `id`, only the changed fields, and `base` set to the revision it edited. |
| Delete | Adds a line setting `status` to `retired`. Nothing is erased, so the record can come back. |
| Restore | Adds a line setting `status` to `null`. |

A *revision* is the first twelve hexadecimal characters of the SHA-256 hash of a line exactly as stored. It identifies one version of one record in every copy of the file.

## When two edits clash

> **In plain words.** If two friends both rename the same box at the same time, the box cannot have two names. But if one renames it and the other only rewrites its description, both changes fit. Thematic only asks a person to decide in the first case.

Suppose Ben and Chen open the same file. Both see the tag "Keep notes" at the same revision. Ben renames it "Keep a cooking log", and Chen renames it "Write down what changed" and also improves its definition. Both new lines carry the same `base`, because both people edited the same version.

Thematic compares the two lines field by field. Both set `label` to different values, so the label is in **conflict**. Only Chen changed `def`, so the definition merges cleanly and needs nobody's attention. Until a person decides, every reader shows the same result, which is the later line in the file, and flags the conflict.

A person settles a conflict by adding one more line that sets the contested fields and lists both revisions in `resolves`.

```json
{"type":"code","id":"c:notes","label":"Write down what changed","resolves":["7423e4fd4293","569b175224d9"],"base":"569b175224d9","why":"Kept Chen's label","by":"human:ana","at":"2026-11-21T12:10:00+02:00"}
```

In the viewer, an open conflict appears in the sidebar and in **History** › **conflicts**. Click it to open the record in place, with both versions side by side and a **Keep this** button under each. Choosing one writes the resolving line for you.

```demo history:conflicts
The demo's history filtered to concurrent edits. Ben and Chen renamed the same tag, and Ana's line resolved it.
```

## Saving when others have saved

> **In plain words.** Before you add your lines to the shared notebook, you look at the last page to see what others wrote while you were busy. Then you write yours after theirs.

The viewer never rewrites lines. When you save to a file that you opened with the file picker, the viewer reads the file again first. If someone else has added lines since you opened it, their lines stay where they are and yours are added after them. Your lines keep their `base` values, so any real clash between your work and theirs is found and shown. The message after saving says how many lines from others were merged and whether any conflicts need you.

## Keep the file in Git

> **In plain words.** Git is a tool that keeps every saved version of your files. A Thematic file is a good fit for it, because each change is one new line that is easy to read.

Git suits Thematic files well. One change is one line, so a diff reads as a list of decisions, and Git compresses the repeated text of similar lines.

Two branches that both added lines at the end of a file would normally produce a merge conflict in Git, even though nothing actually clashes. Declare Git's built-in union merge for Thematic files, and Git keeps the lines from both sides instead.

```
# .gitattributes
*.thematic.jsonl merge=union
```

This repository already contains that line. After a merge, run the reference reader to find any real conflicts the merge brought together.

```sh
python3 thematic/thematic.py conflicts my-study.thematic.jsonl
```

Each conflict is listed with the record, the contested fields, the line numbers and the people involved, marked open or resolved.

## Combine copies without Git

Two copies of a file that grew apart, such as one sent by email, can be combined with the reader's `merge` command. It keeps every line of the first copy, then adds the lines of the second copy that the first lacks, recognising shared lines by their revisions.

```sh
python3 thematic/thematic.py merge ana.thematic.jsonl ben.thematic.jsonl combined.thematic.jsonl
```

## When a file gets large

> **In plain words.** A notebook that keeps every change gets thicker over time. When it gets too thick to carry around, you copy out a clean summary of where things stand and keep the full notebook safely on a shelf.

A file grows with its history. Lines are a few hundred bytes, so even a heavily revised study stays in megabytes. A real study of 942 coded excerpts with two versions of its tag tree takes 1.5 MB. When a file does become unwieldy, write a compact copy with one line for each record in its current state.

```sh
python3 thematic/thematic.py compact my-study.thematic.jsonl my-study.compact.thematic.jsonl --log "git 3f2a1c9"
```

The compact copy records how many lines it was made from, the revision of the last one and where the full log lives, here a Git commit. Keep the full log in Git and open the compact copy day to day. Never rewrite the full log itself. If content must be removed, for example to share a file without quotes, write a new file and say why in its project line.
