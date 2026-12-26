import { cssGradientAngle } from "../../tools/artifact/design-system-office-palette.js";
import { cssColor, readColor, type ColorScope, type ColorTokens, type Rgba } from "./colors.js";
import { definition } from "./html.js";
import { degrees, fmt, POSITION_UNIT } from "./units.js";
import {
  EMPTY,
  at,
  attr,
  childElements,
  firstChild,
  localName,
  numAttr,
  type XmlElement
} from "./xml.js";

/**
 * Fills and outlines (`a:solidFill`, `a:gradFill`, `a:ln`, `p:style` references
 * into the theme's format scheme) as a neutral model, then as CSS or SVG paint.
 */

export type Paint =
  | { kind: "none" }
  | { kind: "solid"; color: Rgba }
  | { kind: "gradient"; angle: number; radial: boolean; stops: Array<{ pos: number; color: Rgba }> }
  | { kind: "picture"; embed: string }
  /** A picture fill whose file the caller placed in the design system. */
  | { kind: "image"; url: string }
  | { kind: "unsupported"; what: string };

export interface LineEnd {
  type: string;
  size: string;
}

export interface Stroke {
  /** EMU. */
  width: number;
  paint: Paint;
  /** Dash pattern as multiples of the line width; absent = solid. */
  dash?: number[];
  cap?: "butt" | "round" | "square";
  join?: "round" | "bevel" | "miter";
  head?: LineEnd;
  tail?: LineEnd;
}

/**
 * Width of an outline that names none: PowerPoint's default 0.75 pt line.
 * @provenance external
 */
export const DEFAULT_LINE_EMU = 9_525;

const FILL_NAMES = ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"] as const;

/** Dash patterns of `a:prstDash` in multiples of the line width (ECMA-376 `ST_PresetLineDashVal`). */
const DASHES: Readonly<Record<string, number[]>> = {
  dot: [1, 1],
  dash: [4, 3],
  lgDash: [8, 3],
  dashDot: [4, 3, 1, 3],
  lgDashDot: [8, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDash: [3, 1],
  sysDot: [1, 1],
  sysDashDot: [3, 1, 1, 1],
  sysDashDotDot: [3, 1, 1, 1, 1, 1]
};

function readGradient(element: XmlElement, scope: ColorScope): Paint {
  const stops = childElements(firstChild(element, "gsLst") ?? element, "gs").flatMap((stop) => {
    const color = readColor(stop, scope);
    return color ? [{ pos: (numAttr(stop, "pos") ?? 0) / POSITION_UNIT, color }] : [];
  });
  if (stops.length === 0) return { kind: "none" };
  const lin = firstChild(element, "lin");
  const radial = firstChild(element, "path") !== undefined;
  return { kind: "gradient", angle: degrees(numAttr(lin, "ang") ?? 0), radial, stops };
}

/** The fill a fill element stands for (`solidFill`, `gradFill`, …). */
export function paintOfElement(element: XmlElement, scope: ColorScope): Paint {
  switch (localName(element.name)) {
    case "noFill":
      return { kind: "none" };
    case "solidFill": {
      const color = readColor(element, scope);
      return color ? { kind: "solid", color } : { kind: "none" };
    }
    case "gradFill":
      return readGradient(element, scope);
    case "blipFill": {
      const embed = attr(firstChild(element, "blip") ?? element, "embed");
      return embed ? { kind: "picture", embed } : { kind: "none" };
    }
    default:
      return { kind: "unsupported", what: localName(element.name) };
  }
}

/** The fill a property holder (`spPr`, `bgPr`, `ln`) states, or undefined when it states none. */
export function readPaint(holder: XmlElement | undefined, scope: ColorScope): Paint | undefined {
  const element = childElements(holder ?? EMPTY).find((child) =>
    (FILL_NAMES as readonly string[]).includes(localName(child.name))
  );
  return element ? paintOfElement(element, scope) : undefined;
}

function lineEnd(element: XmlElement | undefined): LineEnd | undefined {
  const type = attr(element ?? EMPTY, "type");
  return element && type && type !== "none"
    ? { type, size: `${attr(element, "w") ?? "med"}/${attr(element, "len") ?? "med"}` }
    : undefined;
}

/** An `a:ln` element over a base outline (its own fields win). */
export function readStroke(
  ln: XmlElement | undefined,
  scope: ColorScope,
  base?: Stroke
): Stroke | undefined {
  if (!ln) return base;
  const paint = readPaint(ln, scope) ?? base?.paint ?? { kind: "none" };
  const dash = attr(firstChild(ln, "prstDash") ?? ln, "val");
  const cap = attr(ln, "cap");
  const head = lineEnd(firstChild(ln, "headEnd")) ?? base?.head;
  const tail = lineEnd(firstChild(ln, "tailEnd")) ?? base?.tail;
  const join = at(ln, "round")
    ? "round"
    : at(ln, "bevel")
      ? "bevel"
      : at(ln, "miter")
        ? "miter"
        : base?.join;
  const dashes = dash === "solid" ? undefined : dash ? DASHES[dash] : base?.dash;
  return {
    width: numAttr(ln, "w") ?? base?.width ?? DEFAULT_LINE_EMU,
    paint,
    ...(dashes ? { dash: dashes } : {}),
    ...(cap
      ? { cap: cap === "rnd" ? "round" : cap === "sq" ? "square" : "butt" }
      : base?.cap
        ? { cap: base.cap }
        : {}),
    ...(join ? { join } : {}),
    ...(head ? { head } : {}),
    ...(tail ? { tail } : {})
  };
}

/** The theme's format scheme: fill, outline and background styles a `p:style` indexes. */
export interface ThemeFormats {
  fills: XmlElement[];
  lines: XmlElement[];
  backgrounds: XmlElement[];
}

export function themeFormats(theme: XmlElement | undefined): ThemeFormats {
  const scheme = at(theme, "themeElements/fmtScheme");
  const list = (name: string) => childElements(firstChild(scheme ?? EMPTY, name) ?? EMPTY);
  return {
    fills: list("fillStyleLst"),
    lines: list("lnStyleLst"),
    backgrounds: list("bgFillStyleLst")
  };
}

/**
 * First index of background fill styles in a `bgRef` / `fillRef` (ECMA-376: 1001 and up).
 * @provenance external
 */
const BACKGROUND_STYLE_BASE = 1001;

/** The fill style `idx` names, its `phClr` taken from `color`; undefined for idx 0. */
export function themeFill(
  formats: ThemeFormats,
  idx: number,
  scope: ColorScope,
  color: Rgba | null
): Paint | undefined {
  const list = idx >= BACKGROUND_STYLE_BASE ? formats.backgrounds : formats.fills;
  const entry = list[idx >= BACKGROUND_STYLE_BASE ? idx - BACKGROUND_STYLE_BASE : idx - 1];
  if (idx <= 0 || !entry) return undefined;
  return paintOfElement(entry, color ? { ...scope, placeholder: color } : scope);
}

/** What a shape's `p:style` supplies: fill, outline and the default text color. */
export interface StyleRefs {
  fill?: Paint;
  stroke?: Stroke;
  fontColor?: Rgba;
}

export function readStyle(
  style: XmlElement | undefined,
  formats: ThemeFormats,
  scope: ColorScope
): StyleRefs {
  if (!style) return {};
  const refs: StyleRefs = {};
  const fillRef = firstChild(style, "fillRef");
  const lnRef = firstChild(style, "lnRef");
  const fontRef = firstChild(style, "fontRef");
  if (fillRef) {
    const fill = themeFill(formats, numAttr(fillRef, "idx") ?? 0, scope, readColor(fillRef, scope));
    if (fill) refs.fill = fill;
  }
  const lineIdx = numAttr(lnRef, "idx") ?? 0;
  const lineStyle = formats.lines[lineIdx - 1];
  const lineColor = readColor(lnRef, scope);
  if (lnRef && lineStyle) {
    const stroke = readStroke(lineStyle, lineColor ? { ...scope, placeholder: lineColor } : scope);
    if (stroke) refs.stroke = stroke;
  }
  const fontColor = readColor(fontRef, scope);
  if (fontColor) refs.fontColor = fontColor;
  return refs;
}

const gradientStops = (stops: Array<{ pos: number; color: Rgba }>, tokens: ColorTokens): string =>
  stops.map((stop) => `${cssColor(stop.color, tokens)} ${fmt(stop.pos)}%`).join(", ");

/** A `background` value for a fill, or undefined when it paints nothing. */
export function cssPaint(paint: Paint | undefined, tokens: ColorTokens): string | undefined {
  if (!paint) return undefined;
  if (paint.kind === "solid") return cssColor(paint.color, tokens);
  if (paint.kind === "image")
    return `url('${paint.url.replace(/['"\\()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}') center / cover no-repeat`;
  if (paint.kind !== "gradient") return undefined;
  return paint.radial
    ? `radial-gradient(circle, ${gradientStops(paint.stops, tokens)})`
    : `linear-gradient(${fmt(cssGradientAngle(paint.angle))}deg, ${gradientStops(paint.stops, tokens)})`;
}

/** An SVG paint (a color or a `url(#id)` with its `<defs>` markup) for a fill in a box of `w` × `h`. */
export function svgPaint(
  paint: Paint | undefined,
  box: { w: number; h: number },
  tokens: ColorTokens
): { value: string; defs: string } {
  if (!paint || (paint.kind !== "solid" && paint.kind !== "gradient"))
    return { value: "none", defs: "" };
  if (paint.kind === "solid") return { value: cssColor(paint.color, tokens), defs: "" };
  const stops = paint.stops
    .map(
      (stop) =>
        `<stop offset="${fmt(stop.pos)}%" style="stop-color:${cssColor(stop.color, tokens)}"/>`
    )
    .join("");
  const gradient = definition("grad", (id) => {
    if (paint.radial) {
      const radius = Math.hypot(box.w, box.h) / 2;
      return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(box.w / 2)}" cy="${fmt(box.h / 2)}" r="${fmt(radius)}">${stops}</radialGradient>`;
    }
    const css = (cssGradientAngle(paint.angle) * Math.PI) / 180;
    const dx = Math.sin(css);
    const dy = -Math.cos(css);
    const half = (Math.abs(box.w * dx) + Math.abs(box.h * dy)) / 2;
    const [cx, cy] = [box.w / 2, box.h / 2];
    return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(cx - dx * half)}" y1="${fmt(cy - dy * half)}" x2="${fmt(cx + dx * half)}" y2="${fmt(cy + dy * half)}">${stops}</linearGradient>`;
  });
  return { value: `url(#${gradient.id})`, defs: gradient.markup };
}
