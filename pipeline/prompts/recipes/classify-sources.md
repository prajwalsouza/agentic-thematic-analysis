{rule}Study: {name}

Below is every recipe in the study, one per line: id | title | site | what the search said makes it different | language.
<<<
{sources}
>>>

Task: for EVERY recipe, say where its version of the dish comes from and how it relates to tradition, using only what the line says. Do not guess beyond it.

- "region": the broad region of the version, one of the allowed values. Use the version's origin, not the website's country: a British site's Hyderabadi recipe is "South Asia: India, south and Deccan". Use "Adapted elsewhere" for a version made for another cuisine's kitchen (for example an American test-kitchen or a slow-cooker version), and "Not stated" when the line does not say.
- "tradition": the named tradition or style in a few words, as the line names it (for example "Hyderabadi kacchi", "Lucknowi dum pukht", "Thalassery", "Kolkata", "Cape Malay", "Lasagne alla Bolognese", "Neapolitan di Carnevale"); empty string if none is named.
- "approach": "traditional" (presented as a regional or family tradition), "adapted" (changed for a diet, an appliance or another cuisine) or "quick" (presented as easy, fast or one-pot).
