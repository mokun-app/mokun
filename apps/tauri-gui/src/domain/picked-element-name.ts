/**
 * What the user calls a picked page element: the text it shows, else a plain
 * word for what it is — never a tag name. The runtime uses the shown text
 * itself and falls back to this name only for an element that shows none.
 */

import { uiText } from "../i18n/ui-text.js";

/**
 * How many characters of shown text a name keeps (graphemes).
 * @provenance design — a label length that fits a chip, chosen not tuned.
 */
const NAME_MAX_GRAPHEMES = 40;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function clip(text: string): string {
  const pieces = [...graphemes.segment(text)];
  if (pieces.length <= NAME_MAX_GRAPHEMES) return text;
  return `${pieces
    .slice(0, NAME_MAX_GRAPHEMES - 1)
    .map((piece) => piece.segment)
    .join("")}…`;
}

function kindWord(tag: string, role: string | undefined): string {
  switch ((role ?? tag).toLowerCase()) {
    case "img":
    case "image":
    case "picture":
    case "svg":
    case "canvas":
    case "figure":
      return uiText("design.select.kindImage");
    case "video":
      return uiText("design.select.kindVideo");
    case "input":
    case "textarea":
    case "select":
    case "textbox":
    case "searchbox":
    case "combobox":
      return uiText("design.select.kindField");
    case "button":
      return uiText("design.select.kindButton");
    case "a":
    case "link":
      return uiText("design.select.kindLink");
    default:
      return uiText("design.select.kindOther");
  }
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** `element` is page data: read tolerantly. */
export function pickedElementName(element: unknown): string {
  const facts =
    typeof element === "object" && element !== null ? (element as Record<string, unknown>) : {};
  const rawAttributes = facts.attributes;
  const attributes =
    typeof rawAttributes === "object" && rawAttributes !== null
      ? (rawAttributes as Record<string, unknown>)
      : {};
  const candidates = [
    str(facts.name),
    str(facts.text),
    str(attributes["aria-label"]),
    str(attributes.alt),
    str(attributes.title),
    str(attributes.placeholder)
  ];
  for (const candidate of candidates) {
    const shown = candidate?.split(/\s+/u).filter(Boolean).join(" ");
    if (shown) return clip(shown);
  }
  return kindWord(str(facts.tag) ?? "", str(facts.role));
}
