/**
 * Optional whiteboard look. Omitted fields are not stored.
 * The renderer then uses the editorial default: serif at display sizes,
 * a humanist sans for body, warm paper, and a hairline card.
 * The model picks another look by setting these fields — never raw CSS.
 */

export type WhiteboardFont = "editorial" | "sans" | "serif" | "mono";
export type WhiteboardShadow = "hairline" | "soft" | "none";
export type WhiteboardAlign = "left" | "center" | "right";

const FONTS = new Set<WhiteboardFont>(["editorial", "sans", "serif", "mono"]);
const SHADOWS = new Set<WhiteboardShadow>(["hairline", "soft", "none"]);

export const WHITEBOARD_FONT_STACK: Record<Exclude<WhiteboardFont, "editorial">, string> = {
  sans: "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif",
  serif: "'Iowan Old Style','Palatino Linotype',Palatino,'New York',Georgia,serif",
  mono: "ui-monospace,'SF Mono',Menlo,monospace"
};

export function readFont(value: unknown): WhiteboardFont | undefined {
  return typeof value === "string" && FONTS.has(value as WhiteboardFont)
    ? (value as WhiteboardFont)
    : undefined;
}

export function readShadow(value: unknown): WhiteboardShadow | undefined {
  return typeof value === "string" && SHADOWS.has(value as WhiteboardShadow)
    ? (value as WhiteboardShadow)
    : undefined;
}

export function readRadius(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(80, Math.round(value)));
}

export function readAlign(value: unknown): WhiteboardAlign | undefined {
  return value === "left" || value === "center" || value === "right" ? value : undefined;
}

export function readLineHeight(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const next = Math.round(value * 100) / 100;
  return next >= 0.9 && next <= 2.2 ? next : undefined;
}

export function readLook(raw: Record<string, unknown>): {
  font?: WhiteboardFont;
  radius?: number;
  shadow?: WhiteboardShadow;
} {
  const font = readFont(raw.font);
  const radius = readRadius(raw.radius);
  const shadow = readShadow(raw.shadow);
  return {
    ...(font ? { font } : {}),
    ...(radius !== undefined ? { radius } : {}),
    ...(shadow ? { shadow } : {})
  };
}

/** Omitted raw keys keep the previous look. An explicit key uses the normalized value. */
export function mergeLook(
  previous: { font?: WhiteboardFont; radius?: number; shadow?: WhiteboardShadow },
  incoming: { font?: WhiteboardFont; radius?: number; shadow?: WhiteboardShadow },
  raw: Record<string, unknown>
): { font?: WhiteboardFont; radius?: number; shadow?: WhiteboardShadow } {
  const font = raw.font === undefined ? previous.font : incoming.font;
  const radius = raw.radius === undefined ? previous.radius : incoming.radius;
  const shadow = raw.shadow === undefined ? previous.shadow : incoming.shadow;
  return {
    ...(font ? { font } : {}),
    ...(radius !== undefined ? { radius } : {}),
    ...(shadow ? { shadow } : {})
  };
}

export function readTracking(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const next = Math.round(value * 1000) / 1000;
  return next >= -0.08 && next <= 0.3 ? next : undefined;
}

export interface TextLookInput {
  fontSize: number;
  boardFont?: WhiteboardFont;
  frameFont?: WhiteboardFont;
  font?: WhiteboardFont;
  lineHeight?: number;
  tracking?: number;
  align?: WhiteboardAlign;
}

/**
 * Face of paper text (stickies, shape text): the picked face, else sans.
 * "editorial" follows the size split (serif for display sizes).
 */
export function paperFace(font: WhiteboardFont | undefined, fontSize: number): string {
  if (!font || font === "sans") return WHITEBOARD_FONT_STACK.sans;
  if (font === "editorial") return WHITEBOARD_FONT_STACK[fontSize >= 28 ? "serif" : "sans"];
  return WHITEBOARD_FONT_STACK[font];
}

/** Size-aware type when nobody picked a face. Display is serif and tight; body is sans and open. */
export function textLook(input: TextLookInput): {
  fontFamily: string;
  lineHeight: number;
  tracking: number;
  align: WhiteboardAlign;
} {
  const chosen = input.font ?? input.frameFont ?? input.boardFont ?? "editorial";
  const display = input.fontSize >= 28;
  const mid = input.fontSize >= 18;
  const face: Exclude<WhiteboardFont, "editorial"> =
    chosen === "editorial" ? (display ? "serif" : "sans") : chosen;
  const lineHeight = input.lineHeight ?? (display ? 1.12 : mid ? 1.28 : 1.55);
  const tracking = input.tracking ?? (display ? -0.022 : mid ? -0.012 : 0);
  return {
    fontFamily: WHITEBOARD_FONT_STACK[face],
    lineHeight,
    tracking,
    align: input.align ?? "left"
  };
}

/** One drop-shadow layer of a frame card (x offset is always 0). */
export interface FrameShadowLayer {
  y: number;
  blur: number;
  /** Spread in px; a 0-offset, 0-blur, 1px-spread layer is the hairline ring. */
  spread: number;
  color: string;
}

const FRAME_SHADOW_LAYERS: Record<WhiteboardShadow, FrameShadowLayer[]> = {
  none: [],
  soft: [
    { y: 0, blur: 0, spread: 1, color: "rgba(62,42,28,.08)" },
    { y: 1, blur: 2, spread: 0, color: "rgba(40,24,12,.04)" },
    { y: 18, blur: 40, spread: 0, color: "rgba(40,24,12,.07)" }
  ],
  hairline: [
    { y: 0, blur: 0, spread: 1, color: "rgba(62,42,28,.10)" },
    { y: 8, blur: 24, spread: 0, color: "rgba(40,24,12,.035)" }
  ]
};

function cssShadow(layers: FrameShadowLayer[]): string {
  if (layers.length === 0) return "none";
  const px = (value: number) => (value === 0 ? "0" : `${value}px`);
  return layers
    .map(
      (layer) =>
        `0 ${px(layer.y)} ${px(layer.blur)}${layer.spread ? ` ${px(layer.spread)}` : ""} ${layer.color}`
    )
    .join(", ");
}

/** Frame card chrome: `shadow` is CSS for the page, `layers` the same shadow for canvas export. */
export function frameChrome(input: {
  boardRadius?: number;
  boardShadow?: WhiteboardShadow;
  radius?: number;
  shadow?: WhiteboardShadow;
}): { radius: number; shadow: string; layers: FrameShadowLayer[] } {
  const layers = FRAME_SHADOW_LAYERS[input.shadow ?? input.boardShadow ?? "hairline"];
  return { radius: input.radius ?? input.boardRadius ?? 16, shadow: cssShadow(layers), layers };
}
