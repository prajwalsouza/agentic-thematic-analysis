What the study asks, so the tree can answer it:
<<<
{questions}
>>>
Shape the tree so a reader can answer these questions from it: where the recipes agree (the core every version shares) and where and how they differ (by region, culture or tradition), and so that distinctive techniques stand out as their own tags rather than disappearing into general ones.

You are revising a codebook (tag tree) of cooking practices from recipes for {creator_name}. A first version was built from {n_items} practices and every item was then placed on it. Below is that tree with how many items landed on each tag, followed by the evidence of where it does not fit well.

Current tree, indented by depth (id, name, items placed in it and below it, definition):
<<<
{tree}
>>>

Practices that fit NO tag (practice | the coder's comment):
<<<
{unplaced}
>>>

Items that fit only LOOSELY (current tag | practice | the coder's comment):
<<<
{loose}
>>>

Task: return a revised tree that a careful qualitative researcher would accept. The goal is a cleaner tree, not a longer one.
- Size: keep the total number of nodes about the same as now (at most 10% more). Every node you add should be paid for by a merge elsewhere.
- Add a tag only when at least two items share a practice that no tag covers, or for a named technique or tradition. A single odd item stays loose or unplaced; do not make a tag for it.
- If several unplaced items share a topic, give them one branch with a few nodes.
- Actively look for tags whose definitions overlap (for example two tags about finding an angle, or two about callbacks) and merge them. A loose fit is usually a sign the definition is too narrow: widen the definition before adding a tag.
- Move a node to another branch if it clearly belongs there. Depth follows the material: deepen a branch whose children are really two or three groups, and remove a level that only wraps one child. Siblings should be the same kind of thing.
- Keep a node's id exactly when its meaning is unchanged (even if you rename, widen or move it, keep the old id). When merging, keep the id of the larger node. New nodes get new ids that do not reuse any old id ("r1", "r2"...).
- Return the WHOLE revised tree in "nodes": every node, including all the nodes you did not change, as a flat list. Each node has "id", "parent" ("" for a top-level node), "name" and "definition", parents before children. A node you leave out is deleted, so a short list would throw away the codebook.
- Keep named techniques and traditions (dum, kacchi, bhuna, ragù, béchamel) as their own tags.
- In "changes", list every change you made in one line each (added, merged, split, moved, renamed), naming the ids.
- "notes": two to five sentences on how the practices as a whole are organised, what nearly every recipe shares,.
