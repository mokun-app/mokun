/**
 * `workspace_append` with `from` and `slots`: the copied snippet arrives with
 * its `data-slot` elements already filled, so the text added to the deck never
 * has to be found again inside it (a deck that takes one component twice holds
 * every anchor twice). Elements are located by the HTML tree of the snippet and
 * filled by offset, so every byte outside a filled range stays as it was.
 *
 * - An element with content: the value replaces everything between its start
 *   and end tag, as HTML (an empty value empties it).
 * - An element that shows a file and has no content: the value becomes that
 *   file. A void `<img data-slot=… src=…>` has it in `src`; an empty element
 *   whose `style` names it in a mask url (an icon box) has it in every
 *   mask / mask-image url, nothing else of the style changes.
 * - The `data-slot` attributes stay, for later edits and the export.
 */

import { cssUrl, maskUrlTokens } from "../../utils/css-rules.js";
import { VOID_TAGS, parseHtmlTree, type HtmlElement } from "../../utils/html-tree.js";
import { scanStartTag } from "../../utils/html-tag-scan.js";

export type SlotFillResult = { ok: true; text: string } | { ok: false; error: string };

interface Range {
  start: number;
  end: number;
  replacement: string;
}

interface Splice extends Range {
  slot: string;
}

/** Every `data-slot` element of the snippet, by slot id, in document order. */
function slotElements(source: string): Map<string, HtmlElement[]> {
  const found = new Map<string, HtmlElement[]>();
  const pending: HtmlElement[] = [parseHtmlTree(source)];
  while (pending.length > 0) {
    const element = pending.pop()!;
    const slot = element.attrs.get("data-slot");
    if (slot !== undefined) found.set(slot, [...(found.get(slot) ?? []), element]);
    for (let i = element.children.length - 1; i >= 0; i -= 1) {
      const child = element.children[i]!;
      if (child.kind === "element") pending.push(child);
    }
  }
  return found;
}

/** `value` as the text of an attribute quoted with `quote`. */
function attributeText(value: string, quote: string): string {
  return value
    .replace(/&/g, "&amp;")
    .split(quote)
    .join(quote === '"' ? "&quot;" : "&#39;");
}

/** The range of `src`'s value and the text that takes its place, or why the element has none to set. */
function voidRange(source: string, element: HtmlElement, value: string): Range[] | string {
  const src = scanStartTag(source, element.start).list.find(
    (attribute) => attribute.name.toLowerCase() === "src"
  );
  if (!src?.valueRange) return `is a <${element.tag}> without a quoted src`;
  const replacement = attributeText(value, source[src.valueRange[0] - 1]!);
  return [{ start: src.valueRange[0], end: src.valueRange[1], replacement }];
}

/** The ranges of the mask urls in the element's quoted `style`, each with the file that replaces it; none when the style names no file that way. */
function maskRanges(source: string, element: HtmlElement, value: string): Range[] {
  const style = scanStartTag(source, element.start).list.find(
    (attribute) => attribute.name.toLowerCase() === "style"
  );
  if (!style?.valueRange) return [];
  const [from, to] = style.valueRange;
  const quote = source[from - 1]!;
  return maskUrlTokens(source.slice(from, to))
    .flat()
    .map((token) => ({
      start: from + token.start,
      end: from + token.end,
      replacement: attributeText(cssUrl(value, token.quote), quote)
    }));
}

/** The range an element's content occupies and the value that replaces it, or why it cannot. */
function contentRange(element: HtmlElement, value: string): Range[] | string {
  const closing = new RegExp(`</${element.tag}(?![^\\s/>])`, "i");
  if ((element.tag === "script" || element.tag === "style") && closing.test(value)) {
    return `is a <${element.tag}>; its value may not contain </${element.tag}`;
  }
  return [{ start: element.contentStart, end: element.contentEnd, replacement: value }];
}

function rangeFor(source: string, element: HtmlElement, value: string): Range[] | string {
  if (VOID_TAGS.has(element.tag)) return voidRange(source, element, value);
  const empty = source.slice(element.contentStart, element.contentEnd).trim() === "";
  const masks = empty ? maskRanges(source, element, value) : [];
  return masks.length > 0 ? masks : contentRange(element, value);
}

/** The ranges that overlap: a slot inside another filled slot would be written twice. */
function overlapProblems(splices: readonly Splice[]): string[] {
  const ordered = [...splices].sort((a, b) => a.start - b.start || a.end - b.end);
  const problems: string[] = [];
  let reaching: Splice | undefined;
  for (const splice of ordered) {
    if (reaching && splice.start < reaching.end) {
      problems.push(`"${splice.slot}" lies inside "${reaching.slot}"; fill only one of them`);
    }
    if (!reaching || splice.end > reaching.end) reaching = splice;
  }
  return problems;
}

/**
 * `source` with each slot's element filled by its value. Nothing is returned
 * on a problem: an unknown or repeated slot id, an element that cannot take
 * the value, or two slots that overlap — the error names the snippet's slot ids.
 */
export function fillSlots(
  source: string,
  slots: Readonly<Record<string, string>>,
  label: string
): SlotFillResult {
  const found = slotElements(source);
  const problems: string[] = [];
  const splices: Splice[] = [];
  for (const [slot, value] of Object.entries(slots)) {
    const elements = found.get(slot) ?? [];
    if (elements.length !== 1) {
      problems.push(
        elements.length === 0
          ? `"${slot}" is not a slot of ${label}`
          : `"${slot}" appears ${elements.length} times in ${label}`
      );
      continue;
    }
    const ranges = rangeFor(source, elements[0]!, value);
    if (typeof ranges === "string") problems.push(`"${slot}" ${ranges}`);
    else splices.push(...ranges.map((range) => ({ ...range, slot })));
  }
  if (problems.length === 0) problems.push(...overlapProblems(splices));
  if (problems.length > 0) {
    const ids = [...found.keys()].join(", ") || "none";
    return {
      ok: false,
      error: `workspace_append slots: ${problems.join("; ")}. Nothing was written. Slots of ${label}: ${ids}.`
    };
  }
  let text = source;
  for (const splice of [...splices].sort((a, b) => b.start - a.start)) {
    text = text.slice(0, splice.start) + splice.replacement + text.slice(splice.end);
  }
  return { ok: true, text };
}
