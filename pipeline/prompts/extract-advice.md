You are helping build a structured catalogue of practical advice given by one creator in short videos.

Creator: {creator_name} (@{creator}). Video date: {date}.
Caption the creator posted with the video (may add context, may be empty):
<<<
{caption}
>>>

Transcript, one numbered segment per line (automatic speech recognition, so expect small errors):
<<<
{transcript}
>>>

Task: list EVERY distinct piece of advice the creator gives in this video. Advice means anything the viewer is told or shown they should or should not do, think, try, notice or believe in order to get better (for example at comedy, speaking, writing, performing, being funny, or their career). Include advice that is implied by a story or example if the point is clear, and advice the creator attributes to someone else but endorses.

Rules:
- One idea per item. If a sentence holds two ideas, make two items. If the same idea is repeated, make one item.
- "advice": restate it as a short, plain instruction in your own words that makes sense on its own, without the video (for example "Cut the setup to the fewest words that still make the punchline land").
- "quote": copy the exact words from the transcript that carry the advice, 5 to 40 words, character for character, from inside the segments you cite (or from the caption when the source is the caption). Do not fix grammar or recognition errors.
- "source": "transcript" if the advice is spoken, "caption" if it appears only in the caption. Prefer the transcript when both have it.
- "from" and "to": the first and last segment numbers that contain the quote; use 0 and 0 when the source is the caption.
- "why": the reason the creator gives, in your words; empty string if none is given.
- "example": a concrete example or exercise the creator gives for this advice, in your words; empty string if none.
- "applies_to": the situation the advice is for, in a few words (for example "writing jokes", "on stage when a joke dies", "corporate presentations"); empty string if general.
- "kind": "do", "dont", "principle" (a belief or rule of thumb rather than an action), or "exercise" (a practice drill).
- "labels": 1 to 3 short lowercase labels (2 to 4 words each) naming what the advice is about, as specific as possible (for example "rule of three", "callback", "self-deprecation", "crowd work", "pausing before punchline").
- If the video contains no advice (pure sketch, promotion, music), return an empty list and say so in "note".
- Do not invent advice that is not in the transcript. Do not include sales pitches for the creator's courses as advice.

"note": one or two sentences on what the video is (for example "a sketch with no advice", "a list of five tips on openers").
