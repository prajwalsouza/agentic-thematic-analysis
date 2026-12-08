#!/usr/bin/env python3
"""Build the documentation website into .local/docs-site from the Markdown in README.md, docs/ and spec/.

The site follows the house style: a floating sidebar with an icon per page that collapses to icons (the chevron or the
[ key), and Settings with its own pages (Appearance, Reading, About). Pages are written to read like an explainer.

- ```demo FORM``` blocks become the real viewer, embedded at that place and running on the demo file.
- ```json``` blocks of Thematic records become record cards: the type and id on top, each field with its meaning on hover,
  and a switch to the raw line. When a block changes a record shown earlier on the page, a card under it shows what the
  record reads as after the change, so the merge rule is visible.
- Other code is coloured by language, and shell blocks look like a terminal.
- The first paragraph after the title is a lede. A blockquote that starts with **In plain words.** is a callout.

Links between Markdown pages become links between HTML pages; links to repository files become plain text, because
the site does not serve the repository. Follow docs/documentation-writing.md when editing the pages themselves.

Usage: .venv/bin/python scripts/docs_site.py     then: python3 -m http.server 4290 --bind 127.0.0.1 --directory .local/docs-site
"""
import html
import json
import re
import shutil
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".local" / "docs-site"
VIEWER = ROOT / "thematic" / "viewer"

# (source, output, sidebar group, sidebar label, icon)
PAGES = [
    ("README.md", "index.html", "Start", "Overview", "house"),
    ("docs/getting-started.md", "getting-started.html", "Start", "Your first Thematic file", "rocket"),
    ("docs/guides/records.md", "guides/records.html", "Guides", "Write a Thematic file", "pen-to-square"),
    ("docs/guides/variables.md", "guides/variables.html", "Guides", "Describe variables", "sliders"),
    ("docs/guides/locators.md", "guides/locators.html", "Guides", "Point to the evidence", "crosshairs"),
    ("docs/guides/viewer.md", "guides/viewer.html", "Guides", "Explore and edit", "eye"),
    ("docs/guides/collaboration.md", "guides/collaboration.html", "Guides", "Work together", "users"),
    ("docs/guides/models.md", "guides/models.html", "Guides", "Code with a model", "robot"),
    ("docs/guides/tools.md", "guides/tools.html", "Guides", "Check, merge, compact", "terminal"),
    ("spec/thematic-0.1.md", "spec.html", "Reference", "Specification 0.1", "book"),
    ("docs/comparison.md", "comparison.html", "Reference", "Comparison", "scale-balanced"),
    ("docs/documentation-writing.md", "documentation-writing.html", "Contributing", "Writing standard", "feather"),
]
OUT_OF = {(ROOT / src).resolve(): out for src, out, *_ in PAGES}
THEME_SET = json.loads((VIEWER / "themes.json").read_text())  # one list for the viewer and the docs
THEMES = [(t["id"], t["name"], t["mode"], t["about"]) for t in THEME_SET["themes"]]
LIGHT = ", ".join(f'[data-theme="{t[0]}"]' for t in THEMES if t[2] == "light")

ICONS = {}
for f in sorted((VIEWER / "icons").glob("*.svg")):
    s = f.read_text()
    ICONS[f.stem] = (re.search(r'viewBox="([^"]+)"', s).group(1), " ".join(re.findall(r'\sd="([^"]+)"', s)))


def icon(name):
    vb, d = ICONS[name]
    return f'<svg viewBox="{vb}" aria-hidden="true"><path d="{d}"/></svg>'


MARK = ('<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" '
        'stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="18" r="2.4" fill="var(--accent)"/></svg>')

# What each field means, shown when a reader points at it in a record card.
FIELDS = {
    "type": "What kind of record this line is.", "id": "The record's name. Lines with the same id describe the same record.",
    "by": "The agent who wrote this line: a person, a model or a tool.", "at": "When the line was written, with its offset from UTC.",
    "inputs": "The ids this line was made from. This is the provenance trail.", "why": "One sentence on why this line exists.",
    "status": "retired removes a record from views without deleting it. null brings it back.",
    "base": "The revision of the line the editor had seen. Two edits on the same base are a conflict.",
    "resolves": "The two revisions this line settles, after a conflict.",
    "thematic": "The version of the format.", "name": "A human name.", "question": "The research question.",
    "levels": "Names for the depths of the tag tree, or the ordered levels of a variable.",
    "kind": "The kind of agent, source or variable.", "model": "The model that ran.", "effort": "The model's reasoning setting.",
    "tool": "The program that ran the model.", "prompt": "The prompt file and its SHA-256 fingerprint.",
    "title": "A readable title.", "url": "Where the source lives on the web.", "date": "The source's own date.",
    "file": "A fingerprint of the exact file read: path, SHA-256, size and type.",
    "source": "The source this excerpt comes from.", "loc": "Where in the source the evidence is: a locator.",
    "quote": "The exact words, as they appear in the source.", "check": "Whether a tool found the quote in the source.",
    "say": "The observation in plain words.", "label": "The tag's name as people read it.",
    "parent": "The tag this one sits inside. No parent means the top of the tree.", "order": "Position among its siblings.",
    "def": "The rule for what belongs under this tag.", "excerpt": "The excerpt being placed.", "code": "The tag it is placed on.",
    "fit": "How well the excerpt fits the tag.", "primary": "Whether this is the excerpt's main tag.",
    "of": "Which records the variable describes.", "key": "Where the value lives on those records.",
    "unit": "The unit of measurement.", "scale": "log draws the histogram on a log scale.", "min": "The smallest allowed value.",
    "max": "The largest allowed value.", "precision": "How many decimals to show.", "bins": "How many histogram bars.",
    "missing": "Values that mean the answer is missing.", "about": "What the variable means.",
    "from": "Where the link starts.", "to": "Where the link ends.", "rel": "How the two things are related.",
    "on": "The record this note is attached to.", "text": "The note itself.", "filter": "The saved filter settings.",
    "attrs": "Facts about the record, described by param records.", "retrieved": "When a web page was read.",
}
TYPE_HUE = {"project": 1, "agent": 6, "source": 2, "excerpt": 3, "code": 1, "assign": 5, "link": 7, "note": 8, "param": 4, "view": 2}
ID_RE = r"^(c|x|s|a|p|v|l|n|human|model|tool):\S+$"


def tok(cls, text):
    return f'<span class="{cls}">{html.escape(text)}</span>'


def hl_json(text):
    out, pos = [], 0
    for m in re.finditer(r'("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}\[\],:])', text):
        out.append(html.escape(text[pos:m.start()]))
        if m.group(1):
            out.append(tok("k" if m.group(2) else "s", m.group(1)) + (html.escape(m.group(2)) if m.group(2) else ""))
        elif m.group(3):
            out.append(tok("n", m.group(3)))
        elif m.group(4):
            out.append(tok("b", m.group(4)))
        else:
            out.append(tok("p", m.group(5)))
        pos = m.end()
    return "".join(out) + html.escape(text[pos:])


def hl_sh(text):
    lines = []
    for line in text.split("\n"):
        if line.lstrip().startswith("#"):
            lines.append(tok("c", line))
            continue
        parts, first = [], True
        for m in re.finditer(r"(\s+)|(\"[^\"]*\"|'[^']*')|(--?[\w-]+=?)|(\S+)", line):
            if m.group(1):
                parts.append(m.group(1))
                continue
            word = m.group(0)
            if m.group(2):
                parts.append(tok("s", word))
            elif word in ("|", "&&", ">", "\\"):
                parts.append(tok("p", word))
                first = word in ("|", "&&")
                continue
            elif m.group(3) and not first:
                parts.append(tok("f", word))
            elif first:
                parts.append(tok("cmd", word))
            else:
                parts.append(html.escape(word))
            first = False
        lines.append("".join(parts))
    return "\n".join(lines)


def value_html(v):
    if isinstance(v, str):
        return f'<span class="idchip">{html.escape(v)}</span>' if re.match(ID_RE, v) else tok("s", v)
    if v is None:
        return tok("b", "null")
    if isinstance(v, bool):
        return tok("b", str(v).lower())
    if isinstance(v, (int, float)):
        return tok("n", json.dumps(v))
    if isinstance(v, list) and v and all(isinstance(x, str) and re.match(ID_RE, x) for x in v):
        return " ".join(f'<span class="idchip">{html.escape(x)}</span>' for x in v)
    return f'<code class="inl">{hl_json(json.dumps(v, ensure_ascii=False))}</code>'


def card(rec, raw, note=""):
    t = rec.get("type", "")
    rows = "".join(
        (f'<dt tabindex="0" data-tip="{html.escape(FIELDS[k])}">' if k in FIELDS else "<dt>") + f"{html.escape(k)}</dt><dd>{value_html(v)}</dd>"
        for k, v in rec.items() if k not in ("type", "id", "by", "at"))
    who = " · ".join(html.escape(str(x)) for x in (rec.get("by"), (rec.get("at") or "").replace("T", " ")[:16]) if x)
    return (f'<div class="rec" style="--hue: var(--h{TYPE_HUE.get(t, 6)})">'
            f'<div class="rh"><span class="rt">{html.escape(t)}</span><span class="rid">{html.escape(str(rec.get("id", "")))}</span>'
            f'{f"<span class=rnote>{note}</span>" if note else ""}</div>'
            f'{f"<dl>{rows}</dl>" if rows else ""}<div class="rby">{icon("user")}<span>{who}</span></div>'
            f'<pre class="rawline"><code>{hl_json(raw)}</code></pre></div>')


def merge(state, rec):
    cur = dict(state.get(rec["id"], {}))
    for k, v in rec.items():
        if k in ("base", "why", "resolves"):
            continue
        if v is None:
            cur.pop(k, None)
        else:
            cur[k] = v
    return cur


def json_block(text, state):
    lines = [l for l in text.strip().split("\n") if l.strip()]
    recs = []
    for l in lines:
        try:
            r = json.loads(l)
        except json.JSONDecodeError:
            return None
        if not isinstance(r, dict) or "type" not in r:
            return None
        recs.append((r, l))
    cards, after = [], []
    for r, l in recs:
        changed = r.get("id") in state
        cards.append(card(r, l, "a change" if changed else ""))
        if r.get("id"):
            state[r["id"]] = merge(state, r)
            if changed:
                after.append(r["id"])
    raw = html.escape("\n".join(lines))
    merged = "".join(card(state[i], json.dumps(state[i], ensure_ascii=False), "reads as") for i in dict.fromkeys(after))
    tools = (f'<div class="cbar"><span class="cl">{icon("file-lines")}{len(recs)} line{"s" if len(recs) > 1 else ""} · .thematic.jsonl</span>'
             f'<span class="grow"></span><button class="seg" data-show="cards" aria-pressed="true">Cards</button>'
             f'<button class="seg" data-show="raw" aria-pressed="false">JSON</button><button class="copy" data-copy>Copy</button></div>')
    after_html = (f'<div class="after"><div class="al">{icon("layer-group")}Later lines win field by field, so the record now reads as</div>{merged}</div>'
                  if merged else "")
    return f'<figure class="code recs" data-raw="{raw}">{tools}<div class="cards">{"".join(cards)}</div>{after_html}</figure>'


def code_blocks(body, state):
    def repl(m):
        lang, text = (m.group(1) or ""), html.unescape(m.group(2))
        if lang == "json":
            block = json_block(text, state)
            if block:
                return block
            inner = hl_json(text.rstrip("\n"))
        elif lang in ("sh", "bash", "shell"):
            return (f'<figure class="code term" data-raw="{html.escape(text.rstrip())}"><div class="cbar"><span class="cl">{icon("terminal")}Terminal</span>'
                    f'<span class="grow"></span><button class="copy" data-copy>Copy</button></div><pre><code>{hl_sh(text.rstrip(chr(10)))}</code></pre></figure>')
        else:
            inner = html.escape(text.rstrip("\n"))
        label = {"json": "JSON", "": "Text", "text": "Text"}.get(lang, lang)
        return (f'<figure class="code" data-raw="{html.escape(text.rstrip())}"><div class="cbar"><span class="cl">{icon("file-lines")}{html.escape(label)}</span>'
                f'<span class="grow"></span><button class="copy" data-copy>Copy</button></div><pre><code>{inner}</code></pre></figure>')
    return re.sub(r'<pre><code(?: class="language-([\w-]+)")?>(.*?)</code></pre>', repl, body, flags=re.S)


def demo_block(form, caption, depth):
    up = "../" * depth
    q, route = "src=examples/home-cooks.thematic.jsonl&embed=1", "tree"
    if form.startswith("excerpt:"):
        q += "&sel=" + form.split(":", 1)[1].replace("#", "%23")
    elif form == "history:conflicts":
        q, route = q + "&hist=conflicts", "history"
    else:
        route, _, extra = form.partition("?")
        if extra:
            q += "&" + extra
    src = f"{up}viewer.html?{q}#/{route}"
    return (f'<figure class="demo"><div class="dbar"><span class="cl">{icon("eye")}Live viewer · the demo file</span><span class="grow"></span>'
            f'<a href="{html.escape(src.replace("&embed=1", ""))}" target="_blank" rel="noopener">{icon("arrow-up-right-from-square")}Open full size</a></div>'
            f'<div class="frame"><div class="ph" aria-hidden="true"><span class="sk" style="width:40%"></span><span class="sk" style="width:62%"></span>'
            f'<span class="sk" style="width:52%"></span><span class="sk" style="width:30%"></span></div>'
            f'<iframe src="{html.escape(src)}" title="{html.escape(caption)}" loading="lazy" onload="this.parentElement.classList.add(\'ready\')"></iframe></div>'
            f'<figcaption>{html.escape(caption)}</figcaption></figure>')


def convert(src_path, depth):
    text = src_path.read_text(encoding="utf-8")
    demos = []

    def keep(m):
        demos.append(demo_block(m.group(1).strip(), " ".join(m.group(2).split()), depth))
        return f"\n\nDEMO{len(demos) - 1}PLACEHOLDER\n\n"
    text = re.sub(r"```demo ([^\n]*)\n(.*?)```", keep, text, flags=re.S)
    md = markdown.Markdown(extensions=["tables", "fenced_code", "toc", "sane_lists"], extension_configs={"toc": {"permalink": False}})
    body = md.convert(text)
    for i, d in enumerate(demos):
        body = body.replace(f"<p>DEMO{i}PLACEHOLDER</p>", d)

    def link(m):
        href, label = m.group(1), m.group(2)
        if re.match(r"^(https?:|mailto:|#)", href):
            return m.group(0)
        path, _, frag = href.partition("#")
        target = (src_path.parent / html.unescape(path)).resolve()
        if target in OUT_OF:
            return f'<a href="{"../" * depth}{OUT_OF[target]}{"#" + frag if frag else ""}">{label}</a>'
        return f'<span class="ref">{label}</span>'  # a repository file the site does not serve
    body = re.sub(r'<a href="([^"]+)">(.*?)</a>', link, body)
    body = re.sub(r'<a href="(https?:[^"]+)">', r'<a href="\1" target="_blank" rel="noopener">', body)
    body = code_blocks(body, {})
    # the first paragraph after the title is the lede; "In plain words." blockquotes are callouts
    body = re.sub(r"(</h1>\s*)<p>", r'\1<p class="lede">', body, count=1)
    body = re.sub(r"<blockquote>\s*<p><strong>In plain words\.?</strong>\s*",
                  lambda m: f'<blockquote class="plain"><div class="pl">{icon("circle-info")}In plain words</div><p>', body)
    # wrap tables so wide ones scroll inside their own box
    body = body.replace("<table>", '<div class="tablewrap"><table>').replace("</table>", "</table></div>")
    return body


TEMPLATE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Thematic</title><link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&family=Nunito:wght@400;600;700&family=Literata:opsz,wght@7..72,400;7..72,500;7..72,600&display=swap" rel="stylesheet">
<script>try{{document.documentElement.dataset.theme=localStorage.getItem("thematic.theme")||"matte";document.documentElement.dataset.records=localStorage.getItem("thematic.docs.records")||"cards";if(localStorage.getItem("thematic.docs.side")==="shut")document.documentElement.classList.add("shut")}}catch(e){{document.documentElement.dataset.theme="matte";document.documentElement.dataset.records="cards"}}</script>
<link rel="stylesheet" href="{up}site.css"></head>
<body>
<aside id="side" aria-label="Documentation">
  <div class="top"><a class="brand" href="{up}index.html" aria-label="Thematic documentation, overview"><span class="ic">{mark}</span><span class="label">Thematic</span></a>
  <button class="tog" id="tog" type="button"></button></div>
  <nav class="nav">{nav}</nav>
  <div class="foot"><a href="{up}settings.html#appearance" class="{set_on}" title="Settings" aria-label="Settings"><span class="ic">{gear}</span><span class="label">Settings</span></a></div>
</aside>
<main><article>{body}</article></main>
<script>{script}</script></body></html>
"""

SCRIPT = """
const root=document.documentElement, store={get(k,d){try{return localStorage.getItem("thematic."+k)??d}catch(e){return d}},set(k,v){try{localStorage.setItem("thematic."+k,v)}catch(e){}}};
const IC={left:%s,right:%s};
function setShut(s){root.classList.toggle("shut",s);store.set("docs.side",s?"shut":"open");const t=document.getElementById("tog");t.innerHTML=s?IC.right:IC.left;t.title=s?"Open the sidebar ( [ )":"Collapse the sidebar ( [ )";t.setAttribute("aria-label",t.title);t.setAttribute("aria-expanded",String(!s))}
setShut(root.classList.contains("shut"));
document.getElementById("tog").onclick=()=>setShut(!root.classList.contains("shut"));
addEventListener("keydown",e=>{if(e.key==="["&&!e.target.closest("input,textarea,select,[contenteditable]"))setShut(!root.classList.contains("shut"))});
const FONTS=%s;function loadFont(id){const q=FONTS[id];if(!q||document.getElementById("font-"+id))return;const l=document.createElement("link");l.id="font-"+id;l.rel="stylesheet";l.href="https://fonts.googleapis.com/css2?"+q+"&display=swap";document.head.append(l)}loadFont(root.dataset.theme);
function setTheme(id){root.dataset.theme=id;store.set("theme",id);loadFont(id);document.querySelectorAll("iframe").forEach(f=>{try{f.contentDocument.documentElement.dataset.theme=id}catch(e){}});sync()}
function setRecords(v){root.dataset.records=v;store.set("docs.records",v);document.querySelectorAll(".recs").forEach(f=>f.dataset.show="");sync()}
function sync(){
  document.querySelectorAll(".recs").forEach(f=>{const show=f.dataset.show||root.dataset.records;f.querySelectorAll(".seg").forEach(b=>b.setAttribute("aria-pressed",b.dataset.show===show));f.classList.toggle("raw",show==="raw")});
  document.querySelectorAll("[data-records-pick]").forEach(b=>{const on=b.dataset.recordsPick===root.dataset.records;b.classList.toggle("on",on);b.setAttribute("aria-checked",on)});
  document.querySelectorAll("[data-theme-pick]").forEach(b=>{const on=b.dataset.themePick===root.dataset.theme;b.classList.toggle("on",on);b.setAttribute("aria-checked",on)});
}
document.addEventListener("click",async e=>{
  const s=e.target.closest(".seg");if(s){s.closest(".recs").dataset.show=s.dataset.show;return sync()}
  const c=e.target.closest("[data-copy]");if(c){const raw=c.closest("[data-raw]").dataset.raw;try{await navigator.clipboard.writeText(raw);c.textContent="Copied"}catch(err){c.textContent="Select and copy"}setTimeout(()=>c.textContent="Copy",1600);return}
  const t=e.target.closest("[data-theme-pick]");if(t)return setTheme(t.dataset.themePick);
  const r=e.target.closest("[data-records-pick]");if(r)return setRecords(r.dataset.recordsPick);
});
sync();
function route(){const pages=document.querySelectorAll("[data-page]");if(!pages.length)return;let id=location.hash.slice(1)||"appearance";if(![...pages].some(p=>p.dataset.page===id))id="appearance";pages.forEach(p=>p.hidden=p.dataset.page!==id);document.querySelectorAll(".sub a").forEach(a=>a.classList.toggle("on",a.getAttribute("href")==="#"+id))}
addEventListener("hashchange",route);route();
const toc=[...document.querySelectorAll(".contents a")];if(toc.length&&"IntersectionObserver"in window){const io=new IntersectionObserver(es=>{es.forEach(en=>{if(en.isIntersecting)toc.forEach(a=>a.classList.toggle("on",a.getAttribute("href")==="#"+en.target.id))})},{rootMargin:"-10%% 0px -75%% 0px"});document.querySelectorAll("article h2[id]").forEach(h=>io.observe(h))}
""" % (json.dumps(icon("angles-left")), json.dumps(icon("angles-right")), json.dumps({t["id"]: t["fonts"] for t in THEME_SET["themes"] if t["fonts"]}))


def settings_body():
    themes = "".join(
        f'<button class="th" role="radio" aria-checked="false" data-theme-pick="{i}"><div class="prev" data-theme="{i}" aria-hidden="true">'
        f'<div class="ps"><i class="a"></i><i></i><i></i></div><div class="pm"><i class="h"></i><i></i><i style="width:70%"></i><i class="a" style="width:25%"></i></div></div>'
        f'<div class="tmeta">{icon("moon" if mode == "dark" else "sun")}<b>{n}</b><span class="chk">{icon("check")}</span></div><small>{about}</small></button>'
        for i, n, mode, about in THEMES)
    rec = {"type": "code", "id": "c:season", "label": "Season early", "parent": "c:basics", "by": "model:coder", "at": "2026-11-21T09:15:00+02:00"}
    sample = json_block(json.dumps(rec), {})
    reading = "".join(f'<button class="opt" role="radio" aria-checked="false" data-records-pick="{v}">{icon(ic)}<span><b>{t}</b><small>{d}</small></span></button>'
                      for v, ic, t, d in (("cards", "layer-group", "Cards", "Each line as a card, with what every field means."),
                                          ("raw", "file-lines", "JSON", "Each line exactly as it is stored in the file.")))
    sub = "".join(f'<a href="#{i}"><span class="ic">{icon(ic)}</span><span class="label">{t}</span></a>'
                  for i, ic, t in (("appearance", "palette", "Appearance"), ("reading", "eye", "Reading"), ("about", "circle-info", "About")))
    return f"""<div class="set"><h1><span class="t">Settings</span></h1><nav class="sub" aria-label="Settings pages">{sub}</nav>
<section class="page" data-page="appearance"><h2>{icon("palette")}<span class="t">Appearance</span></h2>
<p class="plede">{len(THEMES)} themes, one layout. Each preview is drawn in its own theme. The choice is shared with the viewer.</p>
<div class="themes" role="radiogroup" aria-label="Theme">{themes}</div></section>
<section class="page" data-page="reading" hidden><h2>{icon("eye")}<span class="t">Reading</span></h2>
<p class="plede">How lines of a Thematic file are shown in the guides. Every block can still be switched on its own.</p>
<div class="opts" role="radiogroup" aria-label="Show records as">{reading}</div>{sample}</section>
<section class="page" data-page="about" hidden><h2>{icon("circle-info")}<span class="t">About</span></h2>
<p class="plede">Thematic is a small file format for thematic analysis in which every judgement keeps its provenance.</p>
<dl class="about"><dt>Format</dt><dd>Thematic 0.1, a draft</dd><dt>Repository</dt><dd><a href="https://github.com/prajwalsouza/agentic-thematic-analysis">Agentic Thematic Analysis</a></dd><dt>Pages</dt><dd>{len(PAGES)}</dd>
<dt>Icons</dt><dd>Font Awesome Free 6.5.2 (CC BY 4.0)</dd></dl></section></div>"""


CSS = """
* { box-sizing: border-box } html, body { margin: 0 }
body { background: var(--page-texture), var(--bg); color: var(--ink); font: var(--fw-regular) 16px/1.75 var(--font); -webkit-font-smoothing: antialiased }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer }
a { color: var(--link); text-decoration: none } a:hover { color: var(--ink) }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--r-sm) }
svg { width: var(--icon); height: var(--icon); fill: currentColor; display: block; flex: none }
.label, .t { line-height: 1; text-box: trim-both cap alphabetic }
.grow { flex: 1 }
:root { --h1: hsla(255, 45%, 72%, 1); --h2: hsla(205, 45%, 66%, 1); --h3: hsla(165, 35%, 58%, 1); --h4: hsla(120, 25%, 60%, 1);
  --h5: hsla(300, 30%, 70%, 1); --h6: hsla(225, 20%, 62%, 1); --h7: hsla(185, 40%, 62%, 1); --h8: hsla(80, 20%, 58%, 1);
  --syn-key: var(--h2); --syn-str: var(--h3); --syn-num: var(--h5); --syn-lit: var(--h1); --syn-cmd: var(--accent); --syn-flag: var(--h7) }
%LIGHT% {
  --syn-key: hsla(210, 45%, 38%, 1); --syn-str: hsla(160, 40%, 30%, 1); --syn-num: hsla(300, 30%, 40%, 1); --syn-lit: hsla(255, 40%, 45%, 1); --syn-flag: hsla(190, 45%, 32%, 1) }

/* ---------- the floating sidebar ---------- */
#side { position: fixed; left: var(--gap); top: var(--gap); bottom: var(--gap); width: 252px; z-index: 10; display: flex; flex-direction: column;
  padding: var(--sp-3) var(--sp-2); background: var(--panel); border: var(--panel-border); box-shadow: var(--panel-shadow); border-radius: var(--radius-panel);
  transition: width var(--dur) var(--ease); overflow: hidden auto; scrollbar-width: none }
.top, .nav a, .foot a { display: flex; align-items: center; gap: var(--sp-3); min-height: var(--row); padding: 0 var(--sp-3); white-space: nowrap; overflow: hidden }
.ic { width: var(--icon-col); height: var(--icon-col); display: grid; place-items: center; flex: none }
.top { margin-bottom: var(--sp-1); padding-right: var(--sp-1) }
.brand { display: flex; align-items: center; gap: var(--sp-3); color: var(--ink); font-family: var(--font-display); font-weight: var(--fw-bold); font-size: var(--fs-lg); letter-spacing: -.01em }
.brand .ic svg { width: var(--icon-col); height: var(--icon-col) }
.nav { display: flex; flex-direction: column; gap: 1px }
.nav h2 { margin: var(--sp-4) var(--sp-3) var(--sp-1); font-size: var(--fs-xs); line-height: 1.4; text-transform: uppercase; letter-spacing: .07em; color: var(--ink3); font-weight: var(--fw-medium); white-space: nowrap }
.nav a, .foot a { color: var(--ink3); font-size: var(--fs-sm); transition: color var(--dur) }
.nav a:hover, .foot a:hover { color: var(--ink) }
.nav a.on, .foot a.on { color: var(--ink); font-weight: var(--fw-medium) } .nav a.on .ic, .foot a.on .ic { color: var(--accent) }
.foot { margin-top: auto; padding-top: var(--sp-3) }
.ext { margin-left: auto; opacity: .6 } .ext svg { width: 11px; height: 11px }
.tog { margin-left: auto; width: 26px; height: 26px; display: grid; place-items: center; color: var(--ink3); opacity: .55; flex: none; transition: opacity var(--dur), color var(--dur) }
.tog svg { width: var(--icon-sm); height: var(--icon-sm) } .tog:hover { opacity: 1; color: var(--ink) }
.shut #side { width: var(--side-shut) }
.shut #side .label { display: none }
.shut .nav h2 { height: 1px; margin: var(--sp-3); overflow: hidden; color: transparent; background: var(--line) }
.shut .top { flex-direction: column; gap: 0; padding: 0; overflow: visible } .shut .brand { min-height: var(--row); justify-content: center } .shut .tog { margin: 0 }
.shut .nav a, .shut .foot a { justify-content: center; padding: 0 }

/* ---------- the page ---------- */
main { margin-left: calc(252px + var(--gap) * 2); padding: calc(var(--gap) + var(--sp-3)) var(--sp-8) 120px; transition: margin-left var(--dur) var(--ease) }
.shut main { margin-left: calc(var(--side-shut) + var(--gap) * 2) }
article { max-width: 800px }
h1 { font: var(--fw-bold) 40px/1.12 var(--font-display); letter-spacing: -.025em; margin: var(--sp-2) 0 var(--sp-4) }
.lede { font-size: 19px; line-height: 1.65; color: var(--ink2); margin-bottom: var(--sp-6); max-width: 66ch }
article h2 { font: var(--fw-bold) 25px/1.25 var(--font-display); margin: 64px 0 var(--sp-3); letter-spacing: -.015em; scroll-margin-top: 24px }
article h3 { font: var(--fw-medium) 18px/1.35 var(--font-display); margin: 36px 0 var(--sp-2) } h4 { font-size: 15px; margin: 24px 0 6px }
p, li { color: var(--ink) } p { margin: 0 0 var(--sp-4); max-width: 70ch } li { margin: 6px 0 } ul, ol { padding-left: 1.3em; max-width: 68ch }
strong { font-weight: var(--fw-medium) }
code { font: 13.5px var(--font-mono); background: var(--surface); padding: 1px 6px; border-radius: 6px; color: var(--ink) }
.ref { color: var(--ink2) }
blockquote { margin: var(--sp-5) 0; padding: var(--sp-3) var(--sp-4); border-radius: var(--r-md); background: var(--surface); color: var(--ink2) }
blockquote p:last-child { margin: 0 }
blockquote.plain { background: var(--surface); padding: var(--sp-4) var(--sp-5) }
blockquote.plain p { color: var(--ink); font-size: 17px; line-height: 1.65 }
blockquote.plain .pl { color: var(--accent) }
.pl { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .07em; font-weight: var(--fw-medium); margin-bottom: var(--sp-2) }
.pl svg { width: var(--icon-sm); height: var(--icon-sm) }

/* "On this page" */
.contents { display: flex; flex-wrap: wrap; gap: 6px var(--sp-4); margin: 0 0 var(--sp-6); padding-bottom: var(--sp-4); border-bottom: 1px solid var(--line); font-size: var(--fs-sm) }
.contents span { width: 100%; font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .07em; color: var(--ink3) }
.contents a { color: var(--ink3) } .contents a:hover { color: var(--ink) } .contents a.on { color: var(--accent) }
@media (min-width: 1440px) {
  .contents { position: fixed; top: calc(var(--gap) + var(--sp-3)); left: calc(252px + var(--gap) * 2 + var(--sp-8) * 2 + 800px); width: 210px; flex-direction: column; flex-wrap: nowrap; border: 0; gap: 8px; line-height: 1.35 }
  .shut .contents { left: calc(var(--side-shut) + var(--gap) * 2 + var(--sp-8) * 2 + 800px) }
}

/* ---------- code ---------- */
figure { margin: var(--sp-5) 0 var(--sp-6) }
.code { border-radius: var(--r-md); background: var(--surface); box-shadow: var(--raised-shadow); overflow: hidden }
.cbar, .dbar { display: flex; align-items: center; gap: var(--sp-2); height: 38px; padding: 0 var(--sp-2) 0 var(--sp-4); font-size: var(--fs-xs); color: var(--ink3); border-bottom: 1px solid var(--line) }
.cl { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis } .cl svg { width: 13px; height: 13px }
.dbar a { display: flex; align-items: center; gap: 6px; color: var(--ink3); padding: 0 var(--sp-2) } .dbar a:hover { color: var(--ink) } .dbar svg { width: 12px; height: 12px }
.copy, .seg { height: 26px; padding: 0 10px; border-radius: var(--r-sm); color: var(--ink3); font-size: var(--fs-xs) }
.copy:hover, .seg:hover { color: var(--ink) }
.seg[aria-pressed="true"] { color: var(--accent); font-weight: var(--fw-medium) }
pre { margin: 0; padding: var(--sp-4); overflow: auto } pre code { background: none; padding: 0; font-size: 13px; line-height: 1.65; white-space: pre-wrap; word-break: break-word }
.k { color: var(--syn-key) } .s { color: var(--syn-str) } .n { color: var(--syn-num) } .b { color: var(--syn-lit) } .p { color: var(--ink3) }
.c { color: var(--ink3); font-style: italic } .cmd { color: var(--syn-cmd); font-weight: var(--fw-medium) } .f { color: var(--syn-flag) }
code.inl { font-size: 12.5px; background: none; padding: 0 }

/* record cards: one per line of a Thematic file */
.cards { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) }
.rec { position: relative; background: var(--panel); border-radius: var(--r-md); padding: var(--sp-3) var(--sp-4) var(--sp-2); box-shadow: inset 3px 0 0 var(--hue) }
.rh { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-2) }
.rt { font-size: var(--fs-xs); font-weight: var(--fw-medium); text-transform: uppercase; letter-spacing: .07em; color: var(--hue) }
.rid { font: var(--fw-medium) 13.5px var(--font-mono); color: var(--ink) }
.rnote { margin-left: auto; font-size: var(--fs-xs); color: var(--accent) }
.rec dl { display: grid; grid-template-columns: minmax(84px, max-content) 1fr; gap: 5px var(--sp-4); margin: 0 0 var(--sp-2); font-size: 13.5px; line-height: 1.5 }
.rec dt { position: relative; font-family: var(--font-mono); font-size: 12.5px; color: var(--syn-key); width: max-content }
.rec dt[data-tip] { cursor: help }
.rec dd { margin: 0; min-width: 0; overflow-wrap: anywhere }
.rec dd > .s { color: var(--ink) }
.rec dt[data-tip]:hover::after, .rec dt[data-tip]:focus::after { content: attr(data-tip); position: absolute; left: 0; top: calc(100% + 4px); z-index: 5; width: 260px;
  padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface); color: var(--ink); box-shadow: 0 6px 24px hsla(0, 0%, 0%, .3); font: 12.5px/1.45 var(--font); white-space: normal }
.idchip { display: inline-block; font: 12.5px var(--font-mono); color: var(--accent); margin-right: 6px }
.rby { display: flex; align-items: center; gap: 6px; font-size: var(--fs-xs); color: var(--ink3) } .rby svg { width: 11px; height: 11px }
.rawline { display: none; padding: 0 } .rawline code { font-size: 12.5px }
.recs.raw .rec { box-shadow: none; background: none; padding: 0 } .recs.raw .rec > :not(.rawline) { display: none } .recs.raw .rawline { display: block }
.recs.raw .cards { gap: 6px }
.after { padding: 0 var(--sp-4) var(--sp-4) } .al { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--ink3); margin-bottom: var(--sp-2) }
.al svg { width: 12px; height: 12px }

/* tables */
.tablewrap { overflow-x: auto; margin: 0 0 var(--sp-6); border-radius: var(--r-md); background: var(--surface); box-shadow: var(--raised-shadow) }
table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.5 }
th, td { text-align: left; vertical-align: top; padding: 10px 14px; border-bottom: 1px solid var(--line) } tr:last-child td { border-bottom: 0 }
th { color: var(--ink3); font-weight: var(--fw-medium); font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .06em; white-space: nowrap }
td code { font-size: 12.5px; background: var(--panel) }

/* live demos */
.demo { border-radius: var(--radius-panel); background: var(--surface); box-shadow: var(--raised-shadow); overflow: hidden }
.frame { position: relative; height: 560px } .frame iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; opacity: 0; transition: opacity .3s }
.frame.ready iframe { opacity: 1 } .frame.ready .ph { display: none }
.ph { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 14px; padding: var(--sp-6) }
.demo figcaption { font-size: var(--fs-sm); color: var(--ink2); padding: var(--sp-3) var(--sp-4); border-top: 1px solid var(--line) }
.sk { display: block; height: 10px; border-radius: 6px; background: linear-gradient(90deg, var(--sk-a) 0%, var(--sk-b) 40%, var(--sk-a) 80%); background-size: 300% 100%; animation: shimmer 1.4s ease-in-out infinite }
@keyframes shimmer { from { background-position: 100% 0 } to { background-position: -100% 0 } }

/* ---------- settings ---------- */
.set { display: grid; grid-template-columns: 190px minmax(0, 780px); column-gap: var(--sp-8); row-gap: var(--sp-6) }
.set h1 { grid-column: 1 / -1; margin: 0; height: var(--row); display: flex; align-items: center; font-size: var(--fs-xl) }
.sub { display: flex; flex-direction: column; gap: 2px }
.sub a { display: flex; align-items: center; gap: var(--sp-3); height: var(--row); padding: 0 var(--sp-2); color: var(--ink3); transition: color var(--dur) }
.sub a:hover { color: var(--ink) } .sub a.on { color: var(--ink); font-weight: var(--fw-medium) } .sub a.on .ic { color: var(--accent) }
.page h2 { margin: 0; min-height: var(--row); display: flex; align-items: center; gap: var(--sp-2); font: var(--fw-bold) var(--fs-lg) var(--font-display) }
.plede { color: var(--ink2); margin: 0 0 var(--sp-5) }
.themes { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--sp-5) }
.th { display: flex; flex-direction: column; gap: var(--sp-3); text-align: left; color: var(--ink2) }
.th .prev { height: 112px; display: flex; gap: 8px; padding: 10px; background: var(--page-texture), var(--bg); border-radius: 14px; border: var(--panel-border); outline: 1px solid var(--line); outline-offset: -1px }
.th .prev .ps { width: 34%; background: var(--panel); border-radius: 9px; border: var(--panel-border); box-shadow: var(--raised-shadow); padding: 8px 7px; display: flex; flex-direction: column; gap: 6px }
.th .prev .pm { flex: 1; display: flex; flex-direction: column; gap: 7px; padding: 6px 4px }
.th .prev i { display: block; height: 6px; border-radius: 3px; background: var(--ink3); opacity: .55 }
.th .prev i.a { background: var(--accent); opacity: 1; width: 40% } .th .prev i.h { background: var(--ink); opacity: .9; height: 8px; width: 60% }
.tmeta { display: flex; align-items: center; gap: var(--sp-2) } .tmeta b { font-family: var(--font-display); font-weight: var(--fw-medium); color: var(--ink) }
.tmeta svg { width: var(--icon-sm); height: var(--icon-sm); color: var(--ink3) } .tmeta .chk { margin-left: auto; color: var(--accent); visibility: hidden }
.th small { color: var(--ink3); font-size: var(--fs-xs); line-height: 1.4 }
.th:hover .tmeta b { color: var(--ink) } .th.on .tmeta b { color: var(--accent) } .th.on .chk { visibility: visible }
.opts { display: flex; flex-direction: column; gap: var(--sp-2); margin-bottom: var(--sp-5) }
.opt { display: flex; align-items: center; gap: var(--sp-3); text-align: left; padding: var(--sp-2) 0; color: var(--ink3) }
.opt b { display: block; font-weight: var(--fw-medium); color: var(--ink2) } .opt small { color: var(--ink3); font-size: var(--fs-xs) }
.opt:hover b { color: var(--ink) } .opt.on b, .opt.on > svg { color: var(--accent) }
.about { display: grid; grid-template-columns: 140px 1fr; gap: var(--sp-2) 18px; margin: 0 } .about dt { color: var(--ink3) } .about dd { margin: 0 }

@media (max-width: 860px) {
  #side, .shut #side { position: static; width: auto; margin: var(--gap) } .shut #side .label { display: inline } .tog { display: none }
  .nav { flex-direction: row; flex-wrap: wrap } .nav h2, .shut .nav h2 { width: 100%; height: auto; color: var(--ink3); background: none } .nav a { padding: 0 var(--sp-2) }
  main, .shut main { margin: 0; padding: var(--sp-4) } .frame { height: 480px } h1 { font-size: 30px } .lede { font-size: 17px }
  .set { grid-template-columns: 1fr } .sub { flex-direction: row; flex-wrap: wrap }
  .rec dl { grid-template-columns: 1fr; gap: 0 } .rec dd { margin-bottom: 6px }
}
@media (prefers-reduced-motion: reduce) { #side, main, .frame iframe { transition: none } .sk { animation: none } }
"""
CSS = CSS.replace("%LIGHT%", LIGHT)
CSS += "\n/* even lines: short text balanced, paragraphs without a lone last word */\nh1, h2, h3, h4, .plede, figcaption, td { text-wrap: balance }\np, li, dd { text-wrap: pretty }\n"


def page_html(out, title, body, active):
    up = "../" * out.count("/")
    nav, last = [], None
    for _, o, g, l, ic in PAGES:
        if g != last:
            nav.append(f"<h2>{g}</h2>")
            last = g
        on = ' class="on" aria-current="page"' if o == active else ""
        nav.append(f'<a href="{up}{o}"{on} title="{html.escape(l)}"><span class="ic">{icon(ic)}</span><span class="label">{html.escape(l)}</span></a>')
        if o == "getting-started.html":  # the viewer itself, on the demo file, in its own tab
            nav.append(f'<a href="{up}viewer.html?src=examples/home-cooks.thematic.jsonl#/tree" target="_blank" rel="noopener" title="Open the viewer (new tab)">'
                       f'<span class="ic">{icon("sitemap")}</span><span class="label">Open the viewer</span><span class="ext label">{icon("arrow-up-right-from-square")}</span></a>')
    return TEMPLATE.format(title=html.escape(title), up=up, nav="".join(nav), body=body, mark=MARK, gear=icon("gear"),
                           set_on="on" if active == "settings.html" else "", script=SCRIPT)


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "guides").mkdir(parents=True)
    tokens = (VIEWER / "design-tokens.css").read_text() + (VIEWER / "theme-tokens.css").read_text()
    (OUT / "site.css").write_text(tokens + CSS)
    shutil.copy(ROOT / "thematic" / "viewer.html", OUT / "viewer.html")
    shutil.copytree(ROOT / "thematic" / "examples", OUT / "examples", ignore=shutil.ignore_patterns("*.py", "._*"))
    for src, out, group, label, _ in PAGES:
        body = convert(ROOT / src, out.count("/"))
        title = re.search(r"<h1[^>]*>(.*?)</h1>", body)
        title = re.sub(r"<[^>]+>", "", title.group(1)) if title else label
        h2 = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body)
        if len(h2) > 2:
            contents = (f'<nav class="contents" aria-label="On this page"><span>On this page</span>'
                        + "".join(f'<a href="#{i}">{re.sub(r"<[^>]+>", "", t)}</a>' for i, t in h2) + "</nav>")
            if re.search(r'<p class="lede">.*?</p>', body, re.S):
                body = re.sub(r'(<p class="lede">.*?</p>)', lambda m: m.group(1) + contents, body, count=1, flags=re.S)
            else:
                body = re.sub(r"(</h1>)", lambda m: m.group(1) + contents, body, count=1)
        (OUT / out).write_text(page_html(out, title, body, out), encoding="utf-8")
    (OUT / "settings.html").write_text(page_html("settings.html", "Settings", settings_body(), "settings.html"), encoding="utf-8")
    print(f"wrote {len(PAGES) + 1} pages to {OUT.relative_to(ROOT)}; serve with: python3 -m http.server 4290 --bind 127.0.0.1 --directory {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
