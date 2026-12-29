/**
 * The elements of a page's source that are the same kind as a picked one, and which of them a change to
 * all of them reaches. Same kind: the same tag and the same non-empty set of classes; without classes,
 * the same tag and `role` under a parent of the same tag and class set. Head, scripts, styles,
 * templates and `hidden` subtrees do not count. An element that sets a changed property itself to
 * something else than the picked element did is kept: a difference somebody chose is not overwritten.
 *
 * Pure.
 */

import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import {
  allElements,
  pickerSelectorOf,
  selectElements,
  selectOneElement
} from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { SPACING_SIDES } from "./design-direct-edit.js";
import { DESIGN_ALIKE_MAX_ELEMENTS, EDITABLE_STYLE_PROPERTIES } from "./design-edit-properties.js";
import { refuse, type DesignRefusal } from "./design-error.js";

/** The rules of the edits block: selector → property → value. */
type Rules = ReadonlyMap<string, ReadonlyMap<string, string>>;

export interface AlikeRequest {
  selector: string;
  /** The changes to make (property → value, empty takes the edit back); empty: none yet. */
  props: Readonly<Record<string, string>>;
  /** What the picked element set itself before these changes (`own` of an earlier answer). */
  previous?: Readonly<Record<string, string>> | undefined;
}

export interface AlikeTarget {
  /** The selector the change is written under. */
  selector: string;
  /** Other rules of the edits block that name only this element: the changed properties leave them. */
  shadowed: string[];
}

export type AlikePlan =
  | {
      ok: true;
      /** The elements the change reaches, the picked one first. */
      targets: AlikeTarget[];
      /** Selectors of the alike elements left as they are. */
      kept: string[];
      /** What the picked element sets itself (inline style and edits block). */
      own: Record<string, string>;
    }
  | DesignRefusal;

interface Declared {
  value: string;
  /** An inline `!important`: no rule of the edits block can override it. */
  fixed: boolean;
}

const EXCLUDED_TAGS: ReadonlySet<string> = new Set(["script", "style", "template"]);

const spacingParts = (name: string): string[] =>
  [
    ...SPACING_SIDES,
    "block",
    "inline",
    "block-start",
    "block-end",
    "inline-start",
    "inline-end"
  ].map((side) => `${name}-${side}`);

/** The CSS shorthands around the editable properties, and what each writes of them. */
const SHORTHANDS: ReadonlyMap<string, readonly string[]> = new Map([
  ["margin", spacingParts("margin")],
  ["padding", spacingParts("padding")],
  ["gap", ["row-gap", "column-gap"]],
  [
    "border-radius",
    ["top-left", "top-right", "bottom-right", "bottom-left"].map((at) => `border-${at}-radius`)
  ],
  ["background", ["background-color"]],
  ["font", ["font-size", "font-weight", "line-height"]]
]);

const tracked: ReadonlySet<string> = new Set([
  ...EDITABLE_STYLE_PROPERTIES,
  ...[...SHORTHANDS].flatMap(([name, parts]) => [name, ...parts])
]);

/** A declaration takes back an earlier one of the same property and, as a shorthand, of its parts. */
function declare(found: Map<string, Declared>, name: string, entry: Declared): void {
  for (const written of [name, ...(SHORTHANDS.get(name) ?? [])]) {
    if (entry.fixed || !found.get(written)?.fixed) found.delete(written);
  }
  if (!found.has(name)) found.set(name, entry);
}

/** The declarations that decide `property`: itself, its parts, and a shorthand no later one overrides. */
function deciding(declared: Map<string, Declared>, property: string): string[] {
  const wider = [...SHORTHANDS]
    .filter(([name, parts]) => parts.includes(property) && declared.has(name))
    .map(([name]) => name)
    .filter((name) => !declared.has(property) || declared.get(name)!.fixed);
  return [property, ...(SHORTHANDS.get(property) ?? []), ...wider];
}

const comparable = (value: string | undefined): string | undefined =>
  value
    ?.replace(/\s*!important\s*$/i, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

/** The declarations of a `style` attribute; a `;` inside quotes or brackets belongs to the value. */
function inlineDeclarations(style: string): Map<string, Declared> {
  const found = new Map<string, Declared>();
  const pieces = style.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;"'(])+/g) ?? [];
  for (const piece of pieces) {
    const colon = piece.indexOf(":");
    const name = piece.slice(0, colon).trim().toLowerCase();
    if (colon <= 0 || !tracked.has(name)) continue;
    const value = piece.slice(colon + 1).trim();
    if (!value) continue;
    declare(found, name, { value, fixed: /!important$/i.test(value) });
  }
  return found;
}

const classKey = (el: HtmlElement): string =>
  [...new Set((el.attrs.get("class") ?? "").split(/\s+/).filter(Boolean))].sort().join(" ");

/** What two elements of one kind share; null: nothing to compare by (no element is like it). */
function kindOf(el: HtmlElement): string | null {
  const classes = classKey(el);
  if (classes) return JSON.stringify([el.tag, classes]);
  const parent = el.parent;
  if (!parent || parent.tag === "#document" || parent.tag === "html") return null;
  return JSON.stringify([el.tag, el.attrs.get("role") ?? "", parent.tag, classKey(parent)]);
}

function counts(el: HtmlElement): boolean {
  let inBody = false;
  for (let node: HtmlElement | null = el; node; node = node.parent) {
    if (EXCLUDED_TAGS.has(node.tag) || node.attrs.has("hidden")) return false;
    inBody ||= node !== el && node.tag === "body";
  }
  return inBody;
}

/** The other elements of the page that are the same kind as `picked`, in document order. */
export function alikeElements(root: HtmlElement, picked: HtmlElement): HtmlElement[] {
  const kind = kindOf(picked);
  if (kind === null) return [];
  return allElements(root).filter((el) => el !== picked && counts(el) && kindOf(el) === kind);
}

/** The edits block's selectors that name exactly one element, by that element. */
function ruleKeys(root: HtmlElement, rules: Rules): Map<HtmlElement, string[]> {
  const keys = new Map<HtmlElement, string[]>();
  for (const selector of rules.keys()) {
    const compounds = selector === ":root" ? null : parseEditSelector(selector);
    const matches = compounds ? selectElements(root, compounds) : [];
    if (matches.length !== 1) continue;
    keys.set(matches[0]!, [...(keys.get(matches[0]!) ?? []), selector]);
  }
  return keys;
}

/** What the element sets itself: its inline style, then the edits block's rules over it. */
function ownDeclarations(el: HtmlElement, keys: string[], rules: Rules): Map<string, Declared> {
  const declared = inlineDeclarations(el.attrs.get("style") ?? "");
  for (const key of keys) {
    for (const [name, value] of rules.get(key)!) declare(declared, name, { value, fixed: false });
  }
  return declared;
}

function setDifferently(
  declared: Map<string, Declared>,
  picked: Map<string, Declared>,
  request: AlikeRequest
): boolean {
  return Object.entries(request.props).some(([property, next]) =>
    deciding(declared, property).some((name) => {
      const entry = declared.get(name);
      if (!entry) return false;
      const value = comparable(entry.value);
      if (property.startsWith(name) && value === comparable(next)) return false;
      if (entry.fixed) return true;
      return (
        value !== comparable(picked.get(name)?.value) &&
        value !== comparable(request.previous?.[name])
      );
    })
  );
}

export function planAlikeChange(html: string, rules: Rules, request: AlikeRequest): AlikePlan {
  if (!parseEditSelector(request.selector)) return refuse("edit_not_styleable");
  const root = parseHtmlTree(html);
  const picked = selectOneElement(root, request.selector);
  if (!picked) return refuse("edit_target_missing");
  const alike = alikeElements(root, picked);
  if (alike.length + 1 > DESIGN_ALIKE_MAX_ELEMENTS) {
    return refuse("edit_alike_too_many", { count: DESIGN_ALIKE_MAX_ELEMENTS });
  }
  const keys = ruleKeys(root, rules);
  const declaredBy = (el: HtmlElement) => ownDeclarations(el, keys.get(el) ?? [], rules);
  const own = declaredBy(picked);
  const targets: AlikeTarget[] = [{ selector: request.selector.trim(), shadowed: [] }];
  const kept: string[] = [];
  for (const el of alike) {
    const written = pickerSelectorOf(root, el);
    // A selector the grammar refuses cannot be written: the whole scope is refused, not cut.
    if (!parseEditSelector(written)) return refuse("edit_not_styleable");
    if (setDifferently(declaredBy(el), own, request)) {
      kept.push(written);
      continue;
    }
    const named = keys.get(el) ?? [];
    const selector = named.includes(written) ? written : (named.at(-1) ?? written);
    targets.push({ selector, shadowed: named.filter((key) => key !== selector) });
  }
  return {
    ok: true,
    targets,
    kept,
    own: Object.fromEntries([...own].map(([name, { value }]) => [name, value]))
  };
}
