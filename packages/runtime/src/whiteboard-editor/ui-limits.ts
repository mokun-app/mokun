/**
 * The field limits, shown where they act. A limited field stops at its limit,
 * and a counter (`7900/8000`, in the warning color once full) stands on the
 * board while the field in use is near it, so no typed or pasted text goes
 * missing unseen. Wordless: the editor has no translations.
 */

import { truncate } from "../utils/text-utils.js";
import { h } from "./dom.js";
import { selectedRangeIn } from "./field-selection.js";
import { htmlToRich } from "./rich-text.js";

/** From this share of a limit on, the counter shows. */
// @provenance design
const NEAR = 0.9;

/** Marks `field` as holding at most `max` characters. */
export function limitField<T extends HTMLElement>(field: T, max: number): T {
  field.dataset.limit = String(max);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
    field.maxLength = max;
  return field;
}

function lengthOf(field: HTMLElement): number {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value.length
    : htmlToRich(field).text.length;
}

/** Characters of the field an insertion replaces. */
function selectedLength(field: HTMLElement): number {
  return selectedRangeIn(field)?.toString().length ?? 0;
}

/**
 * What of `text` still fits a limited rich field, its selection being replaced.
 * Empty when nothing does: inserting that would only delete the selection.
 */
export function fittingText(field: HTMLElement, text: string): string {
  const max = Number(field.dataset.limit);
  if (!max) return text;
  return truncate(text, Math.max(0, max - lengthOf(field) + selectedLength(field)), "");
}

/** Counter for every limited field under `root`. */
export function watchFieldLimits(root: HTMLElement, signal: AbortSignal): void {
  const counter = h("div", { class: "wb-surface wb-limit" });
  root.append(counter);
  let shown: HTMLElement | undefined;
  const show = (target: EventTarget | null): void => {
    const field = target instanceof HTMLElement ? target : undefined;
    const max = Number(field?.dataset.limit);
    const length = field && max ? lengthOf(field) : 0;
    const near = max > 0 && length >= max * NEAR;
    shown = near ? field : undefined;
    counter.style.display = near ? "block" : "none";
    counter.textContent = near ? `${length}/${max}` : "";
    counter.classList.toggle("is-full", near && length >= max);
  };
  // A rich field has no `maxlength` of its own: a keystroke past the limit is refused here.
  root.addEventListener(
    "beforeinput",
    (event) => {
      const { target, inputType } = event;
      if (!(target instanceof HTMLDivElement) || !target.dataset.limit) return;
      if (!inputType.startsWith("insert")) return;
      // A drop carries its words in `dataTransfer`; a line break carries none.
      const typed = event.data ?? (event.dataTransfer?.getData("text/plain") || "\n");
      if (fittingText(target, typed) === typed) return;
      event.preventDefault();
      show(target);
    },
    { signal }
  );
  root.addEventListener("input", (event) => show(event.target), { signal });
  root.addEventListener("focusin", (event) => show(event.target), { signal });
  root.addEventListener("focusout", () => show(null), { signal });
  // A field removed with its popover sends no `focusout` in every webview.
  const dropRemoved = () => {
    if (shown && !shown.isConnected) show(null);
  };
  for (const type of ["pointerup", "keyup"])
    root.addEventListener(type, dropRemoved, { signal, capture: true });
}
