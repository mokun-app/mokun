/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): the CSS box
 * paint of a layer unit that is exactly one element painting only its own box,
 * so the export can write a native PowerPoint shape (`artifact-export-pptx-box-shapes.ts`)
 * instead of a picture. `boxPaintOf` reports the box in slide pixels (both edges
 * rounded to a whole CSS pixel, the way the browser paints it), its equal corner radii, a
 * uniform solid border, a solid background colour, the element's opacity chain
 * and whether an outer shadow is present. Anything a shape cannot be (a
 * gradient, an image, an outline, a dashed or uneven border, elliptical
 * corners, a transform, a clip, a pseudo-element that paints) comes back as a
 * refusal reason. Whether the shape is faithful is not decided here: the export
 * renders it next to the unit's capture and compares. Plain JS on purpose,
 * evaluated in the page; needs the helpers of the layer script and of
 * `deck-layer-source-script.ts`.
 */

/** The CSS box paint of one element. */
export interface DeckBoxPaint {
  /** The border box in the slide's pixel space. */
  box: { x: number; y: number; w: number; h: number };
  /** Equal corner radii in slide pixels, CSS clamping applied. */
  radius: { rx: number; ry: number };
  /** A uniform solid border on all four sides, or none. */
  border: { width: number; hex: string; alpha: number } | null;
  /** The background colour, or none. */
  fill: { hex: string; alpha: number } | null;
  /** What the background reaches to: the border box or the padding box. */
  clip: "border-box" | "padding-box";
  /** Opacity of the element and every ancestor below the slide. */
  opacity: number;
  /** An outer box-shadow is present. */
  shadow: boolean;
}

export const DECK_LAYER_SHAPE_SOURCE = String.raw`
  /** A computed colour exactly: the channels and alpha an rgb() / rgba() value states (the canvas reader loses precision at low alpha). */
  const exactColor = (value) => {
    const found = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(value);
    if (!found) return color(value);
    const hex = [found[1], found[2], found[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
    return { hex, a: found[4] === undefined ? 1 : parseFloat(found[4]) };
  };
  const solidSides = (style) => SIDES.map((side) => ({
    width: num(style["border" + side + "Width"]), kind: style["border" + side + "Style"], ink: exactColor(style["border" + side + "Color"])
  }));

  /** The one border all four sides share ({ border }), none ({ border: null }) or why there is none ({ why }). */
  const uniformBorder = (style, sf) => {
    const sides = solidSides(style);
    if (sides.every((side) => side.width === 0 || side.kind === "none" || side.kind === "hidden")) return { border: null };
    const first = sides[0];
    if (sides.some((side) => side.kind !== first.kind)) return { why: "border-sides" };
    if (first.kind !== "solid") return { why: "border-style" };
    const same = (side) => near(side.width, first.width) && side.ink.hex === first.ink.hex && side.ink.a === first.ink.a;
    return sides.every(same) ? { border: { width: first.width * sf, hex: first.ink.hex, alpha: first.ink.a } } : { why: "border-sides" };
  };

  /** The border box of el in slide pixels as the browser paints it, or null when an ancestor cuts it. */
  const paintedBox = (el, slide, sr, sf) => {
    const r = el.getBoundingClientRect();
    const cut = clipped(el, r, slide, sf);
    if (cut.left > r.left + NEAR_PX || cut.top > r.top + NEAR_PX || cut.right < r.right - NEAR_PX || cut.bottom < r.bottom - NEAR_PX) return null;
    return rectIn(snapped(r), sr);
  };

  /** What a unit paints when it is one element's own box: { paint }, or { paintRefusal } with the reason it is not. */
  const boxPaintOf = (cand, bake, slide, sr, sf) => {
    const el = cand.el;
    const lone = cand.covered.length === 1 && cand.covered[0].kind === "box" && cand.covered[0].el === el;
    if (!lone) return { paintRefusal: "content" };
    const style = cs(el);
    const facts = bake ? null : chainFacts(el, slide);
    const shadows = NONE(style.boxShadow) ? [] : style.boxShadow.replace(COLOR_FN, "").split(",");
    const { border, why } = uniformBorder(style, sf);
    const ink = exactColor(style.backgroundColor);
    const fill = ink.a > 0.004 ? { hex: ink.hex, alpha: ink.a } : null;
    const refusal =
      bake ? "backdrop"
        : !facts ? "transform"
        : facts.roundClip ? "clip"
        : el.hasAttribute("data-mokun-text-clip") ? "text-clip"
        : !NONE(style.backgroundImage) ? "background-image"
        : !NONE(style.borderImageSource) ? "border-image"
        : style.outlineStyle !== "none" && num(style.outlineWidth) > 0 ? "outline"
        : style.display === "inline" && el.getClientRects().length !== 1 ? "inline-fragments"
        : shadows.some((part) => /\binset\b/.test(part)) ? "inset-shadow"
        : why ? why
        : fill && style.backgroundClip !== "border-box" && style.backgroundClip !== "padding-box" ? "background-clip"
        : null;
    if (refusal) return { paintRefusal: refusal };
    const box = paintedBox(el, slide, sr, sf);
    if (!box) return { paintRefusal: "clip" };
    const radius = hasRadius(style) ? radiusOf(style, box.w, box.h, sf) : { rx: 0, ry: 0 };
    if (!radius) return { paintRefusal: "radius" };
    return { paint: { box, radius, border, fill, clip: style.backgroundClip === "padding-box" ? "padding-box" : "border-box", opacity: facts.opacity, shadow: shadows.length > 0 } };
  };
`;
