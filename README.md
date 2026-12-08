# Agentic Thematic Analysis

Imagine a notebook where you never rub anything out. You write down what you noticed, where you found it, and who wrote the note. If you change your mind, you add another line. The notebook keeps your current analysis and the path you took to get there.

This repository includes a file format called **Thematic**, an interactive viewer, three readers, and a pipeline that can code prepared sources with a model. Each coding decision can be traced to an excerpt and to the person or model that made it.

## Try it

[Open the live viewer on GitHub Pages](https://prajwalsouza.github.io/agentic-thematic-analysis/). It runs in your browser and includes both demos.

1. Download or clone this repository. Open `thematic/viewer.html` in a browser.
2. Choose **Open the demo** to see how invented home cooks learn. Choose **Recipe studies** to see a public summary of the chicken biryani and lasagne analyses. Both open without a model or server.
3. Try the **Tree** to see the tags, **Sources** to see where evidence came from, or **Report** for the recipe findings. Drop another `.thematic.jsonl` file or a ZIP that contains one to open your own study.

```demo tree
The fictional home-cooks study. Select a tag to see its evidence and history.
```

The [Home Cooks file](thematic/examples/home-cooks.thematic.jsonl) is invented. The [recipe studies file](thematic/examples/recipe-results/recipe-studies-summary.thematic.jsonl) uses aggregate findings from 49 biryani recipes and 52 lasagne recipes. It includes limits of the sample and checks, without copying recipes or source excerpts. For an import sample, see the [classroom package](thematic/examples/package-demo/).

To see local PDFs and images from the Home Cooks study, serve the repository on your computer. Run this from the repository folder and open `http://localhost:4290/thematic/viewer.html`.

```sh
python3 -m http.server 4290 --bind 127.0.0.1
```

## Start from raw sources

Put documents into a folder called `sources/`. An optional `sources.csv` can describe each file. The importer accepts a folder or ZIP and produces a `study.thematic.jsonl` file containing the sources and their metadata. Try it on a copy of the classroom package:

```sh
work=$(mktemp -d)
cp -R thematic/examples/package-demo "$work/classroom"
rm "$work/classroom/study.thematic.jsonl"
python3 thematic/importer.py "$work/classroom" --yes
python3 thematic/thematic.py check "$work/classroom/study.thematic.jsonl"
```

Drop the resulting file into the viewer. You should see three source documents but no coded themes. **Opening or importing a study does not run model coding.** To have a model read prepared sources, use the [pipeline guide](docs/guides/models.md). With `thematic/server.py` running locally, the viewer can queue a new study for an agent or steer an existing pipeline run. Queuing alone does not start a run.

Opening or editing a file in the viewer does not upload the file. Separately running a remote model can send source text to its provider. Keep private material and unlicensed source excerpts in your local `data/` folder, which Git ignores.

## Read and build

- [Getting started](docs/getting-started.md), [viewer guide](docs/guides/viewer.md) and [Thematic 0.1 specification](spec/thematic-0.1.md).
- [Thematic Engine](docs/guides/tools.md): Python, JavaScript and Rust readers that validate files and reconstruct the analysis from its history.
- [Pipeline](docs/guides/models.md): prepare transcripts, code each source independently, build the tag tree and audit the run.

```sh
python3 thematic/viewer/build.py
python3 scripts/check_docs.py
cargo build --locked --release --manifest-path thematic/rust/Cargo.toml
python3 tests/conformance.py
```

To build the documentation site, install Python-Markdown (`python3 -m pip install markdown`) into a virtual environment and run `python3 scripts/docs_site.py` from that environment. Serve `.local/docs-site` on a loopback address to read it.

The format is a draft and still subject to change. Some controls need the local server and a configured command-line model. The viewer’s icons come from [Font Awesome Free 6.5.2 by Fonticons, Inc.](https://fontawesome.com/license/free), licensed CC BY 4.0 for icons.
