/**
 * What closing an in-place edit does to the document: the new spec, and
 * whether a just-created empty text was abandoned. Pure `spec → spec`.
 */

import { contentText } from "../whiteboard/whiteboard-shorthand.js";
import type {
  WhiteboardElement,
  WhiteboardSpec,
  WhiteboardText
} from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate, resizeItem } from "./commands.js";
import { patchFrame } from "./commands-board.js";
import { fitMindText, patchCard, setCell } from "./commands-blocks.js";
import { setConnectorLabel } from "./commands-connectors.js";
import { formatItems, holdsText, setContent } from "./commands-format.js";
import { sameRich, type htmlToRich } from "./rich-text.js";
import { storedSize, type TextTarget } from "./text-edit-target.js";

/** What the closing field held. */
export interface FieldResult {
  target: TextTarget;
  isNew: boolean;
  original: string | WhiteboardText;
  /** Auto-fitted size (board px) for stickies and shapes. */
  fitSize: number | undefined;
  /** Height the typed text took, in board px. */
  typedHeight: number;
  value: string;
  rich: ReturnType<typeof htmlToRich> | undefined;
}

export function committedText(
  spec: WhiteboardSpec,
  result: FieldResult
): { next: WhiteboardSpec; abandoned: boolean } {
  const { target, isNew, original, fitSize, typedHeight, value, rich } = result;
  let next = spec;
  let abandoned = false;
  switch (target.kind) {
    case "frame":
      if (value.trim() && value !== original) next = patchFrame(spec, target.id, { name: value });
      break;
    case "label":
      if (value !== original)
        next = setConnectorLabel(spec, target.id, value, target.index, target.at);
      break;
    case "cell":
      // Untouched: leave the cell as the board holds it now (it may have been edited meanwhile).
      if (value !== original) next = setCell(spec, target.id, target.row, target.col, value);
      break;
    case "card":
      if (value !== original) next = patchCard(spec, target.id, { title: value });
      break;
    case "rich": {
      const element = locate(spec, target.id)?.element;
      if (element?.kind === "text" && !rich?.text.trim()) {
        next = isNew || contentText(original) ? deleteItems(spec, [target.id]) : spec;
        abandoned = isNew;
        break;
      }
      if (rich && !sameRich(original, rich)) next = setContent(spec, target.id, rich);
      const current = locate(next, target.id)?.element;
      // Keep the auto-fitted size the field showed, so nothing jumps on commit.
      const mind = isMindShape(current);
      if (!mind && fitSize !== undefined && holdsText(current) && storedSize(current) !== fitSize) {
        next = formatItems(next, [target.id], { fontSize: fitSize });
      }
      next = growText(next, target.id, typedHeight);
      // A mind node grows to its text instead of shrinking the font; its map re-lays out.
      if (mind) next = fitMindText(next, target.id);
      break;
    }
  }
  return { next, abandoned };
}

/** Free text grows to fit what was typed (never shrinks under the user). */
function growText(spec: WhiteboardSpec, id: string, needed: number): WhiteboardSpec {
  const found = locate(spec, id);
  if (!found || found.element.kind !== "text" || needed <= found.element.box.height + 2)
    return spec;
  return resizeItem(spec, id, {
    x: found.owner.box.x + found.element.box.x,
    y: found.owner.box.y + found.element.box.y,
    width: found.element.box.width,
    height: Math.ceil(needed)
  });
}

export function isMindShape(element: WhiteboardElement | undefined): boolean {
  return element?.kind === "shape" && element.mind === true;
}
