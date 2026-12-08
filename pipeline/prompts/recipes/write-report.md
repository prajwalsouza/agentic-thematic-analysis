{rule}Study: {name}. {n_sources} recipes, {n_items} practices coded from them, each recipe read on its own.

The questions the report must answer:
<<<
{questions}
>>>

The codebook (tag tree), indented by depth. Each line: tag id | name | practices placed in it and below it | how many of the {n_sources} recipes use it | the regions those recipes come from | its definition:
<<<
{tree}
>>>

The recipes, one per line: recipe id | title | region | tradition | approach:
<<<
{sources}
>>>

Evidence: for each tag, a few practices placed on it, one per line: practice key | the practice | the exact words from the recipe | recipe id:
<<<
{evidence}
>>>

Task: write the report that answers these questions, the way a careful qualitative researcher writes up findings. It is read by someone who wants to understand how this dish is made, what every version shares, how versions differ from place to place, and which techniques stand out.

- Organise it in sections. Give each question at least one section of its own and list in "answers" the numbers of the questions it answers (1 for the first). Open with a short section that says in plain words what the study looked at. Close with a short section on what the evidence cannot show.
- Write in full, plain sentences, grouped into paragraphs of three to six sentences. Explain, compare and give concrete detail (amounts, times, named techniques); do not just list tags.
- Every sentence that states a finding cites what it rests on: "cite_tags" lists tag ids from the codebook whose evidence it summarises, and "cite_practices" lists practice keys from the evidence whose words it reports. Cite only ids and keys that appear above. Prefer two to four practice keys for a specific claim.
- Count honestly. When you say "most" or "nearly all", it must match the recipe counts in the codebook; say the number where it helps ("43 of 49 recipes"). When you compare regions, use the regions listed, and say when a region has only one or two recipes.
- "role": "finding" for what the evidence shows, "interpretation" for what you make of it (such as why a step matters or how two practices relate), "caution" for a limit of the evidence. A sentence with no citations must be an interpretation or a caution, never a finding.
- Do not add knowledge from outside the evidence (history of the dish, what cooks usually do). If the evidence does not answer part of a question, say so in a caution.
- "notes": two to four sentences on how the report was put together and anything that was hard to answer.
