/**
 * CSS reading for the template token contract. The tree of blocks and declarations with source
 * offsets (`parseCss`, so a rewrite splices text instead of re-printing it) is the runtime's own
 * reader, loaded as TypeScript source: the page CSS the runtime parses
 * at run time and the CSS the stager rewrites go through one scanner. What is added here is the
 * contract's view of that tree: root and page rules, font families, edits.
 */
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { findTop, parseCss, skipString, splitTopLevel } = await loadRuntimeSource(
  () => import("../packages/runtime/src/utils/css-rules.ts")
);

export { parseCss, splitTopLevel };

/** Whitespace-separated parts of a value at nesting depth 0 (strings and parentheses intact). */
export function splitWords(value) {
  const words = [];
  let from = -1;
  for (let i = 0; i <= value.length; i++) {
    const c = value[i];
    const space = c === undefined || /\s/.test(c);
    if (from < 0 && !space) from = i;
    if (c === '"' || c === "'") i = skipString(value, i) - 1;
    else if (c === "(") i = findTop(value, i + 1, value.length, ")");
    else if (space && from >= 0) {
      words.push({ text: value.slice(from, i), start: from });
      from = -1;
    }
  }
  return words;
}

/** `@name` of an at-rule prelude, lower-cased, or null for a style rule. */
export const atRuleName = (prelude) => /^@([\w-]+)/.exec(prelude)?.[1].toLowerCase() ?? null;

/** Conditional group rules a style rule may sit in and still be "top level". */
const CONDITIONAL_AT_RULES = new Set(["media", "supports", "container"]);

/** Whether an at-rule name is a `@keyframes` (prefixed variants included). */
export const isKeyframesName = (at) => at === "keyframes" || at?.endsWith("-keyframes");

/**
 * Every style rule with the at-rule preludes around it (outermost first); a keyframe step is one
 * (its ancestors end in the `@keyframes` prelude). Rules that hold descriptors rather than style
 * rules are skipped.
 */
export function styleRules(items, visit, ancestors = []) {
  for (const item of items) {
    if (item.kind !== "block") continue;
    const at = atRuleName(item.prelude);
    if (at === null) visit(item, ancestors);
    else if (!["font-face", "page", "property", "counter-style"].includes(at)) {
      styleRules(item.items, visit, [...ancestors, item.prelude]);
    }
  }
}

const ROOT_COMPOUND = /^(?:html|:root)(?![\w-])/i;

/**
 * Whether a selector targets the document root: `html` / `:root` with any qualifiers, or only
 * `[data-…]` attribute selectors (a theme switch on the root). A class alone is not: it may sit on
 * any element.
 */
export function isRootSelector(selector) {
  const compound = selector.trim().split(/[\s>+~]+(?![^()]*\))/)[0];
  if (compound !== selector.trim()) return false;
  if (ROOT_COMPOUND.test(compound)) return true;
  return /^(?:\[data-[\w-]+[^\]]*\])+$/.test(compound);
}

/** A style rule of the root in the stylesheet's top level (or inside conditional group rules only). */
export function isRootRule(block, ancestors) {
  const selectors = splitTopLevel(block.prelude);
  const top = ancestors.every((prelude) => CONDITIONAL_AT_RULES.has(atRuleName(prelude)));
  return top && selectors.length > 0 && selectors.every(isRootSelector);
}

const QUALIFIER =
  /^(?:\.([\w-]+)|#([\w-]+)|\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*("[^"]*"|'[^']*'|[^\s\]]+?)\s*(?:\s[is])?)?\s*\])/;

const ATTRIBUTE_TEST = {
  "=": (have, want) => have === want,
  "~=": (have, want) => have.split(/\s+/).includes(want),
  "|=": (have, want) => have === want || have.startsWith(`${want}-`),
  "^=": (have, want) => want !== "" && have.startsWith(want),
  "$=": (have, want) => want !== "" && have.endsWith(want),
  "*=": (have, want) => want !== "" && have.includes(want)
};

/**
 * Whether a compound selector (`body.deck[data-theme=ink]`, `.deck`, `:root.dark`) matches an
 * element of the given tag name and attributes `[{ name, value }]`: its type, classes, ids and
 * attribute tests as written. A pseudo-class or anything unreadable matches nothing.
 */
export function matchesElement(compound, tagName, attrs) {
  let rest = compound.trim();
  const type = /^(?:\*|:root|[A-Za-z][\w-]*)/.exec(rest)?.[0];
  if (type) {
    rest = rest.slice(type.length);
    const name = type.toLowerCase();
    if (name !== "*" && name !== tagName && !(name === ":root" && tagName === "html")) return false;
  }
  const value = (name) => attrs.find((attr) => attr.name === name)?.value;
  while (rest) {
    const part = QUALIFIER.exec(rest);
    if (!part) return false;
    rest = rest.slice(part[0].length);
    const [, cls, id, attr, op, raw] = part;
    if (cls) {
      if (!(value("class") ?? "").split(/\s+/).includes(cls)) return false;
    } else if (id) {
      if (value("id") !== id) return false;
    } else {
      const have = value(attr.toLowerCase());
      const want = raw?.replace(/^["']|["']$/g, "");
      if (have === undefined) return false;
      if (op && !ATTRIBUTE_TEST[op](have, want)) return false;
    }
  }
  return true;
}

/**
 * The `<html>` and `<body>` tags of a page as `{ html, body }` (attribute lists; `[]` when the
 * source has no such tag).
 */
export const pageElements = (tags) => ({
  html: tags.find((tag) => tag.name === "html")?.attrs ?? [],
  body: tags.find((tag) => tag.name === "body")?.attrs ?? []
});

/**
 * Whether a style rule can only match the page's own `<html>` / `<body>` element as written in
 * this page: the document root selectors of `isRootRule`, or `body`, or a compound whose classes,
 * ids and attributes the page's `<html>` / `<body>` tag carries. `body[data-theme=dark]` on a
 * `<body>` without that attribute is a section theme, not a page rule.
 */
export function isPageRule(block, ancestors, page) {
  const selectors = splitTopLevel(block.prelude);
  const top = ancestors.every((prelude) => CONDITIONAL_AT_RULES.has(atRuleName(prelude)));
  const onPage = (selector) =>
    isRootSelector(selector) ||
    (!/[\s>+~]/.test(selector.trim().replace(/\[[^\]]*\]/g, "")) &&
      (matchesElement(selector, "html", page.html) || matchesElement(selector, "body", page.body)));
  return top && selectors.length > 0 && selectors.every(onPage);
}

/** Whether an at-rule prelude is `@layer defaults`. */
export const isDefaultsLayer = (prelude) => /^@layer\s+defaults$/i.test(prelude.trim());

/** Apply `[{ start, end, text }]` edits to `source` (non-overlapping, any order). */
export function applyEdits(source, edits) {
  let out = source;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return out;
}

/** Generic or system stacks: a lone one is fine, and it never counts as a named family. */
export const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
  "inherit",
  "initial",
  "unset",
  "revert"
]);

export const familyKey = (family) =>
  family
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase();

/** The entries of a font family list that name a family (not a generic, not a `var()`). */
export function namedFamilies(list) {
  return splitTopLevel(list).filter(
    (entry) => !GENERIC_FAMILIES.has(familyKey(entry)) && !/^var\(/i.test(entry)
  );
}

const FONT_SIZE =
  /^(?:[+-]?(?:\d+\.?\d*|\.\d+)[a-z%]+|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)(?:\/\S+)?$/i;

/**
 * The part of a declaration value that is a font family list: all of `font-family`, the tail of
 * the `font` shorthand after its size, else null.
 */
export function familyListSpan(prop, value) {
  const name = prop.toLowerCase();
  if (name === "font-family") return { start: 0, end: value.length };
  if (name !== "font") return null;
  const words = splitWords(value);
  const size = words.findIndex((word) => FONT_SIZE.test(word.text));
  const next = words[size + 1];
  return size >= 0 && next ? { start: next.start, end: value.length } : null;
}

/** Names of the custom properties a value reads: `var(--a, var(--b))` → `a`, `b`. */
export const variableReferences = (value) =>
  [...value.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1]);
