# Explore and edit in the viewer

The viewer is a window onto a Thematic file. It shows the same notes as a tree of boxes, a report, a flowchart, a list of sources and a timeline of every change. You can move the boxes around with your mouse, and each move is quietly written down as one more note.

The viewer is one HTML page, `thematic/viewer.html`. You can reorganise the tag tree by dragging, recode evidence, filter by variables and trace any judgement back to who made it. This guide walks through each view with the demo file and explains what each edit writes to the file.

## Open a file

Start a web server in the repository folder and open the viewer.

```sh
python3 -m http.server 4290 --bind 127.0.0.1
```

Go to `http://localhost:4290/thematic/viewer.html`. You can choose a file, drop one onto the page or open the demo. A zip that holds a `.thematic.jsonl` opens the same way, read inside the browser. Adding `?src=` with a path opens a file directly, as in `viewer.html?src=examples/home-cooks.thematic.jsonl`, and that form also lets the viewer show images and PDFs that sit beside the file. Opening `viewer.html` straight from your disk works too, but the viewer then cannot reach the files a source points to.

Opening a study does not upload it or call a model. The viewer keeps preferences in the browser, such as your theme, your name and which branches are open. It can fetch fonts or source links, and a separately started pipeline may send the material it reads to the model provider.

## Start a new study

> **In plain words.** Write what you want to look into and save it for a helper to pick up later.

**New** is the first item in the menu. The page holds two lines and one button. The first line is the topic, what the study is about. The second holds the questions, one a line. Either may stay empty. **Queue study** puts the study in a queue: with the local server (`thematic/server.py`) it becomes a file in `data/queue/`, and without one it is kept in this browser. Queuing by itself does not run anything. With the local server running, give the request shown on the page to your agent, such as Codex or Claude, to work from the queue. What you type is kept as you type it, so leaving the page loses nothing.

## Tree

> **In plain words.** The tree is a set of boxes inside boxes. Each box shows how many pieces of evidence are inside it, including the boxes within it.

The tree view is the codebook. When the study states what it asks (the project's `question` and `questions`), a branch called **Questions** comes first, with each question numbered under it and sub-questions under those, so you read what the study asks before what it found. Nothing is placed on a question. Below it, each row is a tag with two numbers, the excerpts placed on it or on any tag below it, and the number of sources those excerpts come from. The bar beside each row compares its count with the largest top-level branch.

```demo tree
The demo's tag tree. Click a tag to open it, or its chevron to fold it open in place.
```

Clicking a tag opens it in place of the tree. Its name moves up into the heading, and below it come its definition, its numbers, the tags inside it, how its evidence compares with the whole study on each variable, its links and notes, its excerpts and who made it. Clicking an excerpt opens its quote, where it is in the source, and its tags just below it. The path above the heading leads back up, as do **Escape** and the browser's back button, and the address keeps the open tag so a link to it works. Clicking the chevron instead folds a tag open in place without leaving the tree. The button above the tree opens every branch, or closes them all when any is open.

Drag a tag onto another tag to put it inside. Drop it near the top or bottom edge of a row to place it before or after that row instead. Hold **Alt** while dropping to merge the dragged tag into the target, which moves its excerpts and child tags across and retires it. To change a tag, open it and click the pencil beside its name, or press **E** or **F2**. The pencil beside each row in the tree does the same. While editing, the name and the definition are text you type over where they stand, and **Move** and **Remove** appear. **Enter**, or the check that replaces the pencil, saves the change as one line. **Escape** leaves without writing anything, and **⌘Z** takes back a saved change. A tag with nothing in it yet says so once, with a button to add a tag inside, rather than showing empty sections. The arrow keys move through the tree and open or close branches, and **Enter** opens the tag.

Under the tags, the tree has a branch called **Variables**. It holds the file's variables, the things measured or counted rather than judged, such as a video's likes or the type of a piece of advice. They are grouped by what they describe (each source, each excerpt) and then by each variable's own `group`. Each row shows a small picture of how the values spread and how many records have a value. Open a variable to see the plots that suit its kind:

- **Numbers, counts and durations** show a picture of their values on one axis (on a log scale when the variable asks for one), and one line per branch on the same axis, so branches can be compared at a glance.
- **Dates** show the same, as a timeline.
- **Categories** show each value with its count, and one line per branch with that branch's mix of values. Clicking a value filters every view by it, and clicking a branch opens it.

The picture follows the amount of data, because a chart built for hundreds of values misleads when there are two. Up to 12 values, each record is its own dot, named when you point at it, and when there are few they are labelled with their values. Up to 60, the dots are stacked so each record can still be counted. Only beyond that is the picture a histogram. Summaries follow the same rule. Below five values the values themselves are listed instead of a median or a middle half, and a range appears from three values. A branch with fewer than five values shows its values as dots rather than a median. Categories with only a handful of records show one dot per record instead of bars. The small picture beside each variable's name follows the same rule.

Records that pass the active filters are drawn strongly and the rest faintly. Variables still have their cards under **Filters**, which is where ranges are set.

Every one of these actions adds a line to the file, with your name as the agent and `base` set to the version you changed. The sidebar counts the unsaved lines, **⌘Z** takes back the last one, and **⌘S** saves.

## Details

> **In plain words.** Click anything and it opens right where it is. A tag opens as its own page. Anything else unfolds under the place you clicked it.

Nothing opens in a separate panel. In every view, clicking a tag opens its page, as in the tree, with its name moving up into the heading. That includes a tag's dot in the outline, a box or column heading in the flow, and a tag chip anywhere. Clicking anything else opens it in place, under where it was clicked:
- An excerpt shows its quote, the evidence at the cited place in the source, and its tags.
- A source's title in **Sources** shows its file, its fingerprint and its variables.
- A line in **History** shows the record it wrote, with any conflict and a **Keep this** button under each version.
- An arrow in the flow opens under the chart.

A second click or **Escape** closes it again. A link to the viewer with `sel=` and a record's id opens that record the same way.

**Where this came from** answers who made the record and from what. It names the agent, with the model, its settings and the prompt file and fingerprint for a model. It lists the inputs, each of which you can open, and every earlier version of the record with who changed which fields and why.

Words on screen are plain, and anything abstract explains itself when you point at it. Pointing at who made something, such as **Tree revision**, says what that step did. Its description comes from the agent's `about` in the file, or is worked out from what the agent is. Variable kinds, record types in History, a placement's fit, the engine columns and the Live steps explain themselves the same way.

## Outline

> **In plain words.** The tree is the box of sorted notes. The outline is the essay written from them: it answers the study's questions, and you can open any sentence to see the notes and the exact words it rests on.

When the file holds a report (the `report` records the pipeline's `write` stage adds), Outline shows it in two ways.

- **Narrative** reads like a paper: a heading for each part, the question it answers under it, and paragraphs. A sentence that rests on evidence has a small number beside it, the count of what it cites. Click the sentence and its evidence opens under the paragraph: the tags it summarises, with their counts, and each excerpt with its exact words and source. Sentences that interpret or name a limit are set in a quieter ink.
- **Outline** is the same report as a tree you unfold: section, paragraph, sentence, then the cited tags and excerpts. Under an excerpt, **Where it sits** shows the source's own lines around the quote, with the quoted lines marked, so you can see the words were not taken out of context.
- **Codebook** is the tag tree written out as a document, each tag a heading with its counts, definition and excerpts. It is what Outline shows for a file without a report. **Print** makes a paper copy, and **Markdown** downloads it.

## Flow

> **In plain words.** The flow view draws the themes as boxes with arrows between them, so you can see which idea leads to which.

The flow view draws the tags at one level as a flowchart, with `link` records as arrows. In **Lanes**, each top-level tag becomes a column and its children are stacked inside it, which keeps a large codebook readable. **Layered** arranges tags left to right along the direction of the links instead.

```demo flow
The demo's themes and the two links a person drew between them. Click a box to open its tag, or an arrow to see the link under the chart.
```

When a file has no links, **Shared sources** draws an edge between two tags whenever the same sources contain evidence for both, thicker for more shared sources. Shared sources show what comes up together, not that one leads to the other. Drag the boxes to arrange them, and the arrangement is saved as a `view` record. Under the chart, a short paragraph says what the current settings show: what each box is and what its number counts, what the arrows or lines mean, and which boxes stand apart. The view fits all the boxes again whenever the set of boxes or the window size changes.

## Sources and History

These two views look at the file from the other side, by where the evidence came from and by when each line was written. The sources view lists every source with its excerpts in order and the tags each excerpt carries. The history view lists every line of the file, newest first. Click a line to see its record under it. Filter it by agent to see one coder's or one model's work, or choose **conflicts** to see edits that clashed. While a pipeline run is going, History opens with **Running now**: the run's answers as they arrive, newest first. Each new piece of advice comes with the words it was taken from and its video, each placement with the tag it went to, and each tag with its definition. The list grows in place, so you can scroll and read it while it fills.

## Adding something new

> **In plain words.** Adding a tag asks one question at a time, on a quiet full screen, like the first screens of a new phone.

Adding a tag (the plus above the tree, beside a tag, or under **Inside it** on a tag's page) or saving filters as a view opens a full screen with one question in the middle. A new tag asks for three things in turn. First its name. Then what belongs in it, as one sentence, which can be left for later. Then where it goes, picked from a list you can type to narrow, starting on the tag you added it from. **Enter** goes on, **Shift+Enter** starts a new line in a longer answer, the arrow at the top left goes back, and **Escape** leaves without writing anything. Nothing is added to the file until the last step, and the new tag then opens on its own page.

## Live

The Live tab uses the study's own words from the project's `terms`: in the comedy study the first two steps are **Videos** and **Pieces of advice**, in an interview study they might be **Interviews** and **Quotes**. Dots are coloured by the first category of excerpts the file declares with a handful of values (in the examples below, the type of advice), and the caption under each scene names the prompt of the agent that made what it shows, read from the file's `agent` records. Only runs of the open file's study are shown. The rest of this section uses the comedy study's words.

> **In plain words.** The Live tab is one moving picture of the whole pipeline. Every piece of advice is a dot, and you watch the dots come out of the videos, find their place in the tree and settle into the file.

The steps are named in a rail on the left, and scrolling moves from one scene to the next. **Videos** shows one tile per video. **Advice** shows every piece of advice as a dot coloured by its kind, with a red ring where the quote was not found in the transcript. **Tree** shows the tag tree tilted in 2.5D, and you can drag it to turn it. In **Placed** the dots fly to the tags they were placed on, with loose fits hollow and the advice that fits nowhere gathered at the side. **Fit** sorts the dots into one row per branch, so you can see where the tree fits well. **Links** draws the arrows between branches, and **File** settles every dot into the file. Point at any dot to see the advice, its quote and its tag.

```demo live
The invented demo in the Live tab. Scroll inside it to move from scene to scene, and drag the tree to turn it.
```

Each scene makes one point, worked out from the file, such as how many videos teach something, how many quotes were found word for word, or which branch gathers most of the advice. Only quotes that were checked count, so a quote nobody has checked yet is never shown as not found. The last scene, **Overview**, shows where the study stands: the key numbers, the method the study follows with the stage at work lit, the latest runs and every piece of advice gathered into a waffle by branch.

Beside the dots, **Pieces of advice** lists every entry in words, newest first: what the model called it, the words it was taken from and the video. The list scrolls, so it holds the whole history, and a new entry slides in at the top. Before a tree exists, **Tree**, **Placed** and **Overview** show the same list in the room the tree will take.

While a step runs, the page goes back to the top and then to the step at work, and each entry is shown being read. A run of the whole method moves the page to each stage as it begins: to the advice while videos are read, to the tree when the first tree is built, to **Placed** while the tree fills, to **Fit** during the revision and to **Links** at the end. Scrolling yourself stops the page from following. The transcript lies on a tilted page at the left of the stage, and a reader crawls down it line by line. Each passage the model picked lifts off the page and flies to its place in the picture. When advice is being placed, each piece lifts off its batch and lands on its tag, which shows "+1" and its name. The model answers a whole task at once, so its picks are played back at a readable pace, faster when several answers are waiting. If you have scrolled to another scene, new entries wait, and a note in the strip at the top takes you to them. The tile in that strip also replays the latest run of the scene's step from its log without calling the model again.

Pointing near a dot, tag or video picks the nearest one within a short distance, rings it and shows its details, so small dots are easy to reach. Dragging turns the tree only after the pointer has moved a little, so a click never turns it by accident. The chevron at the top of the rail folds the steps to their icons, and the viewer remembers it.

### How much each picture shows

> **In plain words.** A big study has too many dots and names to show all at once. The picture shows the most important ones and counts the rest, and you can ask for more.

The three bars at the top right of the stage set the detail. On **Auto**, the default, marked with an A, the viewer chooses from the room the stage has and the amount of data. A small window or a large file gets less detail and a large window gets more. Click the bars to step through Less, Balanced, More and back to Auto. Detail sets how many branches are named, how many rows the tally and the ladder list, and how many dots are drawn one by one. Nothing is dropped: smaller branches are summed into one row, and dots that are not drawn gather behind a **+N** dot that opens to show them all and closes again. A large or deep tree is drawn with as many tags as the detail allows: about 40 at Less, 90 at Balanced, and all of them at More. The branches holding the most evidence are opened first. A branch left closed is drawn as one ringed dot, which says how many tags it holds when you point at it and opens when you click it. Evidence on a hidden tag sits on the dot that holds it, and arrows to hidden tags start or end there. Room around the circle is shared by how much each branch holds, so empty tags do not crowd the rim. A zoomed-in branch follows the same rule, so a tree of any depth stays readable one level at a time. When a video or a branch has little in it, its sub-step centres what there is: a video with nothing taken from it yet shows itself, with how far it has got (found, text ready, read, placed).

### Going deeper

> **In plain words.** Every picture is a summary. Click anything in it to see what it is made of, then go back the way you came.

The Live tab follows the rule overview first, then zoom and filter, then details on demand. Clicking a thing opens it as a sub-step of the scene you are on. In **Placed** (step 4), clicking a branch opens step 4.1: that branch alone as a small tree, with what is inside it and its advice listed beside it. Clicking a tag inside it opens step 4.2, and clicking one piece of advice opens it with its quote, the video it came from, its tag path, and the other pieces with the same tag ringed around it. Clicking one of those moves to it at the same depth. Video tiles open the advice taken from that video. Tally rows, ladder rows and the Overview's branch names open their branch the same way. Every number on the Overview is a way in. The cards, the bars and the latest runs take you to the scene that shows what they count. The newest entry opens that piece of advice.

A breadcrumb at the top left (for example 4 Placed › 4.1 Shape a joke › 4.2 Callbacks) shows where you are, and each step in it takes you back there. **Escape** goes back one step. Scrolling to another scene leaves the sub-step first and then moves to that scene.

### Moving between views

Every view, whether a scene or a sub-step, draws the same dots with the same identities, so going from any view to any other is one continuous movement of the same objects. Nothing jumps or fades in from nowhere. Each kind of change follows the same plan:

| From → to | What moves | Words |
| --- | --- | --- |
| Scene → next scene (4 → 5) | Every dot travels from its place in one picture to its place in the next. | The old words leave and the new ones rise into place. |
| Scene → distant scene (2 → 7, by the rail) | The page scrolls through the scenes between, and the dots turn towards each in passing without stopping, so the path shows what lies between. | As above, once the page settles. |
| Scene → sub-step (4 → 4.1) | The dots of the opened thing gather into its view. The rest fold up into the breadcrumb, where the way back is. | The panel enters from the right once the dots are moving. |
| Sub-step → deeper (4.1 → 4.2) | The same: what is opened grows, what is left folds into the breadcrumb. | From the right. |
| Sub-step → sibling (4.2 → another 4.2) | The ring turns: the new piece moves to the centre and the old one joins the ring. The depth stays the same. | The panel changes in place. |
| Sub-step → back up (4.2 → 4.1 or 4) | The folded dots come back out of the breadcrumb to where they were. | From the left. |
| Sub-step → another scene (4.2 → 3 or 7) | First back to the scene (4.2 → 4), then on to the other scene. You leave the way you came. | From the left, then as a scene change. |
| Sub-step → another scene's sub-step (4.2 → 7.1) | Back to 4, across to 7, then down to 7.1, each leg short. | Left, then scene, then right. |
| Detail level or a +N dot | The dots that join or leave move to or from the +N dot. | The tally and labels redraw. |
| New entry during any view | The entry lands where it belongs in the current view. If it is not shown there, it waits behind the note in the top strip. | Unchanged. |

With reduced motion turned on in the system settings, the same changes happen without movement.

### Done and still to do

Progress comes from the file itself (see Progress in the specification): a source with `read` has been read, one with text is waiting to be read, and one with neither has only been found. In the first scene, sources still to come are pale tiles: dashed when their text is ready, dotted when they have no text yet. The caption counts them. **Overview** shows bars for what has been read and placed, with what is left. It also shows the newest entry: the one that just landed while a run is being watched, marked as processing, or otherwise the newest excerpt in the file, with how long ago it arrived.

## Run, watch and steer from the viewer

> **In plain words.** With the small server running, the picture is also the control. You hold a step to run it, click it to pause, hold it to stop, and type to tell it something.

Start the server from the repository folder and open the viewer from the address it prints.

```sh
python3 thematic/server.py
```

The server listens on this computer only, and it starts nothing but the engines, the pipeline steps and the conformance test. In the Live rail, press and hold a step to run it again for the open file. Holding **Overview** runs the study's whole method, stage by stage, with as many calls at once as the method allows. A running step shows a ring that fills as its tasks finish. Click the ring to pause the step and click it again to resume. Press and hold the ring to stop it. The first stop lets running tasks finish and skips the rest, and holding again ends it at once. Text typed into the line under the caption is written into the run's log at the moment you sent it.

**Settings** › **Engines** lists the three engines, and clicking one chooses it. The list fits the room it has: a table with headings when there is space, icons for the headings when there is less, and one line per engine with an icon beside each number when there is little. Pointing at a number or icon says what it counts. Each engine checks the open file by itself, so you can see at once whether they agree. Holding the Rust engine rebuilds it, and holding the row of dots under the engines runs the conformance test again. Jobs started from the viewer are listed with what they print. Their dot is the control: click it to pause or resume, and hold it to stop.

## Filters

Filters work like a sieve laid over every view at once. **Filters** opens a card for each variable, a slider over a histogram for numbers and dates or chips for categories. Filters apply to every view at the same time. The [guide to variables](variables.md) explains the cards.

## Themes and accessibility

**Settings** has its own pages. **Appearance** offers eighteen themes, from Matte Black to Terminal, Blueprint and Lab Notebook, and the choice is shared with the documentation. Many themes have palettes, colour families shown as circles above the themes, and each theme loads the fonts it needs only when it is chosen. **You** sets the name your edits are signed with, and **About** describes the open file. You can move through the tree, open branches, rename and remove tags with the keyboard. Moving tags and recoding excerpts still need a pointer, because they are done by dragging. The page follows your system's reduced-motion setting.
