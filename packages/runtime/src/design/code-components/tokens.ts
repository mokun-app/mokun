import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { findWorkspaceFiles } from "../../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { declarationsOf, styleRules } from "../../utils/css-rules.js";
import { contrastRatio } from "../../utils/design-system-contrast.js";
import { parseDesignTokensCss } from "../design-system-tokens.js";
import { tokenKind } from "../design-tokens.js";

/**
 * The custom properties a codebase's stylesheets declare, as the list-shaped
 * `tokens.json` the design-system reader already prints (`design-system-tokens.ts`):
 * every token `{ name, value, usage }`, with a dark value where a
 * `prefers-color-scheme: dark` block overrides it. `usage` says where the
 * stylesheets use the token — per CSS property group, counted over rules — and
 * a text color used on a background it cannot be read on (below the WCAG body
 * text bar, in any theme) carries the pair and its ratio. Nothing here rewrites
 * a value; `tokens.css` stays the contract pages read.
 */

/**
 * Stylesheets read, and bytes of each.
 * @provenance cap
 */
const MAX_SHEETS = 400;
/** @provenance cap */
export const MAX_SHEET_BYTES = 512 * 1024;
/**
 * Tokens written.
 * @provenance cap
 */
const MAX_TOKENS = 400;
/**
 * WCAG 2.x AA contrast of normal text.
 * @provenance external
 */
const BODY_BAR = 4.5;
/**
 * Usage groups and contrast flags told per token.
 * @provenance cap
 */
const MAX_USAGE_GROUPS = 3;
/** @provenance cap */
const MAX_FLAGS = 2;

type Theme = "light" | "dark";
type Rgb = readonly [number, number, number];

const ROOT = /^(?::root|html)$/i;
const DARK_QUERY = /prefers-color-scheme\s*:\s*dark/i;
const VAR_REF = /var\(\s*--([\w-]+)/g;

export interface CodeTokens {
  /** The `tokens.json` document. */
  json: Record<string, unknown>;
  count: number;
  /** Tokens carrying a contrast flag. */
  flagged: number;
}

/** What a declaration's property uses a value for. */
function groupOf(property: string): string {
  const name = property.toLowerCase();
  if (name === "color") return "text color";
  if (name.startsWith("background")) return "background";
  if (name.includes("radius")) return "corner radius";
  if (name.startsWith("border") || name.startsWith("outline")) return "border";
  if (name === "fill" || name === "stroke") return "icon";
  if (name.includes("shadow")) return "shadow";
  if (/^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left)/.test(name))
    return "spacing";
  if (
    name.startsWith("font") ||
    name.startsWith("line-height") ||
    name.startsWith("letter-spacing")
  )
    return "type";
  if (/^(?:width|height|min-|max-)/.test(name)) return "size";
  return name;
}

function rgbOf(value: string): Rgb | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((d) => d + d).join("") : hex[1]!;
    const int = Number.parseInt(digits, 16);
    return [((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255];
  }
  const fn = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)$/i.exec(value.trim());
  return fn ? [Number(fn[1]) / 255, Number(fn[2]) / 255, Number(fn[3]) / 255] : null;
}

interface Declared {
  values: Partial<Record<Theme, string>>;
  groups: Map<string, number>;
  referencedBy: number;
  flags: string[];
}

export interface SheetFile {
  /** Path below the codebase root, `/`-separated. */
  file: string;
  text: string;
}

/** The codebase's stylesheets (bounded), in path order, with their paths. */
export async function readSheetFiles(root: string): Promise<SheetFile[]> {
  const files = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_SHEETS,
    filePattern: /\.css$/i
  });
  const sheets: SheetFile[] = [];
  for (const file of files) {
    try {
      const abs = path.join(root, file);
      if ((await stat(abs)).size <= MAX_SHEET_BYTES) {
        sheets.push({ file, text: await readFile(abs, "utf8") });
      }
    } catch (error) {
      noteSuppressedError("design-code-components.tokens.read", error, "probe");
    }
  }
  return sheets;
}

/** The text of each stylesheet of the codebase. */
export async function readSheets(root: string): Promise<string[]> {
  return (await readSheetFiles(root)).map((sheet) => sheet.text);
}

/** The sheets that declare custom properties on the root: the ones pages load for their tokens. */
export const tokenSheets = (sheets: readonly string[]): string[] =>
  sheets.filter((sheet) => declare([sheet]).size > 0);

function declare(sheets: readonly string[]): Map<string, Declared> {
  const declared = new Map<string, Declared>();
  for (const sheet of sheets) {
    for (const block of parseDesignTokensCss(sheet)) {
      const last = block.path[block.path.length - 1] ?? "";
      const theme: Theme | null =
        block.path.length === 1 && ROOT.test(last)
          ? "light"
          : block.path.length === 2 && DARK_QUERY.test(block.path[0]!) && ROOT.test(last)
            ? "dark"
            : null;
      if (!theme) continue;
      for (const [name, value] of block.vars) {
        const entry: Declared = declared.get(name) ?? {
          values: {},
          groups: new Map(),
          referencedBy: 0,
          flags: []
        };
        entry.values[theme] ??= value;
        declared.set(name, entry);
      }
    }
  }
  return declared;
}

/** The value of `--name` in a theme, `var()` chains followed. */
function resolved(
  declared: ReadonlyMap<string, Declared>,
  name: string,
  theme: Theme,
  depth = 0
): string | null {
  const entry = declared.get(name);
  const value = entry?.values[theme] ?? entry?.values.light;
  if (!value) return null;
  const alias = /^var\(\s*--([\w-]+)\s*(?:,[^)]*)?\)$/.exec(value.trim());
  if (!alias) return value;
  return depth < 5 ? resolved(declared, alias[1]!, theme, depth + 1) : null;
}

interface Pair {
  fg: string;
  bg: string;
  rules: number;
}

/** What one side of a pair is: a token name, or a color written out. */
const sideOf = (value: string): string => {
  const ref = /^var\(\s*--([\w-]+)\s*(?:,[^)]*)?\)$/.exec(value.trim());
  return ref ? `--${ref[1]}` : value.trim();
};

function countUsage(sheets: readonly string[], declared: Map<string, Declared>): Map<string, Pair> {
  const pairs = new Map<string, Pair>();
  for (const sheet of sheets) {
    for (const rule of styleRules(sheet, (prelude) =>
      /^@(?:layer|media|supports)\b/i.test(prelude)
    )) {
      let fg: string | undefined;
      let bg: string | undefined;
      for (const declaration of declarationsOf(rule.body)) {
        const colon = declaration.indexOf(":");
        if (colon < 0) continue;
        const property = declaration.slice(0, colon).trim();
        const value = declaration
          .slice(colon + 1)
          .replace(/\s*!important$/i, "")
          .trim();
        if (property.startsWith("--")) {
          for (const match of value.matchAll(VAR_REF)) {
            const target = declared.get(match[1]!);
            if (target) target.referencedBy += 1;
          }
          continue;
        }
        for (const match of value.matchAll(VAR_REF)) {
          const target = declared.get(match[1]!);
          if (target)
            target.groups.set(groupOf(property), (target.groups.get(groupOf(property)) ?? 0) + 1);
        }
        if (property.toLowerCase() === "color") fg = value;
        else if (/^background(?:-color)?$/i.test(property)) bg = value;
      }
      if (fg === undefined || bg === undefined) continue;
      const key = `${sideOf(fg)}\0${sideOf(bg)}`;
      const known = pairs.get(key) ?? { fg: sideOf(fg), bg: sideOf(bg), rules: 0 };
      known.rules += 1;
      pairs.set(key, known);
    }
  }
  return pairs;
}

function flagPairs(declared: Map<string, Declared>, pairs: ReadonlyMap<string, Pair>): void {
  const colorOf = (side: string, theme: Theme): Rgb | null =>
    rgbOf(side.startsWith("--") ? (resolved(declared, side.slice(2), theme) ?? "") : side);
  for (const pair of pairs.values()) {
    if (!pair.fg.startsWith("--")) continue;
    const worst = (["light", "dark"] as const).flatMap((theme) => {
      const fg = colorOf(pair.fg, theme);
      const bg = colorOf(pair.bg, theme);
      return fg && bg ? [{ theme, ratio: contrastRatio(fg, bg) }] : [];
    });
    const failing = worst
      .filter((entry) => entry.ratio < BODY_BAR)
      .sort((a, b) => a.ratio - b.ratio)[0];
    const token = declared.get(pair.fg.slice(2));
    if (!failing || !token || token.flags.length >= MAX_FLAGS) continue;
    token.flags.push(
      `${failing.ratio.toFixed(1)}:1 on ${pair.bg}${worst.length > 1 ? ` (${failing.theme})` : ""} in ${pair.rules} ${pair.rules === 1 ? "rule" : "rules"}, below ${BODY_BAR}:1`
    );
  }
}

function usageText(entry: Declared): string {
  const groups = [...entry.groups]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_USAGE_GROUPS)
    .map(([group, count]) => `${group} ×${count}`);
  const used =
    groups.length > 0
      ? `used for ${groups.join(", ")}`
      : entry.referencedBy > 0
        ? "referenced by other tokens"
        : "declared, not used by a rule";
  return entry.flags.length > 0 ? `${used}; contrast ${entry.flags.join("; ")}` : used;
}

function familyOf(entry: Declared): string {
  const value = entry.values.light ?? entry.values.dark ?? "";
  const kind = tokenKind(value);
  if (kind === "color") return "color";
  if (kind !== "length") return "other";
  const top = [...entry.groups].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top === "corner radius" ? "radius" : top === "spacing" ? "spacing" : "size";
}

/** The codebase's stylesheet tokens as a `tokens.json` document; null when it declares none. */
export function readCodeTokens(sheets: readonly string[]): CodeTokens | null {
  const declared = declare(sheets);
  if (declared.size === 0) return null;
  flagPairs(declared, countUsage(sheets, declared));
  const families = new Map<
    string,
    Array<{ name: string; value: string | Record<string, string>; usage: string }>
  >();
  let hasDark = false;
  let flagged = 0;
  for (const [name, entry] of [...declared].slice(0, MAX_TOKENS)) {
    const light = entry.values.light;
    const dark = entry.values.dark;
    const value =
      light !== undefined && dark !== undefined ? { light, dark } : (light ?? dark ?? "");
    hasDark ||= typeof value !== "string";
    if (entry.flags.length > 0) flagged += 1;
    const family = familyOf(entry);
    families.set(family, [
      ...(families.get(family) ?? []),
      { name: `--${name}`, value, usage: usageText(entry) }
    ]);
  }
  const json: Record<string, unknown> = {};
  for (const [family, tokens] of families) {
    json[family] =
      family === "color" && hasDark
        ? {
            themes: [
              { id: "light", name: "Light" },
              { id: "dark", name: "Dark" }
            ],
            tokens
          }
        : { tokens };
  }
  return {
    json,
    count: [...families.values()].reduce((sum, list) => sum + list.length, 0),
    flagged
  };
}
