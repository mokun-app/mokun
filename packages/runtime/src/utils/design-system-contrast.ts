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
 * theme block is judged with the roles it inherits from `:root`. The design-pack stager
 * (`scripts/stage-design-pack.mjs`) loads this file as plain Node: keep it free of imports and of
 * syntax that type stripping cannot erase.
 */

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
/**
 * Bisection steps over the OKLCH lightness axis: 2^-20 of the range, far below one 8-bit step.
 * @provenance design
 */
const SEARCH_STEPS = 20;
/**
 * Relative luminance weights of linear sRGB.
 * @provenance external
 */
const LUMINANCE = [0.2126, 0.7152, 0.0722] as const;
/**
 * Linear sRGB to LMS cone response (Ottosson's OKLab).
 * @provenance external
 */
const TO_LMS = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005]
] as const;
/**
 * Cube-rooted LMS to OKLab (Ottosson's OKLab).
 * @provenance external
 */
const TO_LAB = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766]
] as const;
/**
 * OKLab back to cube-rooted LMS (Ottosson's OKLab).
 * @provenance external
 */
const FROM_LAB = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548]
] as const;
/**
 * LMS back to linear sRGB (Ottosson's OKLab).
 * @provenance external
 */
const FROM_LMS = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701]
] as const;

export type Rgb = readonly [number, number, number];
type Matrix = readonly (readonly [number, number, number])[];

const apply = (m: Matrix, v: Rgb): Rgb => [
  m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2],
  m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2],
  m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2]
];
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
const clamp01 = (c: number): number => Math.min(1, Math.max(0, c));

function toOklab(rgb: Rgb): Rgb {
  const lms = apply(TO_LMS, [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]);
  return apply(TO_LAB, [Math.cbrt(lms[0]), Math.cbrt(lms[1]), Math.cbrt(lms[2])]);
}

/** Linear sRGB of an OKLab color, unclamped (outside 0..1 means outside the gamut). */
function fromOklabLinear(lab: Rgb): Rgb {
  const cube = apply(FROM_LAB, lab);
  return apply(FROM_LMS, [cube[0] ** 3, cube[1] ** 3, cube[2] ** 3]);
}

const encode = (linear: Rgb): Rgb => [
  fromLinear(clamp01(linear[0])),
  fromLinear(clamp01(linear[1])),
  fromLinear(clamp01(linear[2]))
];

/** WCAG relative luminance of an opaque sRGB color with channels in 0..1. */
export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  return LUMINANCE[0] * r + LUMINANCE[1] * g + LUMINANCE[2] * b;
}

/** WCAG contrast ratio of two opaque sRGB colors. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number
  ];
  return (hi + 0.05) / (lo + 0.05);
}

const mapRgb = (rgb: Rgb, fn: (channel: number, index: 0 | 1 | 2) => number): Rgb => [
  fn(rgb[0], 0),
  fn(rgb[1], 1),
  fn(rgb[2], 2)
];
const quantize = (rgb: Rgb): Rgb => mapRgb(rgb, (c) => Math.round(clamp01(c) * 255) / 255);
const hex = (rgb: Rgb): string =>
  `#${quantize(rgb)
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;

type Env = ReadonlyMap<string, string>;

/** Top-level comma-separated parts of a function's arguments. */
function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts;
}

/** `{ color, percent }` of one `color-mix()` argument (`var(--fg) 14%`, `black`). */
function mixPart(text: string): { color: string; percent: number | null } {
  const found = /^(.*?)\s+(\d*\.?\d+)%$/.exec(text.trim());
  return found
    ? { color: found[1]!, percent: Number(found[2]) }
    : { color: text.trim(), percent: null };
}

const HEX = /^#([0-9a-f]{3,8})$/i;
const FUNCTIONAL = /^rgba?\(\s*([^)]*)\)$/i;

/**
 * An opaque sRGB color (0..1 channels) from a hex, `rgb()` / `rgba()` (translucent colors are
 * laid over `over`), `black` / `white`, `var(--name)` (read from `env`) or an OKLab / sRGB
 * `color-mix()`; null for anything else.
 */
function parse(value: string, env: Env, over: Rgb | null, depth = 0): Rgb | null {
  const text = value.trim();
  if (depth > 8) return null;
  const word = text.toLowerCase();
  if (word === "black") return [0, 0, 0];
  if (word === "white") return [1, 1, 1];
  const fromVar = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(text);
  if (fromVar) {
    const target = env.get(fromVar[1]!);
    return target === undefined ? null : parse(target, env, over, depth + 1);
  }
  const short = HEX.exec(text)?.[1];
  if (short && [3, 4, 6, 8].includes(short.length)) {
    const full = short.length <= 4 ? [...short].map((c) => c + c).join("") : short;
    const channel = (i: number): number => Number.parseInt(full.slice(i * 2, i * 2 + 2), 16) / 255;
    const alpha = full.length === 8 ? channel(3) : 1;
    return lay([channel(0), channel(1), channel(2)], alpha, over);
  }
  const functional = FUNCTIONAL.exec(text)?.[1];
  if (functional !== undefined) {
    const numbers = functional.split(/[\s,/]+/).filter(Boolean);
    const [r, g, b] = numbers
      .slice(0, 3)
      .map((n) => (n.endsWith("%") ? Number.parseFloat(n) * 2.55 : Number(n)) / 255);
    const a =
      numbers[3] === undefined
        ? 1
        : numbers[3].endsWith("%")
          ? Number.parseFloat(numbers[3]) / 100
          : Number(numbers[3]);
    return [r, g, b].every((c) => Number.isFinite(c)) && Number.isFinite(a)
      ? lay([r!, g!, b!], a, over)
      : null;
  }
  const mix = /^color-mix\(\s*in\s+(oklab|srgb)\s*,([\s\S]*)\)$/i.exec(text);
  if (!mix) return null;
  const [first, second, ...rest] = splitArguments(mix[2]!);
  if (!first || !second || rest.length > 0) return null;
  const [a, b] = [mixPart(first), mixPart(second)];
  const weight = b.percent ?? (a.percent === null ? 50 : 100 - a.percent);
  const [from, to] = [parse(a.color, env, over, depth + 1), parse(b.color, env, over, depth + 1)];
  if (!from || !to) return null;
  const t = weight / 100;
  if (mix[1]!.toLowerCase() === "srgb") {
    return mapRgb(from, (c, i) => c * (1 - t) + to[i] * t);
  }
  const [x, y] = [toOklab(from), toOklab(to)];
  return encode(fromOklabLinear(mapRgb(x, (c, i) => c * (1 - t) + y[i] * t)));
}

const lay = (rgb: Rgb, alpha: number, over: Rgb | null): Rgb | null =>
  alpha >= 1 ? rgb : over ? mapRgb(rgb, (c, i) => c * alpha + over[i] * (1 - alpha)) : null;

/** The color at OKLCH lightness `l` with the hue and (as far as sRGB holds it) the chroma given. */
function atLightness(l: number, chroma: number, hue: number): Rgb {
  const at = (c: number): Rgb => fromOklabLinear([l, c * Math.cos(hue), c * Math.sin(hue)]);
  const inGamut = (rgb: Rgb): boolean => rgb.every((c) => c >= -1e-6 && c <= 1 + 1e-6);
  if (inGamut(at(chroma))) return encode(at(chroma));
  let [lo, hi] = [0, chroma];
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(at(mid))) lo = mid;
    else hi = mid;
  }
  return encode(at(lo));
}

/**
 * The text color nearest in lightness to `text` that reaches `bar` on every ground, moving away
 * from the grounds first and the other way only when that cannot; null when none does.
 */
function lightnessFit(text: Rgb, grounds: Rgb[], bar: number): Rgb | null {
  const [l, a, b] = toOklab(text);
  const chroma = Math.hypot(a, b);
  const hue = Math.atan2(b, a);
  const passes = (rgb: Rgb): boolean =>
    grounds.every((g) => contrastRatio(quantize(rgb), g) >= bar);
  const lighter =
    relativeLuminance(text) >=
    grounds.reduce((sum, g) => sum + relativeLuminance(g), 0) / grounds.length;
  for (const target of lighter ? [1, 0] : [0, 1]) {
    if (!passes(atLightness(target, chroma, hue))) continue;
    let [near, far] = [l, target];
    for (let i = 0; i < SEARCH_STEPS; i++) {
      const mid = (near + far) / 2;
      if (passes(atLightness(mid, chroma, hue))) far = mid;
      else near = mid;
    }
    return quantize(atLightness(far, chroma, hue));
  }
  return null;
}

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
  env: Env,
  over: Rgb | null
): { text: Rgb; grounds: Rgb[] } | null {
  const text = parse(env.get(`--${role.role}`) ?? "", env, over);
  const grounds = role.grounds.flatMap((g) => {
    const value = env.get(`--${g}`);
    return value === undefined ? [] : [parse(value, env, over)];
  });
  if (!text || grounds.length === 0 || grounds.some((g) => g === null)) return null;
  return { text, grounds: grounds as Rgb[] };
}

/** The weakest ratio of `role` over its grounds in `env`. */
function weakest(role: TextRole, env: Env, over: Rgb | null): number {
  const read = readRole(role, env, over);
  return read ? Math.min(...read.grounds.map((g) => contrastRatio(read.text, g))) : 0;
}

/** The repaired value of one failing role, or null when it passes, cannot be judged or cannot be fixed. */
function repairedValue(role: TextRole, env: Env, over: Rgb | null): string | null {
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
      const over = env.has("--bg") ? parse(env.get("--bg")!, env, null) : null;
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
