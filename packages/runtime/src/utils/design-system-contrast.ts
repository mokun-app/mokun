/**
 * Whether the text roles of a design system's token stylesheet are readable on the grounds they
 * are drawn on, and the smallest change that makes them so. Roles: `fg`, `fg-2`, `muted` on `bg`,
 * `surface`, `surface-warm` (WCAG AA for body text); `meta`, the faint caption tier, on `bg` and
 * `surface` at the large-text bar; `accent-on` on `accent`, `accent-hover`, `accent-active`.
 * Ground roles (backgrounds, accents, status colors, borders) are never touched.
 *
 * A failing text role moves along OKLCH lightness only, away from its grounds, by the least that
 * reaches the bar on all of them (hue and chroma are kept, chroma is reduced only to stay in
 * sRGB); a failing `accent-on` becomes black or white, whichever reads better on its grounds. Every
 * theme block is judged with the roles it inherits from `:root`.
 */

import { lightnessFit } from "./contrast-lightness-fit.js";
import { parseCssColor, type ColorEnv } from "./css-color-value.js";
import { contrastRatio, hex, type Rgb } from "./srgb-color.js";

/**
 * WCAG 2.x AA contrast of normal text.
 * @provenance external
 */
const BODY_BAR = 4.5;
/**
 * WCAG 2.x AA contrast of large text and graphics.
 * @provenance external
 */
const LARGE_BAR = 3;

/** One role a repair moved, in the block it was written to. */
export interface ContrastRepair {
  block: string;
  role: string;
  before: string;
  after: string;
  /** The weakest ratio over the role's grounds, before and after. */
  ratioBefore: number;
  ratioAfter: number;
  bar: number;
}

interface TextRole {
  role: string;
  grounds: string[];
  bar: number;
}

const TEXT_ROLES: readonly TextRole[] = [
  { role: "fg", grounds: ["bg", "surface", "surface-warm"], bar: BODY_BAR },
  { role: "fg-2", grounds: ["bg", "surface", "surface-warm"], bar: BODY_BAR },
  { role: "muted", grounds: ["bg", "surface", "surface-warm"], bar: BODY_BAR },
  { role: "meta", grounds: ["bg", "surface"], bar: LARGE_BAR },
  { role: "accent-on", grounds: ["accent", "accent-hover", "accent-active"], bar: BODY_BAR }
];
const ALL_ROLES = new Set([
  "bg",
  "surface",
  "surface-warm",
  ...TEXT_ROLES.flatMap((r) => [r.role, ...r.grounds])
]);

const BLOCK = /([^{}]+)\{([^{}]*)\}/g;
const COMMENT = /\/\*[\s\S]*?\*\//g;
const DECLARATION = /(^|[;\s])(--[\w-]+)(\s*:\s*)([^;]*?)(\s*)(?=;|$)/g;

interface Declaration {
  value: string;
  start: number;
  end: number;
}

function declarationsOf(body: string): Map<string, Declaration> {
  const found = new Map<string, Declaration>();
  for (const m of body.matchAll(DECLARATION)) {
    const start = m.index + m[1]!.length + m[2]!.length + m[3]!.length;
    found.set(m[2]!, { value: m[4]!, start, end: start + m[4]!.length });
  }
  return found;
}

/** The role's text color and the grounds it is judged on in `env`; null when one cannot be read. */
function readRole(
  role: TextRole,
  env: ColorEnv,
  over: Rgb | null
): { text: Rgb; grounds: Rgb[] } | null {
  const text = parseCssColor(env.get(`--${role.role}`) ?? "", env, over);
  const grounds = role.grounds.flatMap((g) => {
    const value = env.get(`--${g}`);
    return value === undefined ? [] : [parseCssColor(value, env, over)];
  });
  if (!text || grounds.length === 0 || grounds.some((g) => g === null)) return null;
  return { text, grounds: grounds as Rgb[] };
}

/** The weakest ratio of `role` over its grounds in `env`. */
function weakest(role: TextRole, env: ColorEnv, over: Rgb | null): number {
  const read = readRole(role, env, over);
  return read ? Math.min(...read.grounds.map((g) => contrastRatio(read.text, g))) : 0;
}

/** The repaired value of one failing role, or null when it passes, cannot be judged or cannot be fixed. */
function repairedValue(role: TextRole, env: ColorEnv, over: Rgb | null): string | null {
  const read = readRole(role, env, over);
  if (!read || weakest(role, env, over) >= role.bar) return null;
  if (role.role === "accent-on") {
    const score = (c: Rgb): number => Math.min(...read.grounds.map((g) => contrastRatio(c, g)));
    const [pick, value] = score([1, 1, 1]) >= score([0, 0, 0]) ? [1, "#ffffff"] : [0, "#000000"];
    return score([pick, pick, pick]) > weakest(role, env, over) ? value : null;
  }
  const fit = lightnessFit(read.text, read.grounds, role.bar);
  return fit ? hex(fit) : null;
}

/**
 * A token stylesheet with its failing text roles repaired (see the module comment), and what
 * moved. Stylesheets of flat rule blocks; one that fails nowhere comes back unchanged.
 */
export function repairSystemContrast(css: string): { css: string; repairs: ContrastRepair[] } {
  const masked = css.replace(COMMENT, (comment) => " ".repeat(comment.length));
  const edits: { start: number; end: number; text: string }[] = [];
  const repairs: ContrastRepair[] = [];
  let root: Map<string, string> = new Map();
  const blocks = [...masked.matchAll(BLOCK)].sort(
    (a, b) =>
      Number(a[1]!.trim() !== ":root") - Number(b[1]!.trim() !== ":root") || a.index - b.index
  );
  for (const block of blocks) {
    const selector = block[1]!.trim().replace(/\s+/g, " ");
    const bodyStart = block.index + block[1]!.length + 1;
    const own = declarationsOf(block[2]!);
    if (![...own.keys()].some((name) => ALL_ROLES.has(name.slice(2)))) continue;
    const env = new Map(root);
    for (const [name, declaration] of own) env.set(name, declaration.value);
    const added: string[] = [];
    for (const role of TEXT_ROLES) {
      const over = env.has("--bg") ? parseCssColor(env.get("--bg")!, env, null) : null;
      const value = repairedValue(role, env, over);
      if (value === null) continue;
      const name = `--${role.role}`;
      const before = env.get(name) ?? "";
      const ratioBefore = weakest(role, env, over);
      env.set(name, value);
      const existing = own.get(name);
      if (existing) {
        edits.push({
          start: bodyStart + existing.start,
          end: bodyStart + existing.end,
          text: value
        });
      } else added.push(`${name}: ${value};`);
      repairs.push({
        block: selector,
        role: role.role,
        before,
        after: value,
        ratioBefore: Math.round(ratioBefore * 100) / 100,
        ratioAfter: Math.round(weakest(role, env, over) * 100) / 100,
        bar: role.bar
      });
    }
    if (added.length > 0) {
      const end = bodyStart + block[2]!.length;
      const tail = block[2]!.slice(block[2]!.trimEnd().length);
      const indent = /\n([ \t]*)\S/.exec(block[2]!)?.[1] ?? "";
      const multiline = block[2]!.includes("\n");
      const semicolon = /;\s*$/.test(block[2]!) || block[2]!.trim() === "" ? "" : ";";
      edits.push({
        start: end - tail.length,
        end: end - tail.length,
        text:
          semicolon + added.map((line) => (multiline ? `\n${indent}${line}` : ` ${line}`)).join("")
      });
    }
    if (selector === ":root") root = env;
  }
  let out = css;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return { css: out, repairs };
}
