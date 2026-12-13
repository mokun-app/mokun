import { readColor, type ColorScope, type Rgba } from "./colors.js";
import { readPaint, type Paint } from "./fill.js";
import { EMPTY, at, attr, boolAttr, firstChild, numAttr, type XmlElement } from "./xml.js";

/**
 * Character and paragraph properties as a neutral model with the one merge rule
 * of DrawingML text: a level states only what it changes, so a property set in
 * a more specific level wins and every other one is inherited.
 */

/** CSS generic font families, the fallback a typeface that is not installed ends in. */
export type GenericFamily = "serif" | "sans-serif" | "monospace" | "cursive" | "fantasy";

export interface FontRef {
  typeface: string;
  family?: GenericFamily;
}

const FAMILY_CLASSES: Readonly<Record<number, GenericFamily>> = {
  1: "serif",
  2: "sans-serif",
  3: "monospace",
  4: "cursive",
  5: "fantasy"
};

/**
 * The family class in the high nibble of a `pitchFamily` byte (0x10 roman, 0x20
 * swiss, 0x30 modern, 0x40 script, 0x50 decorative); undefined for any other value.
 */
export const familyOfPitch = (pitchFamily: number | undefined): GenericFamily | undefined =>
  pitchFamily === undefined ? undefined : FAMILY_CLASSES[Math.floor(pitchFamily / 16) % 16];

/** The font a `latin` element names, its family class from the first of `latin` / `ea` / `cs` that states one. */
export function readFontRef(holder: XmlElement | undefined): FontRef | undefined {
  const latin = holder ? firstChild(holder, "latin") : undefined;
  const typeface = latin ? attr(latin, "typeface") : undefined;
  if (!holder || !latin || !typeface) return undefined;
  const pitch = [latin, firstChild(holder, "ea"), firstChild(holder, "cs")]
    .map((element) => numAttr(element, "pitchFamily"))
    .find((value) => value !== undefined);
  const family = familyOfPitch(pitch);
  return { typeface, ...(family ? { family } : {}) };
}

export interface RunProps {
  /** Hundredths of a point. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  cap?: "all" | "small" | "none";
  color?: Rgba;
  /** A gradient the text is filled with (`color` is its first stop); null = a later level states a solid color instead. */
  gradient?: Extract<Paint, { kind: "gradient" }> | null;
  /** The typeface (a name, or a theme reference `+mj-lt` / `+mn-lt`) and the family class its `pitchFamily` gives. */
  font?: FontRef;
  /** Percent of the font size the baseline moves (negative: subscript). */
  baseline?: number;
  /** Letter spacing in hundredths of a point. */
  spacing?: number;
}

export interface BulletProps {
  kind?: "none" | "char" | "auto";
  char?: string;
  /** `a:buFont typeface`: a symbol font changes what `char` means. */
  font?: string;
  /** `a:buAutoNum type`, e.g. `arabicPeriod`. */
  scheme?: string;
  startAt?: number;
  color?: Rgba;
}

export interface ParaProps {
  align?: "l" | "ctr" | "r" | "just" | "dist";
  /** EMU. */
  marginLeft?: number;
  indent?: number;
  /** A multiple of the line advance (`pct`, 1 = single) or an exact height in hundredths of a point. */
  lineSpacing?: { pct?: number; pts?: number };
  spaceBefore?: { pct?: number; pts?: number };
  spaceAfter?: { pct?: number; pts?: number };
  bullet?: BulletProps;
  rtl?: boolean;
  run?: RunProps;
}

/** The object without the keys whose value is undefined. */
const defined = <T extends object>(value: { [K in keyof T]: T[K] | undefined }): T =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;

/** Character properties of an `a:rPr` / `a:defRPr` / `a:endParaRPr`. */
export function readRunProps(element: XmlElement | undefined, scope: ColorScope): RunProps {
  if (!element) return {};
  const underline = attr(element, "u");
  const strike = attr(element, "strike");
  const cap = attr(element, "cap");
  const fill = readPaint(element, scope);
  return defined<RunProps>({
    size: numAttr(element, "sz"),
    bold: boolAttr(element, "b"),
    italic: boolAttr(element, "i"),
    underline: underline === undefined ? undefined : underline !== "none",
    strike: strike === undefined ? undefined : strike !== "noStrike",
    cap: cap === undefined ? undefined : cap === "all" ? "all" : cap === "small" ? "small" : "none",
    color:
      fill?.kind === "solid"
        ? fill.color
        : fill?.kind === "gradient"
          ? fill.stops[0]?.color
          : undefined,
    gradient: fill?.kind === "gradient" ? fill : fill?.kind === "solid" ? null : undefined,
    font: readFontRef(element),
    baseline:
      numAttr(element, "baseline") === undefined ? undefined : numAttr(element, "baseline")! / 1000,
    spacing: numAttr(element, "spc")
  });
}

const spacingOf = (element: XmlElement | undefined): ParaProps["lineSpacing"] => {
  const pct = numAttr(firstChild(element ?? EMPTY, "spcPct"), "val");
  const pts = numAttr(firstChild(element ?? EMPTY, "spcPts"), "val");
  if (pct !== undefined) return { pct: pct / 100_000 };
  return pts !== undefined ? { pts } : undefined;
};

function bulletOf(element: XmlElement, scope: ColorScope): BulletProps | undefined {
  const color = readColor(firstChild(element, "buClr"), scope) ?? undefined;
  const char = attr(firstChild(element, "buChar") ?? element, "char");
  const auto = firstChild(element, "buAutoNum");
  const kind = firstChild(element, "buNone")
    ? "none"
    : firstChild(element, "buChar")
      ? "char"
      : auto
        ? "auto"
        : undefined;
  if (!kind && !color && !firstChild(element, "buFont")) return undefined;
  return defined<BulletProps>({
    kind,
    char: kind === "char" ? char : undefined,
    font: attr(firstChild(element, "buFont") ?? EMPTY, "typeface"),
    scheme: auto ? attr(auto, "type") : undefined,
    startAt: auto ? numAttr(auto, "startAt") : undefined,
    color
  });
}

/** Paragraph properties of an `a:pPr` / `a:lvlNpPr`, with its `defRPr` as `run`. */
export function readParaProps(element: XmlElement | undefined, scope: ColorScope): ParaProps {
  if (!element) return {};
  const algn = attr(element, "algn");
  const run = readRunProps(firstChild(element, "defRPr"), scope);
  const bullet = bulletOf(element, scope);
  return defined<ParaProps>({
    align:
      algn === "l" || algn === "ctr" || algn === "r" || algn === "just" || algn === "dist"
        ? algn
        : undefined,
    marginLeft: numAttr(element, "marL"),
    indent: numAttr(element, "indent"),
    lineSpacing: spacingOf(firstChild(element, "lnSpc")),
    spaceBefore: spacingOf(firstChild(element, "spcBef")),
    spaceAfter: spacingOf(firstChild(element, "spcAft")),
    bullet,
    rtl: boolAttr(element, "rtl"),
    run: Object.keys(run).length > 0 ? run : undefined
  });
}

/** The properties of the level `lvl` (0-based) in a list style (`a:lstStyle`, `p:titleStyle`, `a:defaultTextStyle`). */
export function readLevel(
  listStyle: XmlElement | undefined,
  lvl: number,
  scope: ColorScope
): ParaProps {
  return readParaProps(at(listStyle, `lvl${lvl + 1}pPr`), scope);
}

export const mergeRunProps = (
  base: RunProps | undefined,
  over: RunProps | undefined
): RunProps => ({
  ...base,
  ...over
});

/** `over` on top of `base`: states in `over` win, bullets and run properties merge field by field. */
export function mergeParaProps(base: ParaProps, over: ParaProps): ParaProps {
  const merged: ParaProps = { ...base, ...over };
  if (base.bullet || over.bullet) merged.bullet = { ...base.bullet, ...over.bullet };
  if (base.run || over.run) merged.run = mergeRunProps(base.run, over.run);
  return merged;
}
