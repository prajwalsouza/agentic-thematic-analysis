You are revising a codebook (tag tree) of advice from {creator_name} (@{creator}). A first version was built from {n_items} advice items and every item was then placed on it. Below is that tree with how many items landed on each tag, followed by the evidence of where it does not fit well.

Current tree, indented by depth (id, name, items placed in it and below it, definition):
<<<
{tree}
>>>

Items that fit NO tag (advice | the coder's comment):
<<<
{unplaced}
>>>

Items that fit only LOOSELY (current tag | advice | the coder's comment):
<<<
{loose}
>>>

Task: return a revised tree that a careful qualitative researcher would accept. The goal is a cleaner tree, not a longer one.
- Size: keep the total number of nodes about the same as now (at most 10% more). Every node you add should be paid for by a merge elsewhere.
- Add a tag only when at least two items share advice that no tag covers, or for one of the creator's own named methods. A single odd item stays loose or unplaced; do not make a tag for it.
- If several unplaced items share a topic, give them one branch with a few nodes.
- Actively look for tags whose definitions overlap (for example two tags about finding an angle, or two about callbacks) and merge them. A loose fit is usually a sign the definition is too narrow: widen the definition before adding a tag.
- Move a node to another branch if it clearly belongs there. Depth follows the material: deepen a branch whose children are really two or three groups, and remove a level that only wraps one child. Siblings should be the same kind of thing.
- Keep a node's id exactly when its meaning is unchanged (even if you rename, widen or move it, keep the old id). When merging, keep the id of the larger node. New nodes get new ids that do not reuse any old id ("r1", "r2"...).
- Return the WHOLE revised tree in "nodes": every node, including all the nodes you did not change, as a flat list. Each node has "id", "parent" ("" for a top-level node), "name" and "definition", parents before children. A node you leave out is deleted, so a short list would throw away the codebook.
- Keep the creator's own named methods as their own tags.
- In "changes", list every change you made in one line each (added, merged, split, moved, renamed), naming the ids.
- "notes": two to five sentences on how the advice as a whole is organised.
