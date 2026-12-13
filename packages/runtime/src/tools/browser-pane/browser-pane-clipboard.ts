/**
 * The user's clipboard for a headless pane page. Chromium here has no system
 * pasteboard, so the client owns it: it sends the text to paste and receives
 * the selection to copy. Both run in the frame that has focus (through
 * iframes, cross-origin ones included) and are announced to the page the way a
 * browser would — a `paste` / `copy` / `cut` event with a `clipboardData` the
 * page can read or fill. A page that cancels the event has handled it; the
 * default action is ours: `insertText` for paste, the selection for copy, a
 * Backspace over an editable selection for cut.
 */

import type { Frame, Page } from "playwright";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";

/**
 * Longest paste in UTF-16 units. Chromium lays out an inserted text with many
 * lines quadratically: 27-character lines took 0.27 s for 20k units, 1.0–1.7 s
 * for 40k, 2.2–3.8 s for 60k and 53–59 s for 200k (textarea and contenteditable,
 * headless Chromium, M-series Mac); text without line breaks takes under 20 ms
 * even at 200k. 50k keeps the worst case near 2.5 s, half the pane's action
 * prior, so one paste never freezes the page for good.
 * @provenance measured
 */
export const BROWSER_PANE_PASTE_MAX_CHARS = 50_000;

/**
 * Longest copied selection in UTF-16 units: only bounds a runaway select-all
 * (the IPC accepts 50 MiB per request; copying costs a string read).
 * @provenance cap
 */
export const BROWSER_PANE_COPY_MAX_CHARS = 1_000_000;

/** The selection a copy / cut found, and whether the cut must delete it. */
interface PageSelection {
  text: string;
  remove: boolean;
}

/** The focused element, through open shadow roots; the body when nothing has focus. */
const ACTIVE_ELEMENT = `(function () {
  var el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  return el || document.body || document.documentElement;
})`;

/** True when the page cancelled the event, i.e. handled the paste itself. */
const pasteExpression = (text: string): string => `(function (text) {
  var target = (${ACTIVE_ELEMENT})();
  var data = new DataTransfer();
  data.setData("text/plain", text);
  var event = new ClipboardEvent("paste", {
    clipboardData: data, bubbles: true, cancelable: true, composed: true
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
})(${JSON.stringify(text)})`;

/**
 * The text a copy / cut puts on the clipboard: what the page's own handler
 * filled in when it cancelled the event, else the focused field's selected
 * range or the document selection. A password field never gives its value, and
 * a cut takes (and deletes) only an editable selection.
 */
const selectionExpression = (kind: "copy" | "cut"): string => `(function (kind) {
  var target = (${ACTIVE_ELEMENT})();
  var isInput = target.tagName === "INPUT";
  if (isInput && target.type === "password") return { text: "", remove: false };
  var field = target.tagName === "TEXTAREA" || isInput;
  var selection = window.getSelection();
  var text = "";
  if (field && typeof target.selectionStart === "number") {
    text = target.selectionStart === target.selectionEnd
      ? "" : target.value.slice(target.selectionStart, target.selectionEnd);
  } else if (selection) {
    text = selection.toString();
  }
  var editable = field ? !target.readOnly && !target.disabled : Boolean(target.isContentEditable);
  var origin = target;
  if (!field && target === document.body && selection && selection.focusNode) {
    origin = selection.focusNode.nodeType === 1 ? selection.focusNode : selection.focusNode.parentElement || target;
  }
  var data = new DataTransfer();
  var event = new ClipboardEvent(kind, {
    clipboardData: data, bubbles: true, cancelable: true, composed: true
  });
  if (!origin.dispatchEvent(event)) return { text: data.getData("text/plain"), remove: false };
  if (kind === "cut" && !editable) return { text: "", remove: false };
  return { text: text, remove: kind === "cut" && text !== "" };
})(${JSON.stringify(kind)})`;

export function capClipboardText(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, graphemeCutIndex(text, max));
}

/** The frame that holds focus, descending through iframes. */
async function focusedFrame(page: Page): Promise<Frame> {
  let frame = page.mainFrame();
  for (;;) {
    const active = await frame.evaluateHandle("document.activeElement");
    const child = (await active.asElement()?.contentFrame()) ?? null;
    await active.dispose();
    if (!child) return frame;
    frame = child;
  }
}

/** Paste `text` at the page's focus: a `paste` event first, then the typed-in text unless the page took it. */
export async function pasteIntoPage(page: Page, text: string): Promise<void> {
  const clipped = capClipboardText(text.replace(/\r\n?/g, "\n"), BROWSER_PANE_PASTE_MAX_CHARS);
  if (!clipped) return;
  const frame = await focusedFrame(page);
  const handledByPage = await frame.evaluate<boolean>(pasteExpression(clipped));
  if (!handledByPage) await page.keyboard.insertText(clipped);
}

/**
 * Whether the focused element takes typed text: an enabled, writable text-like
 * input or textarea, or an editable region. Date, color and range inputs open
 * their own pickers, so they do not count.
 */
const takesTextExpression = `(function () {
  var target = (${ACTIVE_ELEMENT})();
  if (target.isContentEditable) return true;
  var field = target.tagName === "TEXTAREA" || target.tagName === "INPUT";
  if (!field || target.readOnly || target.disabled) return false;
  if (target.tagName === "TEXTAREA") return true;
  return ["text", "search", "url", "tel", "email", "password", "number"].indexOf(target.type) >= 0;
})()`;

/** Whether the page's focus, through shadow roots and iframes, sits in a field that takes typed text. */
export async function focusTakesText(page: Page): Promise<boolean> {
  const frame = await focusedFrame(page);
  return (await frame.evaluate<boolean>(takesTextExpression)) === true;
}

/** The page's selection for the client's clipboard; a cut also removes it from the page. */
export async function copyFromPage(page: Page, kind: "copy" | "cut"): Promise<string> {
  const frame = await focusedFrame(page);
  const found = await frame.evaluate<PageSelection>(selectionExpression(kind));
  if (typeof found?.text !== "string") return "";
  if (found.remove) await page.keyboard.press("Backspace");
  return capClipboardText(found.text, BROWSER_PANE_COPY_MAX_CHARS);
}
