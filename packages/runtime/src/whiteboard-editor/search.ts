/**
 * Board search (⌘F): every item whose words contain the query — text,
 * stickies, shape text, card fields, table cells, frame names, connector
 * labels — in reading order (top to bottom, then left to right).
 */

import { contentText } from "../whiteboard/whiteboard-shorthand.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { whiteboardPageName } from "../whiteboard/whiteboard-page-ref.js";
import type { WhiteboardElement, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { selectionRect } from "./hit-test.js";

function wordsOf(element: WhiteboardElement): string {
  switch (element.kind) {
    case "text":
    case "sticky":
      return contentText(element.content);
    case "shape":
      return element.content ? contentText(element.content) : "";
    case "card":
      return [element.title, element.text, element.assignee].filter(Boolean).join(" ");
    case "table":
      return element.rows.flat().join(" ");
    case "image":
      return element.alt ?? "";
    case "page":
      return element.title ?? whiteboardPageName(element.page);
    default:
      return "";
  }
}

export function findMatches(spec: WhiteboardSpec, query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits: string[] = [];
  for (const frame of spec.frames)
    if (!frame.hidden && frame.name.toLowerCase().includes(needle)) hits.push(frame.id);
  for (const { element } of ownedElements(spec, { visibleOnly: true })) {
    if (wordsOf(element).toLowerCase().includes(needle)) hits.push(element.id);
  }
  for (const connector of spec.connectors ?? []) {
    if ((connector.labels ?? []).some((label) => label.text.toLowerCase().includes(needle)))
      hits.push(connector.id);
  }
  const place = new Map(hits.map((id) => [id, selectionRect(spec, id)]));
  return hits.sort((a, b) => {
    const ra = place.get(a);
    const rb = place.get(b);
    if (!ra || !rb) return 0;
    return Math.abs(ra.y - rb.y) > 8 ? ra.y - rb.y : ra.x - rb.x;
  });
}
