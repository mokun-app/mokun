import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import type { Node } from "web-tree-sitter";

import { loadRequiredLanguageParsers } from "../../symbols/language-parser.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import { tokenKind } from "../design-tokens.js";
import { trimEnds } from "../../utils/char-trim.js";

/**
 * The token values a web client declares, for deciding whether a native client
 * shares them: CSS custom properties (the `tokens.json` the web importer
 * already built from the stylesheets) and object literals of string / number
 * constants in TypeScript or JavaScript (`export const palette = { ink:
 * "#413427" }`). Each is a name, a kind and a canonical value; nothing here
 * runs the web client.
 */

export interface WebToken {
  /** The identifier the web client writes it as: a custom property (`--ink`) or an object key path (`palette.ink`). */
  name: string;
  /** The member name alone, as written (`ink`). */
  key: string;
  kind: "color" | "length" | "number";
  /** Canonical value (see `canonical`). */
  value: string;
  /** Where it was declared, relative to the codebase, or `stylesheet`. */
  file: string;
  /** The custom property a page reads it as: its own, or the key in kebab case. */
  cssName: string;
}

/**
 * Modules looked at for constants.
 * @provenance cap
 */
const MAX_SCANNED_MODULES = 10_000;
/**
 * Modules parsed for constants.
 * @provenance cap
 */
const MAX_TOKEN_MODULES = 40;
/**
 * Quoted colors that make a module a token file: a palette has several, a component that names one color has one or two.
 * @provenance design
 */
const MIN_COLOR_LITERALS = 3;
const QUOTED_COLOR = /["'`]#[0-9a-f]{6}(?:[0-9a-f]{2})?["'`]/gi;
/**
 * A module larger than this is generated or vendored code, not a token file.
 * @provenance cap
 */
const MAX_TOKEN_MODULE_BYTES = 128 * 1024;
/**
 * Nesting of an object literal read as a token group.
 * @provenance cap
 */
const MAX_GROUP_DEPTH = 3;

const COLOR_HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_FN = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+))?\s*\)$/i;

const hex2 = (n: number): string => n.toString(16).padStart(2, "0");

/**
 * A value in one spelling per meaning: colors as `#rrggbb` (`#rrggbbaa` below full alpha), lengths and numbers as the bare number. Null for any other value.
 */
export function canonical(
  value: string | number
): { kind: WebToken["kind"]; value: string } | null {
  if (typeof value === "number") return { kind: "number", value: String(Number(value.toFixed(3))) };
  const text = value.trim();
  const hex = COLOR_HEX.exec(text);
  if (hex) {
    const digits = hex[1]!.length <= 4 ? [...hex[1]!].map((d) => d + d).join("") : hex[1]!;
    const [rgb, alpha] = [digits.slice(0, 6), digits.slice(6)];
    return {
      kind: "color",
      value: `#${(alpha && alpha.toLowerCase() !== "ff" ? rgb + alpha : rgb).toLowerCase()}`
    };
  }
  const fn = COLOR_FN.exec(text);
  if (fn) {
    const alpha = fn[4] === undefined ? 1 : Number(fn[4]);
    const rgb = [fn[1], fn[2], fn[3]].map((part) => hex2(Math.min(255, Number(part)))).join("");
    return { kind: "color", value: `#${rgb}${alpha < 1 ? hex2(Math.round(alpha * 255)) : ""}` };
  }
  const kind = tokenKind(text);
  if (kind === "length" || kind === "number") {
    const number = Number.parseFloat(text);
    return Number.isFinite(number)
      ? { kind: kind === "length" ? "length" : "number", value: String(Number(number.toFixed(3))) }
      : null;
  }
  return null;
}

/** `a` and `b` are the same value: a length and a bare number with the same digits count as one. */
export function sameValue(
  a: { kind: string; value: string },
  b: { kind: string; value: string }
): boolean {
  const flat = (kind: string): string => (kind === "color" ? "color" : "number");
  return flat(a.kind) === flat(b.kind) && a.value === b.value;
}

/** The identifier in lower-case letters and digits: `windowBackground`, `window-background` and `window_background` are one name. */
export const memberKey = (name: string): string =>
  name
    .replace(/^-+/, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase();

export const kebab = (name: string): string =>
  trimEnds(
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
      .replace(/[^A-Za-z0-9]+/g, "-"),
    "-"
  ).toLowerCase();

/** The tokens of a list-shaped `tokens.json` (`code-components/tokens.ts`): each value, per theme when it has any. */
export function webTokensFromJson(json: Record<string, unknown> | null): WebToken[] {
  const out: WebToken[] = [];
  for (const family of Object.values(json ?? {})) {
    const list = asRecord(family)?.tokens;
    for (const entry of Array.isArray(list) ? list : []) {
      const token = asRecord(entry);
      const name = token?.name;
      if (typeof name !== "string") continue;
      const raw = token?.value;
      const values = typeof raw === "string" ? [raw] : Object.values(asRecord(raw) ?? {});
      for (const value of values) {
        const form = typeof value === "string" ? canonical(value) : null;
        if (form)
          out.push({
            name,
            key: name.replace(/^-+/, ""),
            ...form,
            file: "stylesheet",
            cssName: name
          });
      }
    }
  }
  return out;
}

function literalOf(node: Node | null): string | number | null {
  if (!node) return null;
  if (node.type === "string")
    return node.namedChildren.find((c) => c?.type === "string_fragment")?.text ?? null;
  if (node.type === "number") return Number(node.text);
  if (node.type === "unary_expression" && node.text.startsWith("-")) {
    const inner = literalOf(node.namedChildren[0] ?? null);
    return typeof inner === "number" ? -inner : null;
  }
  return null;
}

function keyOf(node: Node | null): string | null {
  if (!node) return null;
  if (node.type === "property_identifier") return node.text;
  return node.type === "string"
    ? (node.namedChildren.find((c) => c?.type === "string_fragment")?.text ?? null)
    : null;
}

/** The object literal under a constant's initializer, looking through `as const` and `satisfies`. */
function objectOf(node: Node | null): Node | null {
  for (let current = node, depth = 0; current && depth < 4; depth += 1) {
    if (current.type === "object") return current;
    current = current.namedChildren[0] ?? null;
  }
  return null;
}

function collect(
  object: Node,
  trail: string[],
  file: string,
  out: WebToken[],
  depth: number
): void {
  for (const pair of object.namedChildren) {
    if (pair?.type !== "pair") continue;
    const key = keyOf(pair.childForFieldName("key"));
    const value = pair.childForFieldName("value");
    if (!key || !value) continue;
    if (value.type === "object") {
      if (depth < MAX_GROUP_DEPTH) collect(value, [...trail, key], file, out, depth + 1);
      continue;
    }
    const literal = literalOf(value);
    const form = literal === null ? null : canonical(literal);
    if (!form) continue;
    const name = [...trail, key].join(".");
    out.push({ name, key, ...form, file, cssName: `--${kebab(key)}` });
  }
}

/** The constants of a TypeScript / JavaScript module that are objects of colors, lengths and numbers. */
export async function tokensOfModule(file: string, source: string): Promise<WebToken[]> {
  let tree: { rootNode: Node; delete(): void } | null = null;
  try {
    const ext = path.extname(file).toLowerCase().slice(1);
    const parser = (await loadRequiredLanguageParsers([file]))[ext]?.parser;
    tree = parser?.parse(source) ?? null;
    if (!tree) return [];
    const out: WebToken[] = [];
    for (const statement of tree.rootNode.namedChildren) {
      const declaration =
        statement?.type === "export_statement"
          ? (statement.namedChildren.find((c) => c?.type === "lexical_declaration") ?? null)
          : statement;
      if (declaration?.type !== "lexical_declaration") continue;
      for (const declarator of declaration.namedChildren) {
        if (declarator?.type !== "variable_declarator") continue;
        const object = objectOf(declarator.childForFieldName("value"));
        const name = declarator.childForFieldName("name")?.text;
        if (object && name) collect(object, [name], file, out, 0);
      }
    }
    return out;
  } catch (error) {
    noteSuppressedError("design-native-components.web-tokens", error, "best-effort");
    return [];
  } finally {
    tree?.delete();
  }
}

/** The constant tokens of the web client's token modules among `files` (relative paths): the modules that quote several colors. */
export async function readModuleTokens(
  root: string,
  files: readonly string[]
): Promise<WebToken[]> {
  const out: WebToken[] = [];
  let parsed = 0;
  for (const file of files.slice(0, MAX_SCANNED_MODULES)) {
    if (parsed >= MAX_TOKEN_MODULES) break;
    try {
      const abs = path.join(root, file);
      if ((await stat(abs)).size > MAX_TOKEN_MODULE_BYTES) continue;
      const source = await readFile(abs, "utf8");
      if ((source.match(QUOTED_COLOR)?.length ?? 0) < MIN_COLOR_LITERALS) continue;
      parsed += 1;
      out.push(...(await tokensOfModule(file, source)));
    } catch (error) {
      noteSuppressedError("design-native-components.web-tokens.read", error, "probe");
    }
  }
  return out;
}
