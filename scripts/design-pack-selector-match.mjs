/**
 * Matching a CSS selector against the elements of a page's markup, for `roles.json` `contexts`
 * keys that address `style=""` and SVG presentation attributes. The element tree is the runtime's
 * own (`parseHtmlTree`, loaded as TypeScript source), the test of one compound selector is the
 * page-rule matcher of `design-pack-css.mjs`; what is added here is the structure around it:
 * combinators (descendant, `>`, `+`, `~`) and the positional pseudo-classes.
 */
import { matchesElement, splitTopLevel } from "./design-pack-css.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { parseHtmlTree } = await loadRuntimeSource(
  () => import("../packages/runtime/src/utils/html-tree.ts")
);

const POSITIONAL =
  /^(first-child|last-child|only-child|first-of-type|last-of-type|nth-child|nth-of-type)(?:\(([^)]*)\))?/;

/** Every element of the tree by the offset of its `<`: `Map<number, element>`. */
export function elementsByStart(html) {
  const found = new Map();
  const visit = (element) => {
    for (const child of element.children) {
      if (child.kind !== "element") continue;
      found.set(child.start, child);
      visit(child);
    }
  };
  visit(parseHtmlTree(html));
  return found;
}

/**
 * A complex selector as `[{ compound, combinator }]`, left to right; `combinator` (` `, `>`, `+`,
 * `~`) joins the compound to the one before it. Brackets, parentheses and strings stay intact.
 */
function compounds(selector) {
  const parts = [];
  let compound = "";
  let combinator = null;
  let depth = 0;
  let quote = "";
  const flush = () => {
    if (!compound) return;
    parts.push({ compound, combinator: parts.length === 0 ? null : (combinator ?? " ") });
    compound = "";
    combinator = null;
  };
  for (const char of selector.trim()) {
    if (quote) {
      compound += char;
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
      compound += char;
    } else if ("[(".includes(char) || "])".includes(char)) {
      depth += "[(".includes(char) ? 1 : -1;
      compound += char;
    } else if (depth === 0 && (/\s/.test(char) || ">+~".includes(char))) {
      flush();
      if (!/\s/.test(char)) combinator = char;
    } else {
      compound += char;
    }
  }
  flush();
  return parts;
}

/**
 * A selector list in one spelling, so a `roles.json` key and a rule prelude compare equal whatever
 * whitespace they use around commas and combinators: `.a>.b ,.c` and `.a > .b, .c` are one key.
 * Brackets, parentheses and strings stay verbatim.
 */
export function selectorKey(selector) {
  return splitTopLevel(selector.trim())
    .map((complex) => {
      if (/^[>+~]/.test(complex.trim())) return complex.trim().replace(/\s+/g, " ");
      return compounds(complex)
        .map(({ compound, combinator }) =>
          combinator === null
            ? compound
            : `${combinator === " " ? " " : ` ${combinator} `}${compound}`
        )
        .join("");
    })
    .join(", ");
}

/** A compound split into its simple part and the positional pseudo-classes `[{ name, arg }]`; null when a pseudo cannot be read. */
function splitPseudos(compound) {
  let simple = "";
  const pseudos = [];
  let depth = 0;
  let quote = "";
  for (let i = 0; i < compound.length; i++) {
    const char = compound[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[") depth++;
    else if (char === "]") depth--;
    else if (char === ":" && depth === 0 && compound[i + 1] !== ":") {
      const named = POSITIONAL.exec(compound.slice(i + 1));
      if (!named) {
        simple += char;
        continue;
      }
      pseudos.push({ name: named[1], arg: named[2]?.trim() });
      i += named[0].length;
      continue;
    }
    simple += char;
  }
  return { simple, pseudos };
}

/** Whether a 1-based position satisfies an `an+b` expression (`3`, `odd`, `even`, `2n+1`, `-n+3`). */
function nthMatches(position, expression) {
  const text = (expression ?? "").replace(/\s+/g, "").toLowerCase();
  if (text === "odd") return position % 2 === 1;
  if (text === "even") return position % 2 === 0;
  const step = /^([+-]?\d*)n([+-]\d+)?$/.exec(text);
  if (!step) return /^\d+$/.test(text) && Number(text) === position;
  const a = step[1] === "" || step[1] === "+" ? 1 : step[1] === "-" ? -1 : Number(step[1]);
  const b = Number(step[2] ?? 0);
  const n = (position - b) / a;
  return a === 0 ? position === b : Number.isInteger(n) && n >= 0;
}

function pseudoMatches(element, { name, arg }) {
  const siblings = element.parent?.children.filter((child) => child.kind === "element") ?? [
    element
  ];
  const ofType = name.endsWith("-of-type") || name === "nth-of-type";
  const pool = ofType ? siblings.filter((sibling) => sibling.tag === element.tag) : siblings;
  const index = pool.indexOf(element);
  if (name.startsWith("first")) return index === 0;
  if (name.startsWith("last")) return index === pool.length - 1;
  if (name === "only-child") return pool.length === 1;
  return nthMatches(index + 1, arg);
}

function compoundMatches(element, compound) {
  const { simple, pseudos } = splitPseudos(compound);
  const attrs = [...element.attrs].map(([name, value]) => ({ name, value }));
  return (
    (simple === "" || matchesElement(simple, element.tag, attrs)) &&
    pseudos.every((pseudo) => pseudoMatches(element, pseudo))
  );
}

function previousElements(element) {
  const siblings = element.parent?.children.filter((child) => child.kind === "element") ?? [];
  return siblings.slice(0, siblings.indexOf(element)).reverse();
}

function matchesFrom(element, parts, index) {
  const { compound, combinator } = parts[index];
  if (!compoundMatches(element, compound)) return false;
  if (index === 0) return true;
  const before = index - 1;
  const parent = element.parent && element.parent.tag !== "#document" ? element.parent : null;
  if (combinator === ">") return parent !== null && matchesFrom(parent, parts, before);
  if (combinator === "+") {
    const [previous] = previousElements(element);
    return previous !== undefined && matchesFrom(previous, parts, before);
  }
  if (combinator === "~")
    return previousElements(element).some((e) => matchesFrom(e, parts, before));
  for (let up = parent; up; up = up.parent && up.parent.tag !== "#document" ? up.parent : null) {
    if (matchesFrom(up, parts, before)) return true;
  }
  return false;
}

/** Whether an element of `parseHtmlTree` matches a selector list (`.a .b, [x=y] > i:first-child`). */
export function matchesSelector(element, selector) {
  return splitTopLevel(selector).some((complex) => {
    const parts = compounds(complex);
    return parts.length > 0 && matchesFrom(element, parts, parts.length - 1);
  });
}
