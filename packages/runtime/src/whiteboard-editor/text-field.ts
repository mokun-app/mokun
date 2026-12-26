/** The input elements an in-place edit types into: rich text or plain, with their limits. */

import { WHITEBOARD_LIMITS, type WhiteboardText } from "../whiteboard/whiteboard-spec-types.js";
import { selectRange } from "./field-selection.js";
import { richToHtml } from "./rich-text.js";
import type { PlainTarget } from "./text-edit-target.js";
import { fittingText, limitField } from "./ui-limits.js";

const PLAIN_LIMITS: Record<PlainTarget["kind"], number> = {
  cell: WHITEBOARD_LIMITS.cellChars,
  card: WHITEBOARD_LIMITS.cardTitleChars,
  frame: WHITEBOARD_LIMITS.frameNameChars,
  label: WHITEBOARD_LIMITS.connectorLabelChars
};

export function richTextField(content: string | WhiteboardText): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "wb-editor-field is-rich";
  field.contentEditable = "true";
  field.spellcheck = true;
  field.setAttribute("role", "textbox");
  field.setAttribute("aria-multiline", "true");
  field.dataset.placeholder = "Type something…";
  field.innerHTML = richToHtml(content);
  field.classList.toggle("is-empty", !field.textContent);
  // Pasted text arrives plain: the board's own marks are the only formatting.
  field.addEventListener("paste", (event) => {
    event.preventDefault();
    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    const fits = fittingText(field, pasted);
    // Inserting nothing would delete what is selected.
    if (fits) document.execCommand("insertText", false, fits);
  });
  return limitField(field, WHITEBOARD_LIMITS.textChars);
}

export function plainTextField(text: string, target: PlainTarget): HTMLTextAreaElement {
  const field = document.createElement("textarea");
  const pill = target.kind === "frame" || target.kind === "label";
  field.className = `wb-editor-field${pill ? " is-pill" : target.kind === "cell" ? " is-cell" : " is-card"}`;
  field.value = text;
  field.spellcheck = true;
  field.rows = 1;
  field.placeholder =
    target.kind === "frame"
      ? "Frame name"
      : target.kind === "label"
        ? "Label"
        : target.kind === "card"
          ? "Card title"
          : "";
  return limitField(field, PLAIN_LIMITS[target.kind]);
}

export function placeCaret(field: HTMLTextAreaElement | HTMLDivElement, selectAll: boolean): void {
  if (field instanceof HTMLTextAreaElement) {
    if (selectAll) field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(field);
  if (!selectAll) range.collapse(false);
  selectRange(range);
}
