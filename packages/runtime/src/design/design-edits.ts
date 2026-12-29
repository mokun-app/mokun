/**
 * Direct edits of a design page by the user (Design tab Edit mode and Tweaks) — written into the page's own
 * source so the agent sees them on its next read:
 *
 * - style changes and design-token (custom property) values are rules in one
 *   `<style id="mokun-design-edits">` block, addressed by the picker's
 *   selector (`design-edit-selector.ts`; `:root` for tokens). The block comes
 *   last in `<head>`: style declarations are `!important`, so they win over the
 *   page's own rules; a token is a plain `:root` declaration that wins by
 *   coming later, so themes with a more specific rule keep their own values.
 * - a text change replaces the text node of the picked element
 *   (`design-text-edit.ts`); anything it cannot place is refused with the
 *   reason (ask the agent instead).
 * - a notes edit rewrites the speaker notes of one deck slide
 *   (`design-deck-notes-edit.ts`).
 * - an image edit (`design-image-edit.ts`) sets the file or the alt text of a
 *   picked `<img>`; its fit is a style rule (`object-fit`).
 * - a style change with `alike` goes to every element of the same kind (`design-alike-elements.ts`);
 * - direct manipulation (`design-direct-edit.ts`): spacing, resize and align
 *   are style rules of the same block (`design-direct-edits.ts`); reorder moves
 *   the element in the source (`design-reorder.ts`) and keeps the block's
 *   position-based selectors on their elements;
 * - the slide strip deletes and duplicates deck slides (`design-slide-edit.ts`),
 *   with the block's rules following them the same way.
 *
 * Pure string functions.
 */

import { isBalancedCssValue, isSafeCssPiece } from "../tools/chart/design-css-value.js";
import { SPACING_SIDES, type DirectEdit, type SlideEdit } from "./design-direct-edit.js";
import { planAlikeChange } from "./design-alike-elements.js";
import { editDeckSlides } from "./design-slide-edit.js";
import { directEditPatches } from "./design-direct-edits.js";
import { DESIGN_EDITS_STYLE_ID, EDITABLE_STYLE_PROPERTIES } from "./design-edit-properties.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { refuse, type DesignRefusal } from "./design-error.js";
import { setRootAttribute } from "./design-html-attribute.js";
import { readRootAttributes } from "../utils/html-root-attributes.js";
import { documentParts, parseHtmlTree } from "../utils/html-tree.js";
import { reorderSiblings } from "./design-reorder.js";
import { selectElements } from "../tools/artifact/design-html-select.js";
import { isSystemSwitchToken } from "./design-system-marker.js";
import {
  editAttribute,
  editImage,
  type AttributeEdit,
  type ImageEdit
} from "./design-image-edit.js";
import { editDeckNotes } from "./design-deck-notes-edit.js";
import { editText, type TextEdit, type TextRunsEdit } from "./design-text-edit.js";
import {
  parseDesignTweaks,
  resolveTweakEdit,
  tweakValueOf,
  type DesignPageTweak
} from "./design-tweaks.js";
import {
  pageStylesheets,
  cascadedRootProperties,
  tokenKind,
  type DesignToken
} from "./design-tokens.js";

export { DESIGN_EDITS_STYLE_ID, EDITABLE_STYLE_PROPERTIES };
export type { DesignToken, DesignTokenKind } from "./design-tokens.js";

export type DesignEdit =
  | StyleEdit
  | ({ kind: "text" } & TextEdit)
  | ({ kind: "text" } & TextRunsEdit)
  | { kind: "tokens"; vars: Record<string, string> }
  | { kind: "tweak"; id: string; value: string | number | boolean }
  | { kind: "notes"; slide: number; notes: string }
  | ImageEdit
  | AttributeEdit
  | SlideEdit
  | DirectEdit;

export type { DirectEdit } from "./design-direct-edit.js";

export interface StyleEdit {
  kind: "style";
  selector: string;
  props: Record<string, string>;
  /** Put the props on every element of the same kind that does not set them differently. */
  alike?: true;
  /** `alike`: what the picked element set itself before these changes. */
  previous?: Record<string, string>;
}

export type DesignEditResult = { ok: true; html: string } | DesignRefusal;

/** One rule of the edits block: selector → property → value (order kept). */
export type EditRules = Map<string, Map<string, string>>;

const BLOCK_PATTERN = new RegExp(
  `<style\\s+id=["']${DESIGN_EDITS_STYLE_ID}["'][^>]*>([\\s\\S]*?)</style>\\s*`,
  "i"
);

/** One rule of an edits block body with where it sits in that body (`start` at its selector, `end` after its `}`). */
export interface EditRuleSpan {
  selector: string;
  props: Map<string, string>;
  start: number;
  end: number;
}

export function parseEditRuleBody(body: string): EditRuleSpan[] {
  const spans: EditRuleSpan[] = [];
  for (const match of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1]!.trim();
    const props = new Map<string, string>();
    for (const declaration of match[2]!.split(";")) {
      const colon = declaration.indexOf(":");
      if (colon <= 0) continue;
      const name = declaration.slice(0, colon).trim();
      const value = declaration
        .slice(colon + 1)
        .replace(/!important\s*$/i, "")
        .trim();
      if (name && value) props.set(name, value);
    }
    if (!selector || props.size === 0) continue;
    const start = match.index + (match[1]!.length - match[1]!.trimStart().length);
    spans.push({ selector, props, start, end: match.index + match[0].length });
  }
  return spans;
}

export function readEditRules(html: string): EditRules {
  const body = BLOCK_PATTERN.exec(html)?.[1] ?? "";
  return new Map(parseEditRuleBody(body).map((span) => [span.selector, span.props]));
}

/** The rules as CSS text (also what the live preview injects). */
export function renderEditRules(rules: EditRules): string {
  return [...rules]
    .map(
      ([selector, props]) =>
        `${selector} { ${[...props].map(([name, value]) => `${name}: ${value}${name.startsWith("--") ? "" : " !important"};`).join(" ")} }`
    )
    .join("\n");
}

/** Replace (or insert, last in `<head>`) the edits block; no rules removes it. */
export function writeEditRules(html: string, rules: EditRules): string {
  const without = html.replace(BLOCK_PATTERN, "");
  if (rules.size === 0) return without;
  const block = `<style id="${DESIGN_EDITS_STYLE_ID}">\n${renderEditRules(rules)}\n</style>\n`;
  const { head, body } = documentParts(without);
  const at = head ? head.contentEnd : body ? body.contentStart : 0;
  return without.slice(0, at) + block + without.slice(at);
}

function mergeRule(
  rules: EditRules,
  selector: string,
  props: Record<string, string>
): EditRules | DesignRefusal {
  const next: EditRules = new Map([...rules].map(([key, value]) => [key, new Map(value)]));
  const rule = next.get(selector) ?? new Map<string, string>();
  for (const [name, raw] of Object.entries(props)) {
    // The rule adds `!important` itself.
    const value = raw.replace(/\s*!important\s*$/i, "").trim();
    // An empty value takes the edit back.
    if (!value && !raw.trim()) {
      rule.delete(name);
      continue;
    }
    if (!isSafeCssPiece(value) || !isBalancedCssValue(value)) {
      return refuse("edit_value_refused", { value: raw.trim() });
    }
    // A shorthand takes back its sides; a side is written after the shorthand so it wins.
    if (name === "margin" || name === "padding") {
      for (const side of SPACING_SIDES) rule.delete(`${name}-${side}`);
    }
    rule.delete(name);
    rule.set(name, value);
  }
  if (rule.size === 0) next.delete(selector);
  else next.set(selector, rule);
  return next;
}

function applyStyle(html: string, edit: StyleEdit): DesignEditResult {
  const compounds = parseEditSelector(edit.selector);
  if (!compounds) return refuse("edit_not_styleable");
  const refused = Object.keys(edit.props).find(
    (name) => !(EDITABLE_STYLE_PROPERTIES as readonly string[]).includes(name)
  );
  if (refused) return refuse("edit_property_refused", { property: refused });
  if (edit.alike) return applyAlikeStyle(html, edit);
  // A selector that names nothing in the source (a script-built element, a
  // selector relative to a shadow root) would style whatever else matches.
  const adds = Object.values(edit.props).some((value) => value.trim() !== "");
  if (adds && selectElements(parseHtmlTree(html), compounds).length === 0) {
    return refuse("edit_target_missing");
  }
  const merged = mergeRule(readEditRules(html), edit.selector.trim(), edit.props);
  return merged instanceof Map ? { ok: true, html: writeEditRules(html, merged) } : merged;
}

function applyAlikeStyle(html: string, edit: StyleEdit): DesignEditResult {
  let rules = readEditRules(html);
  const planned = planAlikeChange(html, rules, edit);
  if (!planned.ok) return planned;
  const cleared = Object.fromEntries(Object.keys(edit.props).map((name) => [name, ""]));
  for (const { selector, shadowed } of planned.targets) {
    for (const key of shadowed) {
      const merged = mergeRule(rules, key, cleared);
      if (!(merged instanceof Map)) return merged;
      rules = merged;
    }
    const merged = mergeRule(rules, selector, edit.props);
    if (!(merged instanceof Map)) return merged;
    rules = merged;
  }
  return { ok: true, html: writeEditRules(html, rules) };
}

export function applyDesignEdit(html: string, edit: DesignEdit): DesignEditResult {
  switch (edit.kind) {
    case "style":
      return applyStyle(html, edit);
    case "tokens": {
      const refused = Object.keys(edit.vars).find((name) => !/^--[\w-]+$/.test(name));
      if (refused) return refuse("edit_not_a_token", { name: refused });
      const merged = mergeRule(readEditRules(html), ":root", edit.vars);
      return merged instanceof Map ? { ok: true, html: writeEditRules(html, merged) } : merged;
    }
    case "tweak":
      return applyTweak(html, edit);
    case "text":
      return editText(html, edit);
    case "notes":
      return editDeckNotes(html, edit);
    case "slides":
      return applySlides(html, edit);
    case "image":
      return editImage(html, edit);
    case "attribute":
      return editAttribute(html, edit);
    case "reorder":
      return applyReorder(html, edit);
    case "spacing":
    case "resize":
    case "align":
      return applyDirectStyle(html, edit);
  }
}

function applyDirectStyle(
  html: string,
  edit: Exclude<DirectEdit, { kind: "reorder" }>
): DesignEditResult {
  let rules = readEditRules(html);
  const planned = directEditPatches(html, rules, edit);
  if (!planned.ok) return planned;
  for (const { selector, props } of planned.patches) {
    const merged = mergeRule(rules, selector, props);
    if (!(merged instanceof Map)) return merged;
    rules = merged;
  }
  return { ok: true, html: writeEditRules(html, rules) };
}

/** The page after a source change, the edits block's selectors following their elements (none: the rule goes). */
function followRules(html: string, follow: (selector: string) => string[]): string {
  const rules: EditRules = new Map();
  let followed = false;
  for (const [selector, props] of readEditRules(html)) {
    const keys = follow(selector);
    followed ||= keys.length !== 1 || keys[0] !== selector;
    for (const key of keys) rules.set(key, new Map([...(rules.get(key) ?? []), ...props]));
  }
  return followed ? writeEditRules(html, rules) : html;
}

function applyReorder(
  html: string,
  edit: Extract<DirectEdit, { kind: "reorder" }>
): DesignEditResult {
  const moved = reorderSiblings(html, edit);
  if (!moved.ok) return moved;
  return { ok: true, html: followRules(moved.html, (selector) => [moved.moved(selector)]) };
}

function applySlides(html: string, edit: SlideEdit): DesignEditResult {
  const changed = editDeckSlides(html, edit);
  if (!changed.ok) return changed;
  return { ok: true, html: followRules(changed.html, changed.follow) };
}

/** A custom-property tweak is a token edit; an attribute tweak changes the `<html>` start tag. */
function applyTweak(html: string, edit: { id: string; value: unknown }): DesignEditResult {
  const target = resolveTweakEdit(parseDesignTweaks(html), edit);
  if (!target.ok) return target;
  const { tweak, text } = target;
  if (tweak.attribute) return { ok: true, html: setRootAttribute(html, tweak.attribute, text) };
  const merged = mergeRule(readEditRules(html), ":root", { [tweak.var!]: text! });
  return merged instanceof Map ? { ok: true, html: writeEditRules(html, merged) } : merged;
}

/**
 * The page's design tokens, in order, with the user's edits applied: custom
 * properties on the top-level `:root` (or `html`) of its `<style>` blocks and
 * of the local stylesheets `readLinked` can read. A page without any has
 * nothing to tweak.
 */
export function readDesignTokens(
  html: string,
  readLinked?: (href: string) => string | null
): DesignToken[] {
  const edits = readEditRules(html).get(":root") ?? new Map<string, string>();
  const tokens = new Map<string, DesignToken>();
  const sheets = pageStylesheets(html.replace(BLOCK_PATTERN, ""), readLinked);
  for (const [name, value] of cascadedRootProperties(sheets)) {
    if (!isSystemSwitchToken(name)) tokens.set(name, { name, value, kind: tokenKind(value) });
  }
  for (const [name, value] of edits) {
    const known = tokens.get(name);
    if (known) tokens.set(name, { ...known, value, kind: tokenKind(value), edited: true });
  }
  return [...tokens.values()];
}

/**
 * The tweaks the page declares (`design-tweaks.ts`) with the value each has
 * now: a custom property's token value (the user's edits applied, linked
 * stylesheets through `readLinked`) or the `<html>` attribute, else the
 * declared default.
 */
export function readDesignTweaks(
  html: string,
  readLinked?: (href: string) => string | null
): DesignPageTweak[] {
  const declared = parseDesignTweaks(html);
  if (declared.length === 0) return [];
  const tokens = new Map(readDesignTokens(html, readLinked).map((token) => [token.name, token]));
  const attributes = readRootAttributes(html);
  const edits = readEditRules(html).get(":root");
  return declared.map((tweak) => {
    const text = tweak.var
      ? (edits?.get(tweak.var) ?? tokens.get(tweak.var)?.value)
      : attributes.get(tweak.attribute!);
    return { ...tweak, value: tweakValueOf(tweak, text) ?? tweak.default ?? null };
  });
}
