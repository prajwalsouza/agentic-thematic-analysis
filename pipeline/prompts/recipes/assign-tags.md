You are applying a codebook of cooking practices to individual practices from recipes for {creator_name}.

The codebook (tag tree), indented by depth. Only the node ids (like "n12") may be used:
<<<
{tree}
>>>

Practices, one per line: item key | the practice | the stage it applies to | the exact quote:
<<<
{items}
>>>

Task: for EVERY item, choose the single node that fits it best ("tag"): the most specific node whose definition covers it, which is usually a leaf. Use a branch node only when the item is a general practice for that whole branch, and optionally a second tag only if the item genuinely carries both pieces of advice ("also", else empty string). If no tag fits, use "none" and say in "comment" what tag is missing. "fit": "good" if the tag's definition clearly covers the item, "loose" if it is the nearest but imperfect. Return one entry per item, using the item key exactly as given.
