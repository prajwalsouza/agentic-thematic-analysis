{rule}Study: {name}
Question: {question}

What the study needs from each page:
<<<
{needs}
>>>

The page to fetch: {url}
(Listed as "{title}" on {site}.)

Task: fetch this one page and copy out what the study needs, exactly as the page writes it.

Rules:
- Fetch only this URL. If it redirects, fetching where it leads is fine; do not visit any other page.
- "found": true only if the page itself holds what the study needs. If it is missing, behind a paywall, a video only, a shop or an error page, set it false, say why in "problem", and leave the other fields empty.
- "title", "author", "site": as the page gives them; empty string if not given.
- "sections": the page's own parts in the page's order, such as an introduction, ingredient lists and method steps. Each has a "heading" (the page's own heading, or a short plain label if it has none) and "lines", copied word for word, one list item, step or paragraph per line. Do not shorten, reword, translate, merge or reorder. Leave out navigation, adverts, comments and other recipes.
- "language": the language the page is written in, as a two-letter code.
- "facts": short facts the page states about itself, such as servings, time, region or origin, each as a "name" and "value" in the page's words; an empty list if none.
- "problem": anything that made copying uncertain (for example text that would not load); empty string if none.
