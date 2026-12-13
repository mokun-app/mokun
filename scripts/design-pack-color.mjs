/**
 * CSS color literals as the template token contract sees them: where they occur in a value
 * (`findColorLiterals`) and what they are (`parseColor`: a base color plus an alpha), so
 * `#FFF`, `white` and `rgb(255 255 255)` are one color and `rgba(0,0,0,.5)` is black at 50 %.
 */

const NAMED_HEX =
  "aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32";

/** Named CSS colors → `#rrggbb`; `transparent` and `currentColor` are not colors here. */
export const NAMED_COLORS = new Map(
  NAMED_HEX.split(",").map((pair) => {
    const [name, hex] = pair.split(":");
    return [name, `#${hex}`];
  })
);

/** Functions whose arguments are a color when all of them are literal. */
const COLOR_FUNCTIONS = [
  "rgba",
  "rgb",
  "hsla",
  "hsl",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color"
];
const FUNCTION_START = new RegExp(`^(${COLOR_FUNCTIONS.join("|")})\\(`, "i");
const IDENT = /^-{0,2}[A-Za-z_][\w-]*/;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z%]*/i;

const hex2 = (n) =>
  Math.round(Math.max(0, Math.min(255, n)))
    .toString(16)
    .padStart(2, "0");

function parseNumber(token) {
  const value = Number.parseFloat(token);
  return token.endsWith("%") ? value / 100 : value;
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** A trailing alpha that reads a custom property: `/ var(--tw-bg-opacity, 1)`, legacy `, var(--a)`. */
const VARIABLE_ALPHA = /(?:\/|,)\s*(var\(\s*--[\w-]+\s*(?:,[^()]*)?\))\s*$/;

/** Arguments of a color function split into channels and alpha (`/ a` or a legacy fourth value). */
function functionParts(args) {
  const [channelText, slashAlpha] = args.split("/").map((part) => part.trim());
  const channels = channelText.split(/[\s,]+/).filter(Boolean);
  const alphaToken = slashAlpha ?? (channels.length === 4 ? channels.pop() : undefined);
  const alpha = alphaToken === undefined ? 1 : Math.max(0, Math.min(1, parseNumber(alphaToken)));
  return { channels, alpha };
}

/**
 * A color literal as { base, alpha }: `base` is `#rrggbb` for hex, named, `rgb()` and `hsl()`
 * colors and the lower-cased, space-collapsed text for the other functions; null when `text`
 * is no literal color. Literal channels with an alpha that reads a custom property (Tailwind's
 * `rgb(0 0 0 / var(--tw-bg-opacity, 1))`) are a literal at alpha 1 that also carries `alphaVar`,
 * the `var(…)` text.
 */
export function parseColor(text) {
  const color = parseLiteral(text);
  if (!color || !/\)\s*$/.test(text)) return color;
  const variable = VARIABLE_ALPHA.exec(text.slice(text.indexOf("(") + 1, -1).trimEnd());
  return variable ? { ...color, alphaVar: variable[1] } : color;
}

function parseLiteral(text) {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(lower)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    const alpha = full.length === 8 ? Number.parseInt(full.slice(6), 16) / 255 : 1;
    return { base: `#${full.slice(0, 6)}`, alpha: Math.round(alpha * 1000) / 1000 };
  }
  if (NAMED_COLORS.has(lower)) return { base: NAMED_COLORS.get(lower), alpha: 1 };
  const fn = /^([a-z]+)\((.*)\)$/s.exec(lower);
  if (!fn || !FUNCTION_START.test(lower)) return null;
  const args = fn[2].replace(VARIABLE_ALPHA, "");
  if (/var\(|\bfrom\b|\bnone\b|calc\(/.test(args)) return null;
  const { channels, alpha } = functionParts(args);
  if (channels.some((c) => !NUMBER.test(c) && !/^(?:none|\d|\.)/.test(c)) && fn[1] !== "color")
    return null;
  if (fn[1] === "rgb" || fn[1] === "rgba") {
    if (channels.length !== 3) return null;
    const rgb = channels.map((c) =>
      c.endsWith("%") ? parseNumber(c) * 255 : Number.parseFloat(c)
    );
    return { base: `#${rgb.map(hex2).join("")}`, alpha };
  }
  if (fn[1] === "hsl" || fn[1] === "hsla") {
    if (channels.length !== 3) return null;
    const [h, s, l] = channels.map(parseNumber);
    return {
      base: `#${hslToRgb(((h % 360) + 360) % 360, s, l)
        .map(hex2)
        .join("")}`,
      alpha
    };
  }
  return { base: `${fn[1]}(${channels.join(" ")})`, alpha };
}

/**
 * `expr` at `alpha` times its own alpha (a number or a `var()` / `${…}` text). The channels stay
 * the color's even at 0: `color-mix(in srgb, X 0%, transparent)` is transparent *black*, which
 * darkens a canvas gradient toward it (canvas interpolation is not premultiplied) and an SVG one.
 * Everywhere else it computes to the same color string as the mix for any alpha above 0.
 */
export const withAlpha = (expr, alpha) => `color(from ${expr} srgb r g b / calc(alpha * ${alpha}))`;

/** Whether a color is pure black or pure white (shadows may keep those). */
export const isBlackOrWhite = (color) => color.base === "#000000" || color.base === "#ffffff";

function skipString(value, at) {
  const quote = value[at];
  let i = at + 1;
  while (i < value.length && value[i] !== quote) i += value[i] === "\\" ? 2 : 1;
  return i + 1;
}

function matchParen(value, open) {
  let depth = 0;
  for (let i = open; i < value.length; i++) {
    const c = value[i];
    if (c === '"' || c === "'") i = skipString(value, i) - 1;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return value.length;
}

/**
 * Color literals of a declaration value in order: `[{ start, end, text, color }]`. Strings and
 * `url(…)` are skipped; a color function with a variable or a relative origin is no literal.
 */
export function findColorLiterals(value, { named = true } = {}) {
  const out = [];
  for (let i = 0; i < value.length; ) {
    const rest = value.slice(i);
    const c = value[i];
    if (c === '"' || c === "'") {
      i = skipString(value, i);
    } else if (/^url\(/i.test(rest)) {
      i = matchParen(value, i + 3);
    } else if (c === "#") {
      const m = /^#[0-9a-f]+(?![\w-])/i.exec(rest);
      const color = m && parseColor(m[0]);
      if (color) out.push({ start: i, end: i + m[0].length, text: m[0], color });
      i += m ? m[0].length : 1;
    } else if (FUNCTION_START.test(rest)) {
      const end = matchParen(value, i + rest.indexOf("("));
      const color = parseColor(value.slice(i, end));
      if (color) out.push({ start: i, end, text: value.slice(i, end), color });
      i = color ? end : i + rest.indexOf("(") + 1;
    } else if (NUMBER.test(rest) && !/[A-Za-z_-]/.test(value[i - 1] ?? " ")) {
      i += NUMBER.exec(rest)[0].length;
    } else {
      const ident = IDENT.exec(rest)?.[0];
      if (!ident) {
        i++;
        continue;
      }
      const color = named && !value.slice(0, i).endsWith("(--") ? parseColor(ident) : null;
      if (color && NAMED_COLORS.has(ident.toLowerCase())) {
        out.push({ start: i, end: i + ident.length, text: ident, color });
      }
      i += ident.length;
    }
  }
  return out;
}

/** Properties whose keyword values are never colors (`animation: red-pulse`, `font: serif`). */
const NO_NAMED_COLORS = new Set([
  "font-family",
  "font",
  "animation",
  "animation-name",
  "transition",
  "transition-property",
  "will-change",
  "grid-area",
  "grid-template-areas",
  "grid-row",
  "grid-column",
  "counter-reset",
  "counter-increment",
  "content",
  "quotes",
  "list-style",
  "list-style-type",
  "view-transition-name",
  "container-name",
  "anchor-name",
  "src"
]);

/** Whether black and white may stay literal in this declaration: shadows. */
const isShadowProperty = (prop) => /^(?:box-shadow|text-shadow)$|^--.*(?:shadow|elev)/i.test(prop);

/** Whether `pos` lies inside a `drop-shadow(…)` of the value. */
function insideDropShadow(value, pos) {
  for (const m of value.matchAll(/drop-shadow\(/gi)) {
    if (pos > m.index && pos < matchParen(value, m.index + m[0].length - 1)) return true;
  }
  return false;
}

/**
 * The color literals a declaration paints with: `findColorLiterals` minus the keywords a property
 * uses for other things and minus black and white inside shadows (the contract keeps those).
 */
export function paintedColors(prop, value) {
  const name = prop.toLowerCase();
  return findColorLiterals(value, { named: !NO_NAMED_COLORS.has(name) }).filter(
    (lit) =>
      !(
        isBlackOrWhite(lit.color) &&
        (isShadowProperty(name) || (name === "filter" && insideDropShadow(value, lit.start)))
      )
  );
}
