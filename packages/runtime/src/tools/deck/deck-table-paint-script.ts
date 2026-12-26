/**
 * Page-script source (spliced into `deck-table-script.ts`): the borders and
 * fills of table parts, a row's and its table's paint layered under the cell's.
 * Plain JS on purpose, evaluated in the page; needs the including script's
 * style readers, `num` and `SIDES`.
 */

export const DECK_TABLE_PAINT_SOURCE = String.raw`const sideOf = (style, name, sf) => {
    const kind = style["border" + name + "Style"];
    if (kind === "hidden") return { w: 0, style: "hidden", color: "000000", alpha: 0 };
    const w = num(style["border" + name + "Width"]) * sf;
    if (kind === "none" || !(w > 0)) return null;
    const ink = color(style["border" + name + "Color"]);
    return { w, style: kind, color: ink.hex, alpha: ink.a };
  };
  const boxOf = (style, sf) => ({
    top: sideOf(style, "Top", sf), right: sideOf(style, "Right", sf),
    bottom: sideOf(style, "Bottom", sf), left: sideOf(style, "Left", sf)
  });

  const rgb = (hex) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const fillOf = (style) => { const ink = color(style.backgroundColor); return ink.a > 0.004 ? { color: ink.hex, alpha: ink.a } : null; };
  /** The layer over the one under it (source-over, straight alpha). */
  const over = (top, bottom) => {
    if (!top) return bottom;
    if (!bottom) return top;
    const alpha = top.alpha + bottom.alpha * (1 - top.alpha);
    const t = rgb(top.color);
    const b = rgb(bottom.color);
    const mixed = t.map((v, i) => Math.round((v * top.alpha + b[i] * bottom.alpha * (1 - top.alpha)) / alpha));
    return { color: mixed.map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase(), alpha };
  };`;
