import type { ThemeColorSlot, ThemeScheme } from "../office-edit/template-theme.js";
import type {
  OfficeColorUsage,
  UsedColor,
  UsedGradient
} from "../../design/design-system-office-usage.js";
import { chroma, contrast, NEUTRAL_CHROMA, parseCssColor, type FigColor } from "./fig-nodes.js";

/**
 * The color tokens of an imported PowerPoint template, by the rule the Figma
 * import follows (`fig-design-system.ts`): a role is the color the template
 * USES for it, not the slot a theme file names. The theme scheme is often only
 * the Office chart palette while masters and layouts hard-code the brand.
 *
 * - `accent`, `accent-2` … — colorful colors (chroma above the shared neutral
 *   threshold) the census measured, widest painted area first, then most text
 *   runs; a template that paints none keeps its theme accents in scheme order;
 * - `gradient-brand` — the most painted linear gradient that has a colorful stop;
 * - `bg` / `fg` — the master's color map, unless one solid background (or one
 *   text color that reads on it) clearly dominates the painted slides;
 * - `surface`, `fg-2`, `link`, `link-visited` — theme slots through the map;
 * - `chart-1` … `chart-6` — always the theme accents: PowerPoint charts take them;
 * - `accent-on` — whichever of `bg` / `fg` contrasts more with `accent`.
 */

export interface ColorToken {
  name: string;
  value: string;
  usage: string;
}

/** @provenance external */
const ACCENT_COUNT = 6;
/**
 * Painted area (fraction of one slide, averaged over the template's layouts and
 * slides) from which a color counts as used: a title band is 5–15 %, a logo
 * dot well below.
 * @provenance design
 */
const MIN_AREA_SHARE = 0.005;
/**
 * Runs from which a color that paints no area still counts as a brand text
 * color: one stray run is an exception, two are a style.
 * @provenance design
 */
const MIN_TEXT_USES = 2;
/**
 * Fraction of the layouts / slides (backgrounds) or of the readable text runs
 * (text) one color must hold to replace the color map's role.
 * @provenance design
 */
const DOMINANCE = 0.5;
/**
 * WCAG AA for large text: the floor for a measured text color on the background.
 * @provenance external
 */
const MIN_TEXT_CONTRAST = 3;

const hex = (value: string | undefined): string | null => (value ? `#${value}` : null);
const colorOf = (value: string): FigColor | null => parseCssColor(`#${value}`);
const isColorful = (value: string): boolean => {
  const color = colorOf(value);
  return color !== null && chroma(color) > NEUTRAL_CHROMA;
};

/** "41 %": whole percent, one decimal below 10 %. */
export const percentOf = (share: number): string =>
  `${Number((share * 100).toFixed(share < 0.1 ? 1 : 0))} %`;

/** OOXML gradient angle (clockwise from the x axis, 0 = left to right) → CSS angle (0 = up). */
export const cssGradientAngle = (ooxmlDegrees: number): number =>
  (((ooxmlDegrees + 90) % 360) + 360) % 360;

/** The inverse of {@link cssGradientAngle}: CSS angle (0 = up) → OOXML gradient angle. */
export const ooxmlGradientAngle = (cssDegrees: number): number =>
  (((cssDegrees - 90) % 360) + 360) % 360;

export const gradientCss = (gradient: UsedGradient): string =>
  `linear-gradient(${Number(cssGradientAngle(gradient.angle).toFixed(1))}deg, ${gradient.stops
    .map((stop) => `#${stop.color} ${Math.round(stop.pos)}%`)
    .join(", ")})`;

/**
 * The colorful colors the template paints or sets text in, in token order. A
 * color the page or surface owns (a pale tint can read as colorful) is not also
 * an accent; a text color is one only where the template paints areas with it
 * (a dark brand panel), not for setting text in it.
 */
function measuredAccents(
  usage: OfficeColorUsage,
  owned: { surfaces: ReadonlySet<string>; texts: ReadonlySet<string> }
): UsedColor[] {
  return usage.colors
    .filter((entry) => {
      if (owned.surfaces.has(entry.color) || !isColorful(entry.color)) return false;
      const painted = entry.share >= MIN_AREA_SHARE;
      return owned.texts.has(entry.color) ? painted : painted || entry.textUses >= MIN_TEXT_USES;
    })
    .slice(0, ACCENT_COUNT);
}

/** The most painted gradient with a colorful stop, or null. */
export function brandGradient(usage: OfficeColorUsage): UsedGradient | null {
  return (
    usage.gradients.find(
      (gradient) =>
        gradient.share >= MIN_AREA_SHARE && gradient.stops.some((stop) => isColorful(stop.color))
    ) ?? null
  );
}

function accentUsage(entry: UsedColor): string {
  const text = entry.textUses > 0 ? `text color in ${entry.textUses} runs` : "";
  const area =
    entry.share >= MIN_AREA_SHARE
      ? `painted on ${percentOf(entry.share)} of the template's slide area`
      : "";
  const joined = [area, text].filter(Boolean).join("; ");
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** The one background that most layouts and slides paint, when it is not the mapped one. */
function measuredBackground(usage: OfficeColorUsage, mapped: string | undefined): string | null {
  const units = usage.layouts + usage.slides;
  const top = usage.backgrounds[0];
  return top && top.units >= units * DOMINANCE && top.color !== mapped?.toUpperCase()
    ? top.color
    : null;
}

/** The text color most runs use among those that read on `background`, when it dominates. */
function measuredText(usage: OfficeColorUsage, background: string | undefined): UsedColor | null {
  const against = background ? colorOf(background) : null;
  const readable = usage.colors.filter((entry) => {
    const color = colorOf(entry.color);
    return (
      entry.textUses > 0 && color && (!against || contrast(color, against) >= MIN_TEXT_CONTRAST)
    );
  });
  const total = readable.reduce((sum, entry) => sum + entry.textUses, 0);
  const top = readable.reduce<UsedColor | null>(
    (best, entry) => (!best || entry.textUses > best.textUses ? entry : best),
    null
  );
  return top && top.textUses >= total * DOMINANCE ? top : null;
}

/** The background or text color with the stronger contrast against `color`. */
function textOn(color: string, tokens: readonly ColorToken[]): string | null {
  const against = parseCssColor(color);
  const candidates = ["bg", "fg"].flatMap((name) => {
    const value = tokens.find((token) => token.name === name)?.value;
    const parsed = value ? parseCssColor(value) : null;
    return value && parsed ? [{ value, parsed }] : [];
  });
  if (!against || candidates.length === 0) return null;
  return candidates.reduce((best, entry) =>
    contrast(entry.parsed, against) > contrast(best.parsed, against) ? entry : best
  ).value;
}

const ACCENT_SLOTS = Array.from({ length: ACCENT_COUNT }, (_, index) => ({
  slot: `accent${index + 1}` as ThemeColorSlot,
  number: index + 1
}));
const accentName = (number: number): string => (number === 1 ? "accent" : `accent-${number}`);

export interface Palette {
  tokens: ColorToken[];
  /** True when the accents come from what the template paints, not from its theme. */
  measured: boolean;
  layouts: number;
  slides: number;
}

const addToken = (into: ColorToken[], name: string, color: string | null, text: string) => {
  if (color) into.push({ name, value: color, usage: text });
};

/** `bg`, `fg`, `surface`, `fg-2`: theme slots through the color map, `bg` / `fg` replaced by a dominant painted color. */
function surfaceRoles(
  scheme: ThemeScheme,
  colorMap: Record<string, string>,
  usage: OfficeColorUsage
): ColorToken[] {
  const slot = (key: string, fallback: ThemeColorSlot): ThemeColorSlot =>
    (colorMap[key] as ThemeColorSlot | undefined) ?? fallback;
  const roles: ColorToken[] = [];
  for (const [name, key, fallback, role] of [
    ["bg", "bg1", "lt1", "slide background"],
    ["fg", "tx1", "dk1", "text"],
    ["surface", "bg2", "lt2", "secondary background"],
    ["fg-2", "tx2", "dk2", "secondary text"]
  ] as const) {
    const mapped = slot(key, fallback);
    addToken(roles, name, hex(scheme.colors[mapped]), `Theme color ${mapped}: ${role} (${key})`);
  }
  const mappedBg = scheme.colors[slot("bg1", "lt1")];
  const painted = measuredBackground(usage, mappedBg);
  const bgToken = roles.find((token) => token.name === "bg");
  if (painted && bgToken) {
    const count = usage.backgrounds.find((entry) => entry.color === painted)?.units ?? 0;
    bgToken.value = `#${painted}`;
    bgToken.usage = `Slide background: painted on ${count} of ${usage.layouts + usage.slides} layouts and slides (the theme maps bg1 to ${hex(mappedBg) ?? "no color"})`;
  }
  const text = measuredText(usage, bgToken?.value.slice(1));
  const fgToken = roles.find((token) => token.name === "fg");
  if (text && fgToken && text.color !== scheme.colors[slot("tx1", "dk1")]?.toUpperCase()) {
    fgToken.value = `#${text.color}`;
    fgToken.usage = `Most used text color (${text.textUses} runs)`;
  }
  return roles;
}

/** The surface roles first (they own their colors), then the accents, in token order. */
export function buildPalette(
  scheme: ThemeScheme,
  colorMap: Record<string, string>,
  usage: OfficeColorUsage
): Palette {
  const roles = surfaceRoles(scheme, colorMap, usage);
  const colorsOf = (names: readonly string[]) =>
    new Set(
      roles
        .filter((token) => names.includes(token.name))
        .map((token) => token.value.slice(1).toUpperCase())
    );
  const owned = { surfaces: colorsOf(["bg", "surface"]), texts: colorsOf(["fg", "fg-2"]) };
  const measured = measuredAccents(usage, owned);
  const tokens: ColorToken[] = [];
  if (measured.length > 0) {
    measured.forEach((entry, index) =>
      addToken(tokens, accentName(index + 1), `#${entry.color}`, accentUsage(entry))
    );
  } else {
    for (const { slot: accent, number } of ACCENT_SLOTS) {
      addToken(tokens, accentName(number), hex(scheme.colors[accent]), `Theme color ${accent}`);
    }
  }
  const gradient = brandGradient(usage);
  if (gradient) {
    addToken(
      tokens,
      "gradient-brand",
      gradientCss(gradient),
      `Most painted gradient: ${percentOf(gradient.share)} of the template's slide area`
    );
  }
  tokens.push(...roles);
  const accent = tokens.find((token) => token.name === "accent");
  const onAccent = accent && textOn(accent.value, tokens);
  if (onAccent) {
    addToken(
      tokens,
      "accent-on",
      onAccent,
      "Text on the accent: the background or text color with more contrast"
    );
  }
  addToken(tokens, "link", hex(scheme.colors.hlink), "Theme color hlink: hyperlink");
  addToken(
    tokens,
    "link-visited",
    hex(scheme.colors.folHlink),
    "Theme color folHlink: followed hyperlink"
  );
  for (const { slot: accentSlot, number } of ACCENT_SLOTS) {
    addToken(
      tokens,
      `chart-${number}`,
      hex(scheme.colors[accentSlot]),
      `Chart series ${number}: theme ${accentSlot} (PowerPoint charts take theme accent 1 to 6 in order)`
    );
  }
  return {
    tokens,
    measured: measured.length > 0,
    layouts: usage.layouts,
    slides: usage.slides
  };
}

/** README lines of the "Colors" section: the measured palette, the gradient, the chart palette. */
export function paletteLines({ tokens, measured, layouts, slides }: Palette): string[] {
  const rows = tokens.filter((token) => /^(?:accent(?:-\d)?|gradient-brand)$/.test(token.name));
  const charts = tokens.filter((token) => token.name.startsWith("chart-"));
  const sources = `${layouts} ${layouts === 1 ? "layout" : "layouts"}${slides > 0 ? ` and ${slides} ${slides === 1 ? "slide" : "slides"}` : ""}`;
  return [
    "## Colors",
    "",
    measured
      ? `Measured from what the template paints (${sources}), because a theme palette often only serves charts — the brand look is drawn with fixed colors on masters and layouts:`
      : "The template paints no colorful fills of its own, so its theme accents are the palette:",
    "",
    ...rows.map((token) => `- \`${token.name}\` ${token.value} — ${token.usage}`),
    "",
    ...(charts.length > 0
      ? [
          `The theme palette (${charts.map((token) => token.value).join(", ")}) is kept as \`chart-1\` to \`chart-${charts.length}\`: PowerPoint charts use it.`,
          ""
        ]
      : [])
  ];
}
