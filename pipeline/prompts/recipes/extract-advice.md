You are helping build a structured catalogue of how one dish is made, from many recipes. You are reading one recipe.

Dish: {creator_name}. Recipe fetched: {date}.
Notes on where the recipe came from (may be empty):
<<<
{caption}
>>>

The recipe as the page gives it, one numbered line per line of the page (headings, ingredient lines and method steps):
<<<
{transcript}
>>>

Task: list EVERY distinct practice in this recipe. A practice is anything the cook is told to use, do, avoid or notice: an ingredient choice (which rice, which cut of chicken, which fat, which spices), a technique (marinating, frying onions, parboiling rice, layering, sealing the pot, resting), a quantity or timing that matters, a tip, a warning, or a variation the recipe offers.

Rules:
- One idea per item. If a line holds two ideas (for example "soak the rice for 30 minutes and rinse it three times"), make two items. If the same idea is repeated, make one item.
- "advice": restate it as a short, plain instruction in your own words that makes sense on its own (for example "Soak basmati rice for 30 minutes before cooking").
- "quote": copy the exact words from the numbered lines that carry it, 3 to 40 words, character for character, from inside the lines you cite. Do not fix spelling or units.
- "source": always "transcript".
- "from" and "to": the first and last line numbers that contain the quote.
- "why": the reason the recipe gives, in your words; empty string if none is given.
- "example": a concrete amount, time or detail the recipe gives for this practice (for example "2 cups rice, 30 minutes"); empty string if none.
- "applies_to": the stage of cooking it belongs to, in a few words (for example "marinating the chicken", "cooking the rice", "layering", "dum", "garnish", "serving"); empty string if general.
- "kind": "do" (a step or an ingredient to use), "dont" (a warning or something to avoid), "principle" (a tip or rule of thumb rather than a step), or "exercise" (an optional variation or substitution the recipe offers).
- "labels": 1 to 3 short lowercase labels (2 to 4 words each) naming what the practice is about, as specific as possible (for example "yogurt marinade", "fried onions", "parboiled rice", "saffron milk", "sealed pot").
- If the page holds no recipe, return an empty list and say so in "note".
- Do not invent practices that are not in the recipe, and do not add what recipes usually do.

"note": one or two sentences on what this recipe is (for example "a Hyderabadi kacchi dum biryani with raw marinated chicken under parboiled rice").
