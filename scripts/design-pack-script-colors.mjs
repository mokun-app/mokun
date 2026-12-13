/**
 * The colors a page script paints with, found on the syntax tree: `scriptColorSites(code)` lists
 * every place a color literal sits in a string, with the raw source range to replace.
 *
 *  - `color`  a string (or untagged template) whose whole content is one color: `'#c96442'`,
 *             `` `rgb(1 2 3)` ``. Whatever consumes it takes a resolved color string.
 *  - `alpha`  a template that is one color function with literal channels and a substituted
 *             alpha: `` `rgba(120,170,255,${a})` ``.
 *  - `text`   a color inside longer CSS text: a style attribute or SVG paint attribute of a markup
 *             string, a declaration list (`'border: 1px solid #ddd'`), a CSS value (a gradient).
 *  - `number` a `0xRRGGBB` literal and `vec3` a GLSL `vec3(r, g, b)` in a template: never findings
 *             (a number can be anything), mappable only by a `roles.json` key of that form.
 *
 * Strings that are data rather than paint are skipped by position: object keys, the operands of
 * comparisons and `case`, module specifiers, and the arguments of selector and lookup calls.
 */

import { createRequire } from "node:module";

import { NAMED_COLORS, isBlackOrWhite, paintedColors, parseColor } from "./design-pack-color.mjs";
import { parseCss } from "./design-pack-css.mjs";
import { scanPage } from "./design-pack-page-scan.mjs";

const SELECTOR_CALLS = new Set([
  "querySelector",
  "querySelectorAll",
  "closest",
  "matches",
  "includes",
  "indexOf",
  "startsWith",
  "endsWith",
  "getAttribute",
  "hasAttribute"
]);
const PAINT_PROPERTIES = new Set(["fillStyle", "strokeStyle", "shadowColor"]);
const PRESENTATION = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];
const SUBSTITUTION = "￿";

let typescript;
const loadTypescript = () => (typescript ??= createRequire(import.meta.url)("typescript"));

/** Raw source index of every cooked character of a string body (escapes collapse to their start). */
function cookedMap(raw) {
  const map = [];
  for (let i = 0; i < raw.length; ) {
    if (raw[i] !== "\\") {
      map.push(i++);
      continue;
    }
    const next = raw[i + 1];
    let length = 2;
    let units = 1;
    if (next === "x") length = 4;
    else if (next === "u" && raw[i + 2] === "{") {
      const close = raw.indexOf("}", i);
      length = close - i + 1;
      units = String.fromCodePoint(Number.parseInt(raw.slice(i + 3, close), 16)).length;
    } else if (next === "u") length = 6;
    else if (next === "\n" || next === "\r") {
      length = next === "\r" && raw[i + 2] === "\n" ? 3 : 2;
      units = 0;
    }
    for (let k = 0; k < units; k++) map.push(i);
    i += length;
  }
  map.push(raw.length);
  return map;
}

/** Colors of a CSS declaration list, `[{ start, end, text, color }]` in the list's offsets. */
function declarationColors(text) {
  const items = parseCss(text);
  const valid = (d) => d.kind === "declaration" && /^-{0,2}[A-Za-z][\w-]*$/.test(d.name);
  if (items.length === 0 || !items.every(valid)) return null;
  return items.flatMap((d) =>
    paintedColors(d.name, text.slice(d.valueStart, d.valueEnd)).map((lit) => ({
      ...lit,
      start: d.valueStart + lit.start,
      end: d.valueStart + lit.end
    }))
  );
}

/** Colors in the style and paint attributes of the tags of a markup string. */
function markupColors(text) {
  const out = [];
  for (const tag of scanPage(text).tags) {
    for (const attr of tag.attrs) {
      const inline =
        attr.name === "style"
          ? declarationColors(attr.value)
          : PRESENTATION.includes(attr.name)
            ? paintedColors(attr.name, attr.value)
            : [];
      for (const lit of inline ?? []) {
        out.push({ ...lit, start: attr.valueStart + lit.start, end: attr.valueStart + lit.end });
      }
    }
  }
  return out;
}

/** Colors embedded in longer CSS text; short hex and color names are too often not colors there. */
function embeddedColors(text) {
  if (/<[A-Za-z][^<>]*>/.test(text)) return markupColors(text);
  const declared = declarationColors(text);
  if (declared) return declared;
  const prop = /drop-shadow\(/i.test(text) ? "filter" : "background";
  return paintedColors(prop, text).filter(
    (lit) => !/^#[0-9a-f]{3,4}$/i.test(lit.text) && !NAMED_COLORS.has(lit.text.toLowerCase())
  );
}

/** Whether a string is assigned to a canvas `shadowColor`, where black and white may stay. */
function isShadowColor(ts, node) {
  const parent = node.parent;
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(parent.left) &&
    parent.left.name.text === "shadowColor"
  );
}

/** Whether a string here is painted by the canvas API, where a color name is a color. */
function isPaintSink(ts, node) {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return (
      ts.isPropertyAccessExpression(parent.left) && PAINT_PROPERTIES.has(parent.left.name.text)
    );
  }
  const callee = ts.isCallExpression(parent) ? parent.expression : null;
  return (
    callee !== null &&
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === "addColorStop" &&
    parent.arguments[1] === node
  );
}

/** Whether a string at this position is data (a key, a comparison, a lookup) rather than paint. */
function isDataPosition(ts, node) {
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return true;
  if (ts.isTaggedTemplateExpression(parent)) return true;
  if (ts.isCaseClause(parent) || ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
    return true;
  if (ts.isBinaryExpression(parent)) {
    const kind = parent.operatorToken.kind;
    return [
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken
    ].includes(kind);
  }
  if (!ts.isCallExpression(parent) || !parent.arguments.includes(node)) return false;
  const callee = parent.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.text;
  return SELECTOR_CALLS.has(name);
}

/** `{ body, map }` of a literal piece: the raw text between its delimiters and the cooked map. */
function piece(source, node, end) {
  const body = source.slice(node.getStart() + 1, node.end - end);
  return { body, base: node.getStart() + 1, map: cookedMap(body) };
}

/** Sites of one string or template literal node; `parts` are its pieces, `cooked` the joined text. */
function literalSites(ts, node, source, line) {
  const template = ts.isTemplateExpression(node);
  const pieces = template
    ? [
        { node: node.head, end: 2 },
        ...node.templateSpans.map((s) => ({
          node: s.literal,
          end: ts.isTemplateTail(s.literal) ? 1 : 2
        }))
      ]
    : [{ node, end: 1 }];
  const parts = pieces.map((p) => ({ ...piece(source, p.node, p.end), text: p.node.text }));
  const cooked = parts.map((p) => p.text).join(SUBSTITUTION);
  const whole = { start: node.getStart(), end: node.end, line };
  const color = parts.length === 1 ? parseColor(cooked) : null;
  const named = NAMED_COLORS.has(cooked.trim().toLowerCase());
  if (color && isBlackOrWhite(color) && isShadowColor(ts, node)) return [];
  if (color && (!named || isPaintSink(ts, node)))
    return [{ kind: "color", ...whole, text: cooked, color }];
  const alphaTail = /[,/]\s*\uFFFF\s*\)$/;
  const probe =
    parts.length === 2 && alphaTail.test(cooked)
      ? parseColor(cooked.replace(SUBSTITUTION, "0.5"))
      : null;
  if (probe) {
    const { expression } = node.templateSpans[0];
    const substitution = source.slice(expression.getStart(), expression.end);
    return [
      { kind: "alpha", ...whole, text: cooked, color: { base: probe.base, alpha: 1 }, substitution }
    ];
  }
  const sites = [];
  const locate = (offset) => {
    let at = offset;
    for (const part of parts) {
      if (at <= part.text.length) return { part, at };
      at -= part.text.length + 1;
    }
    return null;
  };
  for (const lit of embeddedColors(cooked)) {
    const from = locate(lit.start);
    const to = locate(lit.end);
    if (!from || from.part !== to?.part) continue;
    sites.push({
      kind: "text",
      start: from.part.base + from.part.map[from.at],
      end: from.part.base + from.part.map[to.at],
      line,
      text: lit.text,
      color: lit.color
    });
  }
  if (template || ts.isNoSubstitutionTemplateLiteral(node)) {
    for (const part of parts) {
      for (const m of part.text.matchAll(/vec3\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g)) {
        sites.push({
          kind: "vec3",
          start: part.base + part.map[m.index],
          end: part.base + part.map[m.index + m[0].length],
          line,
          text: m[0],
          vec: [m[1], m[2], m[3]].map(Number)
        });
      }
    }
  }
  return sites;
}

/**
 * The color sites of a script, in source order; `[]` for code that does not parse as a script
 * with strings. `source` offsets are into `code`.
 */
export function scriptColorSites(code) {
  const ts = loadTypescript();
  const file = ts.createSourceFile("page.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const sites = [];
  const visit = (node) => {
    const line = () => file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    if (ts.isNumericLiteral(node) && /^0x[0-9a-f]{6}$/i.test(node.getText())) {
      sites.push({
        kind: "number",
        start: node.getStart(),
        end: node.end,
        line: line(),
        text: node.getText().toLowerCase()
      });
    } else if (
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node)) &&
      !isDataPosition(ts, node)
    ) {
      sites.push(...literalSites(ts, node, code, line()));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return sites;
}
