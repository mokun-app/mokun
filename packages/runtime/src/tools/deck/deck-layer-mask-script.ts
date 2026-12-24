/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): an icon tinted
 * through a CSS mask, which an exported deck can carry as the svg file itself.
 * The unit is one element whose only paint is a solid background colour,
 * shown through a single `mask-image: url(...)` laid out the way a picture is
 * (contain, cover or filling, one position, no repeat). `maskOrigin` reads that
 * geometry; `maskIconSvg` fetches the file and writes it tinted in the
 * background colour at the mask's painted rect, in a viewport of the unit. A mask
 * keeps only the alpha of the file, so every fill and stroke the file draws
 * is replaced by the colour; a file that paints with anything else (a
 * gradient, a style sheet, text, a raster image) is refused. Whether the
 * result is faithful is decided by the export, which renders it next to the
 * unit's own capture (`artifact-export-pptx-sources.ts`). Plain JS on purpose,
 * evaluated in the page; needs the helpers of the layer script and of
 * `deck-layer-source-script.ts` and `deck-layer-shape-script.ts`.
 */

/** What `maskOrigin` reads of a mask: the file, how its painted rect follows from the box, and the colour it is drawn in. */
export interface DeckMaskSpec {
  url: string;
  /** The `object-fit` the mask's size corresponds to. */
  fit: "contain" | "cover" | "fill";
  /** The mask's computed `mask-position`. */
  position: string;
  /** The background colour (hex, no alpha: that is part of the unit's opacity). */
  hex: string;
}

export const DECK_LAYER_MASK_SOURCE = String.raw`
  const MASK_FITS = { contain: "contain", cover: "cover", "100% 100%": "fill" };
  const MASK_URL = /^url\("([^"#]+)"\)$/;
  const TINTABLE = new Set(["svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "clipPath", "title", "desc"]);

  /** Whether the element's own mask is a plain alpha mask of one image laid out like a picture; its fit and file when so. */
  const maskLayout = (style) => {
    const file = MASK_URL.exec(style.maskImage);
    const fit = MASK_FITS[style.maskSize];
    const plain = ["match-source", "alpha"].includes(style.maskMode) && style.maskComposite === "add" &&
      style.maskRepeat.split(" ").every((token) => token === "no-repeat");
    return file && fit && plain ? { url: file[1], fit } : null;
  };

  /** What a unit is when it is one coloured box seen through a mask of one image file; null otherwise. */
  const maskOrigin = (cand, slide, sr, sf) => {
    const el = cand.covered[0].el;
    const style = cs(el);
    const ink = exactColor(style.backgroundColor);
    const layout = maskLayout(style);
    const facts = layout && chainFacts(el, slide, true);
    const plain = plainBox(style) && NONE(style.backgroundImage) && NONE(style.boxShadow) && NONE(style.borderImageSource) &&
      style.outlineStyle === "none" && !hasRadius(style) && !el.hasAttribute("data-mokun-text-clip");
    if (!facts || facts.roundClip || !plain || ink.a < 0.004) return null;
    const r = snapped(el.getBoundingClientRect());
    const cut = clipped(el, r, slide, sf);
    const box = rectIn(r, sr);
    const whole = near(cut.right - cut.left, r.width) && near(cut.bottom - cut.top, r.height);
    if (!whole || !(box.w > 0 && box.h > 0)) return null;
    return { kind: "mask", box, opacity: facts.opacity * ink.a, mask: { ...layout, position: style.maskPosition, hex: ink.hex } };
  };

  /** The file's size in CSS px: its width and height, else its viewBox. */
  const naturalSize = (file) => {
    const length = (name) => /^[\d.]+(px)?$/.test(file.getAttribute(name) || "") ? parseFloat(file.getAttribute(name)) : 0;
    const [, , vw, vh] = (file.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    const w = length("width") || vw;
    const h = length("height") || vh;
    if (!(w > 0 && h > 0)) throw new Error("no size");
    return { w, h };
  };

  /** Every fill and stroke of the file's drawing in one colour (none stays none); throws for anything else a mask would show differently. */
  const tintSvg = (file, hex) => {
    for (const node of [...file.querySelectorAll("*")]) {
      if (node.namespaceURI !== SVG_NS || node.localName === "metadata") node.remove();
    }
    for (const node of [file, ...file.querySelectorAll("*")]) {
      if (!TINTABLE.has(node.localName)) throw new Error("untintable " + node.localName);
      for (const name of ["fill", "stroke"]) {
        const value = (node.style.getPropertyValue(name) || node.getAttribute(name) || "none").trim().toLowerCase();
        if (value.includes("url(")) throw new Error(name + " " + value);
        if (value === "none") continue;
        node.style.removeProperty(name);
        node.setAttribute(name, "#" + hex);
      }
    }
    if (!file.hasAttribute("fill")) file.setAttribute("fill", "#" + hex);
    return file;
  };

  /** The mask's file tinted in the box colour, at the rect the mask paints it, in a viewport of exactly the unit. */
  const maskIconSvg = async (unit, sf) => {
    const { box, mask } = unit.origin;
    const response = await fetch(mask.url);
    if (!response.ok) throw new Error("mask file " + response.status);
    const parsed = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
    const file = parsed.documentElement;
    if (file.localName !== "svg" || parsed.querySelector("parsererror")) throw new Error("not an svg");
    const natural = naturalSize(file);
    const painted = fitRect(mask.fit, mask.position, box, natural.w, natural.h, sf);
    if (!painted) throw new Error("mask position");
    const inner = tintSvg(file, mask.hex);
    for (const name of ["class", "style", "x", "y"]) inner.removeAttribute(name);
    inner.setAttribute("width", css(painted.w, sf));
    inner.setAttribute("height", css(painted.h, sf));
    if (!inner.hasAttribute("viewBox")) inner.setAttribute("viewBox", "0 0 " + natural.w + " " + natural.h);
    return new XMLSerializer().serializeToString(placedInUnit(inner, painted, unit, sf));
  };
`;
