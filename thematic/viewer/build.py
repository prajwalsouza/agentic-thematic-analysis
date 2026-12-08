#!/usr/bin/env python3
"""Build ../viewer.html: one self-contained file from index.html, the token files, themes.json, style.css, app.js and icons/*.svg."""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
icons = {}
for f in sorted((HERE / "icons").glob("*.svg")):
    s = f.read_text()
    vb = re.search(r'viewBox="([^"]+)"', s).group(1)
    icons[f.stem] = [vb, " ".join(re.findall(r'\sd="([^"]+)"', s))]
html = (HERE / "index.html").read_text()
demo = json.dumps((HERE.parent / "examples" / "home-cooks.thematic.jsonl").read_text(encoding="utf-8")).replace("<", "\\u003c")
recipe_demo = json.dumps((HERE.parent / "examples" / "recipe-results" / "recipe-studies-summary.thematic.jsonl").read_text(encoding="utf-8")).replace("<", "\\u003c")
themes = json.loads((HERE / "themes.json").read_text())
app = (HERE / "app.js").read_text().replace("/*THEMES_JSON*/", json.dumps(themes, ensure_ascii=False, separators=(",", ":")), 1)
for key, text in (("DESIGN_TOKENS", (HERE / "design-tokens.css").read_text()), ("THEME_TOKENS", (HERE / "theme-tokens.css").read_text()),
                  ("STYLE", (HERE / "style.css").read_text()), ("ICONS", json.dumps(icons)), ("HOME_COOKS_DEMO", demo), ("RECIPE_STUDIES_DEMO", recipe_demo), ("APP", app), ("LIVE", (HERE / "live.js").read_text()), ("ENGINES", (HERE / "engines.js").read_text())):
    html = html.replace(f"/*{key}*/", lambda m, t=text: t, 1) if False else html.replace(f"/*{key}*/", text, 1)
out = HERE.parent / "viewer.html"
out.write_text("<!-- Thematic viewer. Built by viewer/build.py; edit the files in viewer/, not this one. Icons: Font Awesome Free 6.5.2 (CC BY 4.0). -->\n" + html)
print(f"wrote {out} ({out.stat().st_size // 1024} KB, {len(icons)} icons)")
