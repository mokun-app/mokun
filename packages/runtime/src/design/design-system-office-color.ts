import { THEME_COLOR_SLOTS, type ThemeScheme } from "../tools/office-edit/template-theme.js";

/**
 * One DrawingML color element (`srgbClr`, `schemeClr`, `sysClr`) as a hex
 * color: the base is read directly, through the part's color map into the theme
 * scheme, or from the system color's `lastClr`; then its transforms apply in
 * document order. `lumMod` / `lumOff` / `satMod` / `satOff` work on HSL in
 * sRGB; `tint` / `shade` mix toward white / black in linear light, the way the
 * spec's linear-RGB definition reads. Every other transform (`alpha`, `hue*`,
 * `comp`, …) is ignored, and preset color names (`prstClr`) do not resolve —
 * both approximations leave the painted hue intact, which is what a palette
 * census needs.
 */

export type Rgb = [number, number, number];

/** A transform child of a color element; `val` is a fraction (`val="60000"` → 0.6). */
export interface ColorOp {
  name: string;
  val: number;
}

/** `bg1` / `tx1` / `bg2` / `tx2` → the theme slot a master or override maps them to. */
export type ColorMap = Readonly<Record<string, string>>;

const DEFAULT_MAP: ColorMap = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
const SLOTS: ReadonlySet<string> = new Set(THEME_COLOR_SLOTS);
const SYSTEM_DEFAULTS: Readonly<Record<string, string>> = {
  windowText: "000000",
  window: "FFFFFF"
};

/** The map a master (or an override) declares over the defaults. */
export const withColorMap = (base: ColorMap, declared: ColorMap): ColorMap => ({
  ...DEFAULT_MAP,
  ...base,
  ...declared
});

/** `RRGGBB` of a `schemeClr` value: mapped names go through the map, theme slot names directly. */
export function schemeHex(value: string, scheme: ThemeScheme, map: ColorMap): string | null {
  const slot = value in DEFAULT_MAP ? (map[value] ?? DEFAULT_MAP[value]!) : value;
  return SLOTS.has(slot)
    ? (scheme.colors[slot as (typeof THEME_COLOR_SLOTS)[number]]?.toUpperCase() ?? null)
    : null;
}

/** `RRGGBB` of a system color: its cached `lastClr`, else the well-known two. */
export const systemHex = (lastClr: string | undefined, value: string | undefined): string | null =>
  /^[0-9a-f]{6}$/i.test(lastClr ?? "")
    ? lastClr!.toUpperCase()
    : (SYSTEM_DEFAULTS[value ?? ""] ?? null);

export const rgbOf = (hex: string): Rgb => {
  const int = Number.parseInt(hex, 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
};

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

export const hexOf = (rgb: Rgb): string =>
  rgb
    .map((channel) => clampByte(channel).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

function toHsl([r, g, b]: Rgb): Rgb {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === rn ? ((gn - bn) / d + 6) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function fromHsl([h, s, l]: Rgb): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor((((h % 360) + 360) % 360) / 60);
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x]
  ][sector]!;
  return [(r! + m) * 255, (g! + m) * 255, (b! + m) * 255];
}

const unit = (value: number): number => Math.min(1, Math.max(0, value));
const linear = (byte: number): number => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const gamma = (v: number): number =>
  255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function applyOp(rgb: Rgb, { name, val }: ColorOp): Rgb {
  switch (name) {
    case "lumMod":
    case "lumOff":
    case "satMod":
    case "satOff": {
      const [h, s, l] = toHsl(rgb);
      return fromHsl([
        h,
        name === "satMod" ? unit(s * val) : name === "satOff" ? unit(s + val) : s,
        name === "lumMod" ? unit(l * val) : name === "lumOff" ? unit(l + val) : l
      ]);
    }
    case "tint":
      return rgb.map((byte) => gamma(linear(byte) * val + (1 - val))) as Rgb;
    case "shade":
      return rgb.map((byte) => gamma(linear(byte) * val)) as Rgb;
    default:
      return rgb;
  }
}

/** Transforms in document order over a base color. */
export const applyColorOps = (hex: string, ops: readonly ColorOp[]): string =>
  hexOf(ops.reduce(applyOp, rgbOf(hex)));
