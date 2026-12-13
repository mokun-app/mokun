/**
 * Page-script source (spliced into `deck-slide-text-script.ts`): the computed
 * `linear-gradient(...)` a text is painted with (`background-clip: text` over a
 * transparent text fill) as an angle and stops, the form the editable export
 * writes as a run's `a:gradFill` (`artifact-export-pptx-gradient-text.ts`).
 * Anything PowerPoint's linear text fill cannot say (radial, repeating, several
 * layers, color hints, lengths, a color space other than sRGB) is null and the
 * run keeps its flat color. Plain JS on purpose, evaluated in the page.
 */

/** A text gradient as the page paints it; stop colors are RRGGBB. */
export interface DeckTextGradient {
  /** CSS angle in degrees (0 = towards the top, clockwise) of the gradient line. */
  angle: number;
  /** Positions in percent of the gradient line, ascending. */
  stops: Array<{ pos: number; color: string; alpha: number }>;
}

export const DECK_TEXT_GRADIENT_SOURCE = String.raw`
  const GRADIENT_RGB = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?\s*\)$/i;
  const GRADIENT_HEX = /^#([0-9a-f]{3,8})$/i;
  const GRADIENT_SIDES = { top: 0, right: 90, bottom: 180, left: 270 };
  const ANGLE_UNITS = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };

  const splitTopLevel = (text) => {
    const parts = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
      else if (text[i] === "," && depth === 0) { parts.push(text.slice(from, i).trim()); from = i + 1; }
    }
    parts.push(text.slice(from).trim());
    return depth === 0 ? parts : null;
  };

  /** { color: RRGGBB, alpha } of a computed sRGB color; null for any other spelling. */
  const gradientColor = (token) => {
    const rgb = GRADIENT_RGB.exec(token);
    if (rgb) {
      const hex = [rgb[1], rgb[2], rgb[3]].map((n) =>
        Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, "0")).join("");
      const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
      return Number.isFinite(alpha) ? { color: hex.toUpperCase(), alpha: Math.max(0, Math.min(1, alpha)) } : null;
    }
    const digits = GRADIENT_HEX.exec(token);
    if (!digits || ![3, 6].includes(digits[1].length)) return null;
    const full = digits[1].length === 3 ? digits[1].replace(/./g, "$&$&") : digits[1];
    return { color: full.toUpperCase(), alpha: 1 };
  };

  /** The CSS angle of a gradient's direction argument, or undefined when it is none. */
  const gradientDirection = (arg, boxW, boxH) => {
    const angle = /^(-?[\d.]+)(deg|turn|rad|grad)$/i.exec(arg);
    if (angle) return (((Number(angle[1]) * ANGLE_UNITS[angle[2].toLowerCase()]) % 360) + 360) % 360;
    if (!/^to\s/i.test(arg)) return undefined;
    const sides = arg.slice(2).trim().toLowerCase().split(/\s+/);
    if (sides.some((side) => !(side in GRADIENT_SIDES))) return null;
    if (sides.length === 1) return GRADIENT_SIDES[sides[0]];
    const vertical = sides.find((side) => side === "top" || side === "bottom");
    const horizontal = sides.find((side) => side === "left" || side === "right");
    if (sides.length !== 2 || !vertical || !horizontal) return null;
    // A corner: the gradient line is perpendicular to the diagonal through the other two corners.
    const slant = (Math.atan2(boxH > 0 ? boxH : 1, boxW > 0 ? boxW : 1) * 180) / Math.PI;
    if (vertical === "top") return horizontal === "right" ? slant : 360 - slant;
    return horizontal === "right" ? 180 - slant : 180 + slant;
  };

  /** Stop positions with the unstated ones spread the way CSS does; null when one is not a percentage in range. */
  const gradientPositions = (stated) => {
    const last = stated.length - 1;
    const at = stated.map((pos, i) => (pos === null ? (i === 0 ? 0 : i === last ? 100 : null) : pos));
    if (at.some((pos) => pos !== null && (pos < 0 || pos > 100))) return null;
    for (let i = 0; i <= last; i++) {
      if (at[i] !== null) continue;
      let to = i;
      while (at[to] === null) to++;
      for (let k = i; k < to; k++) at[k] = at[i - 1] + ((at[to] - at[i - 1]) * (k - i + 1)) / (to - i + 1);
    }
    return at.map((pos, i) => Math.round(Math.max(pos, i > 0 ? Math.max(...at.slice(0, i)) : 0) * 1000) / 1000);
  };

  /** { angle, stops } of a computed single-layer linear-gradient(...) in a box of boxW x boxH; null for anything else. */
  const parseLinearGradient = (css, boxW, boxH) => {
    const text = String(css || "").trim();
    const open = text.indexOf("(");
    if (open < 0 || text.slice(0, open).trim().toLowerCase() !== "linear-gradient") return null;
    let depth = 0;
    let close = -1;
    for (let i = open; i < text.length && close < 0; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")" && --depth === 0) close = i;
    }
    if (close !== text.length - 1) return null;
    const args = splitTopLevel(text.slice(open + 1, close));
    if (!args) return null;
    const direction = gradientDirection(args[0], boxW, boxH);
    if (direction === null) return null;
    const parts = direction === undefined ? args : args.slice(1);
    const stated = [];
    const tints = [];
    for (const part of parts) {
      const token = /^(rgba?\([^)]*\)|#[0-9a-f]+)\s*(.*)$/i.exec(part);
      const color = token && gradientColor(token[1]);
      const places = token ? (token[2] ? token[2].split(/\s+/) : []) : [];
      if (!color || places.length > 2 || places.some((place) => !/^-?[\d.]+%$/.test(place))) return null;
      // A color with two positions is two stops.
      for (const place of places.length ? places : [null]) {
        tints.push(color);
        stated.push(place === null ? null : parseFloat(place));
      }
    }
    if (tints.length < 2) return null;
    const positions = gradientPositions(stated);
    if (!positions) return null;
    return {
      angle: Math.round((direction === undefined ? 180 : direction) * 1000) / 1000,
      stops: tints.map((stop, i) => ({ pos: positions[i], color: stop.color, alpha: stop.alpha }))
    };
  };
`;
