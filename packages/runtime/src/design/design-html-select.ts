/**
 * Selecting in the element tree (`design-html-tree.ts`): the elements a design
 * edit's selector (`design-edit-selector.ts`) matches, and the text a reader
 * sees.
 */

import {
  parseEditSelector,
  type SelectorCompound,
  type SelectorPart
} from "./design-edit-selector.js";
import { cssEscapeIdentifier } from "../tools/browser-pane/browser-pane-pick-reference.js";
import { RAW_TEXT_TAGS, type HtmlElement, type HtmlText } from "./design-html-tree.js";

const lowerClassList = (el: HtmlElement): string[] =>
  (el.attrs.get("class") ?? "").split(/\s+/).filter(Boolean);

function elementChildren(parent: HtmlElement | null): HtmlElement[] {
  return parent
    ? parent.children.filter((child): child is HtmlElement => child.kind === "element")
    : [];
}

function matchesPart(el: HtmlElement, part: SelectorPart): boolean {
  switch (part.kind) {
    case "type":
      return el.tag === part.name;
    case "id":
      return el.attrs.get("id") === part.value;
    case "class":
      return lowerClassList(el).includes(part.value);
    case "pseudo": {
      const siblings = elementChildren(el.parent);
      const sameType = siblings.filter((sibling) => sibling.tag === el.tag);
      switch (part.pseudo.name) {
        case "root":
          return el.tag === "html";
        case "first-child":
          return siblings[0] === el;
        case "last-child":
          return siblings[siblings.length - 1] === el;
        case "first-of-type":
          return sameType[0] === el;
        case "last-of-type":
          return sameType[sameType.length - 1] === el;
        case "nth-child":
          return siblings[part.pseudo.n - 1] === el;
        case "nth-of-type":
          return sameType[part.pseudo.n - 1] === el;
        default:
          return false;
      }
    }
  }
}

function matchesFrom(
  el: HtmlElement,
  compounds: readonly SelectorCompound[],
  index: number
): boolean {
  const compound = compounds[index]!;
  if (!compound.parts.every((part) => matchesPart(el, part))) return false;
  if (index === 0) return true;
  if (compound.combinator === "child") {
    return (
      el.parent !== null &&
      el.parent.tag !== "#document" &&
      matchesFrom(el.parent, compounds, index - 1)
    );
  }
  for (
    let ancestor = el.parent;
    ancestor && ancestor.tag !== "#document";
    ancestor = ancestor.parent
  ) {
    if (matchesFrom(ancestor, compounds, index - 1)) return true;
  }
  return false;
}

function* walk(el: HtmlElement): Generator<HtmlElement> {
  for (const child of el.children) {
    if (child.kind !== "element") continue;
    yield child;
    yield* walk(child);
  }
}

/** Every element the selector matches, in document order. */
export function selectElements(
  root: HtmlElement,
  compounds: readonly SelectorCompound[]
): HtmlElement[] {
  const found: HtmlElement[] = [];
  for (const el of walk(root)) {
    if (matchesFrom(el, compounds, compounds.length - 1)) found.push(el);
  }
  return found;
}

/** The one element a picker selector names; null when it is no picker selector or names none or several. */
export function selectOneElement(root: HtmlElement, selector: string): HtmlElement | null {
  const compounds = parseEditSelector(selector);
  const matches = compounds ? selectElements(root, compounds) : [];
  return matches.length === 1 ? matches[0]! : null;
}

/** Every text node of the page a reader can see (not script / style content). */
export function visibleTextNodes(root: HtmlElement): HtmlText[] {
  const nodes: HtmlText[] = [];
  const visit = (el: HtmlElement): void => {
    if (RAW_TEXT_TAGS.has(el.tag)) return;
    for (const child of el.children) {
      if (child.kind === "text") nodes.push(child);
      else visit(child);
    }
  };
  visit(root);
  return nodes;
}

/** The element's selector as the page picker writes it: the nearest unique id, else the `nth-of-type` chain from `body`. */
export function pickerSelectorOf(root: HtmlElement, element: HtmlElement): string {
  const idCount = (id: string): number => {
    let count = 0;
    for (const candidate of walk(root)) if (candidate.attrs.get("id") === id) count += 1;
    return count;
  };
  const segments: string[] = [];
  for (
    let node: HtmlElement | null = element;
    node && node.tag !== "#document";
    node = node.parent
  ) {
    const id = node.attrs.get("id");
    if (id && idCount(id) === 1) {
      segments.unshift(`#${cssEscapeIdentifier(id)}`);
      break;
    }
    const sameType = elementChildren(node.parent).filter((sibling) => sibling.tag === node.tag);
    segments.unshift(
      sameType.length > 1 ? `${node.tag}:nth-of-type(${sameType.indexOf(node) + 1})` : node.tag
    );
    if (node.tag === "body") break;
  }
  return segments.join(" > ");
}

/** Every element of the tree, in document order. */
export function allElements(root: HtmlElement): HtmlElement[] {
  return [...walk(root)];
}
