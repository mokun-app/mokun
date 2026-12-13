import { TAG } from "./design-system-office-xml.js";
import { isInertSvgLogo } from "./design-svg-logo.js";

/**
 * An icon file from a user's presentation, made safe and, when it is drawn in
 * one color, tintable. The file is untrusted and will be inlined into pages, so
 * it passes the same allow-list a captured site logo does
 * (`design-svg-logo.ts`: drawing elements only, no handlers, references only
 * inside the document); what that list rejects drops the icon. A `<style>`
 * block cannot stay (its class rules would reach the page around the inlined
 * icon), so simple class rules become `style` attributes and the `class`
 * attributes go; a block that is not simple drops the icon.
 *
 * Paint is read the way SVG inherits it: a shape's own `fill` / `stroke`
 * (`style` over attribute), else its ancestors', else the default black fill.
 * An icon that paints exactly one color has it rewritten to `currentColor`, so
 * the page's `color` tints it; any gradient, pattern, mask, filter or `<use>`,
 * several colors, or a color form other than hex / `rgb()` / `black` / `white`
 * keeps the file as it is.
 */

export interface PreparedIcon {
  markup: string;
  /** Drawn in one color (or already `currentColor`). */
  monochrome: boolean;
  /** `RRGGBB` of the one color that was rewritten to `currentColor`. */
  color?: string;
}

/**
 * Larger icon files are illustrations or traced artwork, not glyphs.
 * @provenance cap
 */
const MAX_ICON_BYTES = 200_000;

const SHAPES: ReadonlySet<string> = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan"
]);
/** Containers whose shapes are not painted where they stand. */
const UNPAINTED: ReadonlySet<string> = new Set([
  "defs",
  "clippath",
  "mask",
  "pattern",
  "symbol",
  "marker",
  "filter"
]);
/** Elements whose paint this reader does not follow. */
const COMPLEX: ReadonlySet<string> = new Set([
  "lineargradient",
  "radialgradient",
  "pattern",
  "mask",
  "filter",
  "use"
]);
const PAINT_PROPS = ["fill", "stroke"] as const;
const UNKNOWN = "?";
const NAMED: Readonly<Record<string, string>> = { black: "000000", white: "FFFFFF" };

type Attrs = Array<[string, string]>;
interface Tag {
  name: string;
  attrs: Attrs;
  closing: boolean;
  selfClosing: boolean;
}

const ATTRIBUTE = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;

function parseTag(closing: string, name: string, rest: string): Tag {
  const selfClosing = rest.endsWith("/");
  const attrs: Attrs = [];
  if (!closing) {
    for (const [, key, double, single] of (selfClosing ? rest.slice(0, -1) : rest).matchAll(
      ATTRIBUTE
    )) {
      attrs.push([key!, (double ?? single ?? "").replace(/"/g, "'")]);
    }
  }
  return { name, attrs, closing: closing === "/", selfClosing };
}

const renderTag = (tag: Tag): string =>
  tag.closing
    ? `</${tag.name}>`
    : `<${tag.name}${tag.attrs.map(([key, value]) => ` ${key}="${value}"`).join("")}${tag.selfClosing ? "/" : ""}>`;

/** Every tag through `edit` (it returns the tag to write); text between tags is kept. */
const mapTags = (markup: string, edit: (tag: Tag) => Tag): string =>
  markup.replace(TAG, (_all, closing: string, name: string, rest: string) =>
    renderTag(edit(parseTag(closing, name, rest)))
  );

function declarations(style: string): Attrs {
  return style.split(";").flatMap((part): Attrs => {
    const colon = part.indexOf(":");
    return colon > 0
      ? [[part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim()]]
      : [];
  });
}

const declared = (attrs: Attrs, prop: string): string | undefined =>
  declarations(attrs.find(([key]) => key === "style")?.[1] ?? "").find(
    ([key]) => key === prop
  )?.[1] ?? attrs.find(([key]) => key === prop)?.[1];

/** Class rules of the style blocks, or null when any rule is not a plain `.class { declarations }`. */
function classRules(markup: string): Map<string, string> | null {
  const rules = new Map<string, string>();
  for (const block of markup.matchAll(STYLE_BLOCK)) {
    const css = block[1]!
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    if (/[@<&\\]|url\s*\(\s*['"]?\s*[^#'")\s]/i.test(css)) return null;
    if (css.replace(/[^{}]+\{[^{}]*\}/g, "").trim() !== "") return null;
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const selector of selectors!.split(",")) {
        const name = /^\s*\.([A-Za-z_][\w-]*)\s*$/.exec(selector)?.[1];
        if (!name) return null;
        rules.set(name, `${rules.get(name) ?? ""}${body!.trim().replace(/;?$/, ";")}`);
      }
    }
  }
  return rules;
}

/** Style blocks into `style` attributes; `class` attributes go (page CSS must not reach the icon). */
function inlineClasses(markup: string): string | null {
  const rules = classRules(markup);
  if (!rules) return null;
  return mapTags(markup.replace(STYLE_BLOCK, ""), (tag) => {
    if (tag.closing) return tag;
    const classes = (tag.attrs.find(([key]) => key === "class")?.[1] ?? "").split(/\s+/);
    const fromClasses = classes.map((name) => rules.get(name) ?? "").join("");
    const rest = tag.attrs.filter(([key]) => key !== "class");
    const own = rest.find(([key]) => key === "style")?.[1] ?? "";
    return {
      ...tag,
      attrs: [
        ...rest.filter(([key]) => key !== "style"),
        ...(fromClasses || own ? ([["style", `${fromClasses}${own}`]] as Attrs) : [])
      ]
    };
  });
}

const prologueless = (text: string): string =>
  text
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[^>[]*>/gi, "")
    .trim();

/** `RRGGBB`, `none`, `current`, `inherit` or UNKNOWN for a paint value. */
function readPaint(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (value === "none" || value === "transparent") return "none";
  if (value === "currentcolor") return "current";
  if (value === "inherit") return "inherit";
  if (value in NAMED) return NAMED[value]!;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
  if (hex) {
    return (hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex).toUpperCase();
  }
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value);
  if (rgb && rgb.slice(1).every((channel) => Number(channel) <= 255)) {
    return rgb
      .slice(1)
      .map((channel) => Number(channel).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }
  return UNKNOWN;
}

const isColor = (paint: string): boolean => /^[0-9A-F]{6}$/.test(paint);

interface Frame {
  fill: string | undefined;
  stroke: string | undefined;
  unpainted: boolean;
}

interface Census {
  colors: Set<string>;
  complex: boolean;
  /** A shape relies on the default black fill. */
  implicit: boolean;
}

function frameOf(tag: Tag, parent: Frame): Frame {
  const own = (prop: (typeof PAINT_PROPS)[number]) => {
    const raw = declared(tag.attrs, prop);
    const paint = raw === undefined ? undefined : readPaint(raw);
    return paint === "inherit" ? undefined : paint;
  };
  return {
    fill: own("fill") ?? parent.fill,
    stroke: own("stroke") ?? parent.stroke,
    unpainted: parent.unpainted || UNPAINTED.has(tag.name.toLowerCase())
  };
}

function census(markup: string): Census {
  const found: Census = { colors: new Set(), complex: false, implicit: false };
  const stack: Frame[] = [{ fill: undefined, stroke: undefined, unpainted: false }];
  mapTags(markup, (tag) => {
    if (tag.closing) {
      if (stack.length > 1) stack.pop();
      return tag;
    }
    const name = tag.name.toLowerCase();
    const frame = frameOf(tag, stack[stack.length - 1]!);
    if (COMPLEX.has(name)) found.complex = true;
    if (SHAPES.has(name) && !frame.unpainted) {
      const fill = name === "line" ? "none" : frame.fill;
      if (fill === undefined) found.implicit = true;
      for (const paint of [fill ?? "000000", frame.stroke ?? "none"]) {
        if (paint === UNKNOWN) found.complex = true;
        else if (paint !== "none") found.colors.add(paint);
      }
    }
    if (!tag.selfClosing) stack.push(frame);
    return tag;
  });
  return found;
}

/** Every hex paint of `fill` / `stroke` becomes `currentColor`; an implicit black fill is set on the root. */
function tint(markup: string, implicit: boolean): string {
  const retint = (prop: string, value: string): string =>
    (PAINT_PROPS as readonly string[]).includes(prop) && isColor(readPaint(value))
      ? "currentColor"
      : value;
  return mapTags(markup, (tag) => {
    if (tag.closing) return tag;
    const attrs = tag.attrs.map(([key, value]): [string, string] =>
      key === "style"
        ? [
            key,
            declarations(value)
              .map(([prop, v]) => `${prop}:${retint(prop, v)}`)
              .join(";")
          ]
        : [key, retint(key, value)]
    );
    const root = implicit && tag.name.toLowerCase() === "svg";
    return { ...tag, attrs: root ? [...attrs, ["fill", "currentColor"]] : attrs };
  });
}

/** The icon file made safe, tinted when it is one color; null when it cannot be made safe. */
export function prepareIconSvg(bytes: Uint8Array): PreparedIcon | null {
  if (bytes.length > MAX_ICON_BYTES) return null;
  const inlined = inlineClasses(prologueless(new TextDecoder().decode(bytes)));
  if (inlined === null || !/^<svg[\s>]/i.test(inlined)) return null;
  const { colors, complex, implicit } = census(inlined);
  const hexes = [...colors].filter(isColor);
  const mono =
    !complex &&
    ((hexes.length === 1 && colors.size === 1) || (hexes.length === 0 && colors.has("current")));
  const markup = mono && hexes.length === 1 ? tint(inlined, implicit) : inlined;
  if (!isInertSvgLogo(markup)) return null;
  return mono
    ? { markup, monochrome: true, ...(hexes.length === 1 ? { color: hexes[0]! } : {}) }
    : { markup, monochrome: false };
}
