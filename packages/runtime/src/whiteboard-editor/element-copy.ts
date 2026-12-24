/**
 * The one rule for a copy of a board item (duplicate, paste): a fresh id,
 * a fresh group id per source group (copies group with each other, never
 * with the originals), and never locked. `ids` maps old → new ids across one
 * copy operation (`group:<id>` keys for groups); callers place the copy.
 */

import type { WhiteboardElement } from "../whiteboard/whiteboard-spec-types.js";
import { uid } from "./dom.js";

export function copyElement(
  element: WhiteboardElement,
  ids: Map<string, string>
): WhiteboardElement {
  const copy = structuredClone(element);
  copy.id = uid("el");
  ids.set(element.id, copy.id);
  delete copy.locked;
  if (copy.group) {
    const key = `group:${copy.group}`;
    if (!ids.has(key)) ids.set(key, uid("group"));
    copy.group = ids.get(key)!;
  }
  return copy;
}
