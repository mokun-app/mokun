/**
 * The page script that splits one deck slide's painting into layer units
 * (editable PowerPoint export, `artifact-export-pptx-editable.ts`). It runs
 * after the text read, so the text it keeps native is already marked
 * `data-mokun-text`. A layer unit is either an element whose subtree has no
 * native text and paints anything (one atomic picture: icons, illustrations,
 * decorative groups), or an element that holds native text and paints on its
 * own (a picture of its own background, border, shadow and pseudo-elements;
 * its children are units of their own). The slide's own paint is never a
 * unit: it stays the background. Every unit carries a paint key from the
 * browser's painting order (`deck-paint-order-script.ts`), and so does every
 * text box, so the export stacks pictures and text the way the page does. A unit
 * that is one element's own box also carries its CSS box paint, from which the
 * export can write a native shape (`deck-layer-shape-script.ts`). An element that
 * declares `data-ph="pic"` is a unit of its own (the elements around it keep their
 * paint as cards), and with no picture in it a frame only (`slot`).
 *
 * The page script only plans and stages: the export captures each unit alone
 * (`show` isolates it, the caller screenshots the returned clip) and then
 * `commit` hides the captured units from the background capture.
 */

import { DECK_CHART_NATIVE_ATTRIBUTE } from "./deck-chart-script.js";
import { DECK_LAYER_LABEL_SOURCE } from "./deck-layer-label-script.js";
import { DECK_LAYER_MASK_SOURCE, type DeckMaskSpec } from "./deck-layer-mask-script.js";
import { DECK_LAYER_SHAPE_SOURCE, type DeckBoxPaint } from "./deck-layer-shape-script.js";
import { DECK_LAYER_SOURCE_SOURCE } from "./deck-layer-source-script.js";
import { DECK_LINK_SOURCE, type DeckLink } from "./deck-link-script.js";
import { DECK_PAGE_STYLE_SOURCE } from "./deck-page-script-common.js";
import { DECK_PAINT_ORDER_SOURCE } from "./deck-paint-order-script.js";
import type { DeckPlaceholder } from "./deck-slide-text-script.js";
import { DECK_TABLE_NATIVE_ATTRIBUTE } from "./deck-table-script.js";

/** A rect in the slide's own coordinate space, fractions of a pixel kept. */
export interface DeckLayerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DeckLayerGeometry =
  | { kind: "rect" }
  | { kind: "ellipse" }
  /** `adj` as PowerPoint stores it: the corner radius in 1/100000 of the shorter side. */
  | { kind: "roundRect"; adj: number };

/** What an atomic unit is when it is exactly one image, one inline svg or one box tinting an svg file through a mask (`deck-layer-source-script.ts`). */
export type DeckLayerOrigin =
  | { kind: "svg"; box: DeckLayerRect; opacity: number }
  /** `opacity` includes the box colour's own alpha. */
  | { kind: "mask"; box: DeckLayerRect; opacity: number; mask: DeckMaskSpec }
  | {
      kind: "img";
      box: DeckLayerRect;
      /** The image's natural size in CSS px; null when it has none (an svg without an intrinsic size). */
      natural: { w: number; h: number } | null;
      /** The part of the painted image that stays visible, and what is cut off it as fractions of the painted size. */
      frame: DeckLayerRect;
      crop: { l: number; t: number; r: number; b: number };
      geometry: DeckLayerGeometry;
      opacity: number;
    };

export interface DeckLayerUnit {
  id: number;
  /** `atomic` = the whole subtree, `own` = the element's own paint only. */
  mode: "atomic" | "own";
  /** Paint position; ascending keys paint bottom to top. */
  key: number;
  /** The look depends on what is behind it (backdrop-filter, blend mode): captured with that backdrop baked in. */
  bake: boolean;
  /** The nearest enclosing `own` unit in the DOM: the card this unit sits in. */
  parent?: number;
  /** Set on an atomic unit that is one image, one inline svg or one masked box and does not depend on its backdrop: what a picture of it needs. */
  origin?: DeckLayerOrigin;
  /** Set on a unit that is one element's own box, without a gradient, image, outline or clip: what a native shape of it needs. */
  paint?: DeckBoxPaint;
  /** Why a unit that paints is not one element's own box (`deck-layer-shape-script.ts`). */
  paintRefusal?: string;
  /** The unit's description (`deck-layer-label-script.ts`); empty = none. */
  alt?: string;
  /** Decorative on evidence: the markup declares it, or the unit paints only CSS. */
  decorative?: boolean;
  /** The hyperlink an atomic unit sits in. */
  link?: DeckLink;
  /** The element declared itself a picture placeholder (`data-ph="pic"`): the unit is that placeholder of its slide's layout. */
  ph?: DeckPlaceholder;
  /** A picture placeholder with no picture in it: nothing is captured, the unit only marks the frame. */
  slot?: boolean;
  /** Pixels in the slide's own coordinate space. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DeckSlideLayers {
  units: DeckLayerUnit[];
  /** Text box index (the `data-mokun-text` value) → paint key. */
  textKeys: Record<string, number>;
  /** Text box index → the `own` unit whose element contains the text (none for text outside any card). */
  textParents: Record<string, number>;
  /** Native chart index (`data-mokun-chart-native`) → paint position (null: nothing inside paints) and the card it sits in. */
  charts: Record<string, { key: number | null; parent?: number }>;
  /** The same for the native tables (`data-mokun-table-native`), whose own paint counts as part of the table. */
  tables: Record<string, { key: number | null; parent?: number }>;
  failed?: string;
}

/** A clip in viewport pixels, for the page screenshot of a staged unit. */
export interface DeckLayerClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `shadow` and `bare` stage an element's box paint in parts: only its outer shadow, and everything but that. */
export type DeckLayerPhase = "solo" | "mask" | "composite" | "shadow" | "bare";

/** Where the installed script is reachable in the page. */
export const DECK_LAYER_API = "window.__mokunDeckLayers";

/**
 * Staging and background rules. `solo` shows one unit alone on a transparent
 * page (the paint servers, clip paths and masks it references from elsewhere
 * keep their own visibility: hidden, they would paint nothing); `mask` does the same with backdrop-filter elements made opaque, which
 * is the exact region such an element covers; `composite` is the page as it
 * looks up to and including the unit. After `commit` the captured units are
 * gone from the background: an atomic unit entirely, an own-paint unit with
 * its background, border, shadow, outline and pseudo-elements. Inside a cascade
 * layer, an `!important` rule beats the page's own `!important` rules (the deck
 * stage hides and shows slides with them) whatever their specificity.
 */
export const DECK_LAYER_CSS = `@layer mokun-deck-layers {
html[data-mokun-solo-on], html[data-mokun-solo-on] body { background: transparent !important; }
html[data-mokun-solo-on] *, html[data-mokun-solo-on] *::before, html[data-mokun-solo-on] *::after {
  transition: none !important;
}
html[data-mokun-solo-on] *:not([data-mokun-solo-unit], [data-mokun-solo-unit] *),
html[data-mokun-solo-on] *:has([data-mokun-solo-unit]) { visibility: hidden !important; }
html[data-mokun-solo-on] [data-mokun-solo-unit] { visibility: visible !important; }
html[data-mokun-solo-on][data-mokun-solo-on] :is(linearGradient, radialGradient, pattern, clipPath, mask, marker, filter),
html[data-mokun-solo-on][data-mokun-solo-on] :is(linearGradient, radialGradient, pattern, clipPath, mask, marker, filter) * {
  visibility: visible !important;
}
html[data-mokun-solo-on] [data-mokun-solo-unit="own"] * { visibility: hidden !important; }
html[data-mokun-solo-on="shadow"] [data-mokun-solo-unit] {
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
}
html[data-mokun-solo-on="bare"] [data-mokun-solo-unit] { box-shadow: none !important; }
html[data-mokun-solo-on="mask"] [data-mokun-backdrop] {
  background-color: #000 !important;
  background-image: none !important;
}
[data-mokun-above], [data-mokun-above] * { visibility: hidden !important; }
[data-mokun-layer="atomic"], [data-mokun-layer="atomic"] * { visibility: hidden !important; }
[data-mokun-layer="own"] {
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  border-image-source: none !important;
  box-shadow: none !important;
  outline-color: transparent !important;
}
[data-mokun-layer="own"]::before, [data-mokun-layer="own"]::after { visibility: hidden !important; }
}`;

/**
 * Most layer units one slide gets; the rest of its painting stays in the background.
 * @provenance cap
 */
export const MAX_LAYERS_PER_SLIDE = 48;

/**
 * Installs `window.__mokunDeckLayers` = `{ slide(index), show(id, phase), clear(), commit() }`
 * and, for the original of image / svg / masked units, `bytes(id)`, `svg(id)` and `stage(id, spec)`
 * (a candidate picture rendered alone where the unit is, for the comparison with its capture).
 * Plain JS on purpose: a transpiler that injects helpers would break it in the page.
 */
export const DECK_SLIDE_LAYER_SCRIPT = String.raw`(() => {
  const MAX_LAYERS = __MAX_LAYERS__;
  const slides = [...document.querySelectorAll("[data-deck] > [data-slide]")];
  ${DECK_PAGE_STYLE_SOURCE}
  ${DECK_PAINT_ORDER_SOURCE}
  ${DECK_LINK_SOURCE}
  ${DECK_LAYER_LABEL_SOURCE}
  const num = (value) => parseFloat(value) || 0;
  const NONE = (value) => !value || value === "none";
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  const COLOR_FN = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/g;
  const TEXT_HOST = "[data-mokun-text]";
  const CHART_ATTRIBUTE = "__CHART_ATTRIBUTE__";
  const CHART_HOST = "[" + CHART_ATTRIBUTE + "]";
  const TABLE_ATTRIBUTE = "__TABLE_ATTRIBUTE__";
  const TABLE_HOST = "[" + TABLE_ATTRIBUTE + "]";
  const PIC_PH = '[data-ph="pic"]';
  const IMAGE_CONTENT = "img, picture, svg, video, canvas";
  /** A picture placeholder holds no picture: no image element, and no box in it shows an image as its background or through a mask. */
  const pictureSlot = (el) => !el.matches(IMAGE_CONTENT) && !el.querySelector(IMAGE_CONTENT) &&
    [el, ...el.querySelectorAll("*")].every((node) => NONE(cs(node).backgroundImage) && NONE(cs(node).maskImage));
  const phOf = (el) => {
    const idx = parseInt(el.getAttribute("data-ph-idx") || "", 10);
    return { type: "pic", ...(idx >= 0 ? { idx } : {}) };
  };

  const opacities = new Map();
  /** Opacity of el and every ancestor below the slide. */
  const chainOpacity = (el, slide) => {
    if (!el || el === slide || el === document.documentElement) return 1;
    let known = opacities.get(el);
    if (known === undefined) {
      known = chainOpacity(el.parentElement, slide) * (parseFloat(cs(el).opacity) || 0);
      opacities.set(el, known);
    }
    return known;
  };

  const boxPaints = (el, style) => {
    if (style.visibility !== "visible") return false;
    if (color(style.backgroundColor).a > 0.004) return true;
    if (!NONE(style.backgroundImage) && !el.hasAttribute("data-mokun-text-clip")) return true;
    if (!NONE(style.boxShadow) || !NONE(style.borderImageSource)) return true;
    if (style.outlineStyle !== "none" && num(style.outlineWidth) > 0) return true;
    return SIDES.some((side) => {
      const kind = style["border" + side + "Style"];
      return num(style["border" + side + "Width"]) > 0 && kind !== "none" && kind !== "hidden" &&
        color(style["border" + side + "Color"]).a > 0.004;
    });
  };

  const itemPaints = (item, slide) => {
    const el = item.el;
    if (chainOpacity(el, slide) < 0.004) return false;
    const style = cs(el);
    switch (item.kind) {
      case "text":
        return !el.closest(TEXT_HOST) && style.visibility === "visible" &&
          color(style.webkitTextFillColor || style.color).a > 0.02;
      case "box": return boxPaints(el, item.style);
      case "pseudo":
        return item.style.visibility === "visible" &&
          (boxPaints(el, item.style) || item.style.content.replace(/^["']|["']$/g, "") !== "");
      case "replaced": return style.visibility === "visible";
      case "marker": return !el.closest(TEXT_HOST) && style.visibility === "visible";
      default: return false;
    }
  };

  const shadowReach = (value, withSpread) => {
    let reach = 0;
    for (const part of value.replace(COLOR_FN, "").split(",")) {
      if (/\binset\b/.test(part)) continue;
      const n = (part.match(/-?[\d.]+(?=px)/g) || []).map(Number);
      if (n.length < 2) continue;
      reach = Math.max(reach, Math.max(Math.abs(n[0]), Math.abs(n[1])) + (n[2] || 0) + (withSpread ? Math.max(0, n[3] || 0) : 0));
    }
    return reach;
  };

  /** How far an element's ink reaches past its box: shadows, outline, filter blur. */
  const reachOf = (style) => {
    let reach = 0;
    if (!NONE(style.boxShadow)) reach = Math.max(reach, shadowReach(style.boxShadow, true));
    if (!NONE(style.textShadow)) reach = Math.max(reach, shadowReach(style.textShadow, false));
    if (style.outlineStyle !== "none") reach = Math.max(reach, num(style.outlineWidth) + Math.max(0, num(style.outlineOffset)));
    if (!NONE(style.filter)) {
      reach = Math.max(reach, 3 * (style.filter.match(/[\d.]+(?=px)/g) || []).reduce((sum, n) => sum + Number(n), 0));
    }
    return reach;
  };

  /** Box of a pseudo-element: its host, or the placed box of an absolutely positioned one. */
  const pseudoRect = (item, slide) => {
    const host = item.el.getBoundingClientRect();
    const style = item.style;
    if (style.position !== "absolute" && style.position !== "fixed") return host;
    let block = item.el;
    while (block && block !== slide && cs(block).position === "static") block = block.parentElement;
    const owner = block || slide;
    const r = owner.getBoundingClientRect();
    const k = owner.offsetWidth > 0 ? r.width / owner.offsetWidth : 1;
    const edge = style.boxSizing === "content-box"
      ? num(style.paddingLeft) + num(style.paddingRight) + num(style.borderLeftWidth) + num(style.borderRightWidth) : 0;
    const edgeY = style.boxSizing === "content-box"
      ? num(style.paddingTop) + num(style.paddingBottom) + num(style.borderTopWidth) + num(style.borderBottomWidth) : 0;
    const w = (num(style.width) + edge) * k;
    const h = (num(style.height) + edgeY) * k;
    if (!(w > 0 && h > 0)) return r;
    const left = r.left + (owner.clientLeft + num(style.left)) * k;
    const top = r.top + (owner.clientTop + num(style.top)) * k;
    const slack = !NONE(style.transform) ? Math.max(w, h) : 0;
    return { left: left - slack, top: top - slack, right: left + w + slack, bottom: top + h + slack };
  };

  const inkOf = (item, slide, sf) => {
    let r;
    if (item.kind === "text") {
      const range = document.createRange();
      range.selectNodeContents(item.node);
      r = range.getBoundingClientRect();
    } else r = item.kind === "pseudo" ? pseudoRect(item, slide) : item.el.getBoundingClientRect();
    const d = item.kind === "text" ? reachOf(cs(item.el)) * sf : reachOf(item.style || cs(item.el)) * sf;
    return { left: r.left - d, top: r.top - d, right: r.right + d, bottom: r.bottom + d };
  };

  const union = (rects) => rects.reduce((box, r) => box
    ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
    : r, null);

  const clips = (style) => style.overflowX !== "visible" || style.overflowY !== "visible" || /paint|strict|content/.test(style.contain);
  const anchorsAbsolute = (style) => style.position !== "static" || !NONE(style.transform) || !NONE(style.filter) ||
    /paint|layout|strict|content/.test(style.contain) || !NONE(style.perspective);

  /** The unit's rect cut by every ancestor that clips it (an absolutely placed element skips those it escapes). */
  const clipped = (el, rect, slide, sf) => {
    let box = rect;
    let escaping = cs(el).position === "absolute";
    for (let node = el.parentElement; node; node = node.parentElement) {
      const style = cs(node);
      if (escaping && !anchorsAbsolute(style)) { if (node === slide) break; continue; }
      escaping = false;
      if (clips(style)) {
        const r = node.getBoundingClientRect();
        const left = r.left + node.clientLeft * sf;
        const top = r.top + node.clientTop * sf;
        box = {
          left: Math.max(box.left, left), top: Math.max(box.top, top),
          right: Math.min(box.right, left + node.clientWidth * sf), bottom: Math.min(box.bottom, top + node.clientHeight * sf)
        };
      }
      if (node === slide) break;
      escaping = style.position === "absolute";
    }
    return box;
  };

  const dependsOnBackdrop = (style) => !NONE(style.backdropFilter) || style.mixBlendMode !== "normal";

  /** Backdrop dependence and fixed positioning of a unit: its chain, and for an atomic unit its subtree. */
  const surroundings = (unit, slide) => {
    let bake = false;
    let fixed = false;
    const note = (node) => {
      const style = cs(node);
      bake = bake || dependsOnBackdrop(style);
      fixed = fixed || style.position === "fixed";
    };
    for (let node = unit.el; node && node !== slide; node = node.parentElement) note(node);
    if (unit.mode === "atomic") for (const node of unit.el.querySelectorAll("*")) note(node);
    return { bake, fixed };
  };

  const textKeysOf = (items) => {
    const keys = {};
    for (const item of items) {
      if (item.kind !== "text") continue;
      const host = item.el.closest(TEXT_HOST);
      if (host) keys[host.getAttribute("data-mokun-text")] = Math.max(keys[host.getAttribute("data-mokun-text")] ?? -1, item.rank);
    }
    return keys;
  };

  /** Text box index → id of the own-paint unit containing its host (ids are final here). */
  const textParentsOf = (slide, ownById) => {
    const parents = {};
    for (const host of slide.querySelectorAll(TEXT_HOST)) {
      const id = enclosingOwn(host, slide, ownById, false);
      if (id !== undefined) parents[host.getAttribute("data-mokun-text")] = id;
    }
    return parents;
  };

  /** Id of the nearest own-paint unit whose element is el (unless strict) or one of its ancestors below the slide. */
  const enclosingOwn = (el, slide, ownById, strict) => {
    for (let node = strict ? el.parentElement : el; node && node !== slide; node = node.parentElement) {
      const id = ownById.get(node);
      if (id !== undefined) return id;
    }
    return undefined;
  };

  /** Paint position and enclosing card of each native object (chart or table): its drawing is that object, never a unit. A chart's own paint stays a unit; a table's belongs to it. */
  const nativesOf = (slide, items, ownById, attribute, withHost) => {
    const found = {};
    for (const host of slide.querySelectorAll("[" + attribute + "]")) {
      const ranks = items.filter((item) => (withHost || item.el !== host) && host.contains(item.el)).map((item) => item.rank);
      const parent = enclosingOwn(host, slide, ownById, false);
      found[host.getAttribute(attribute)] = {
        key: ranks.length > 0 ? Math.min(...ranks) : null,
        ...(parent === undefined ? {} : { parent })
      };
    }
    return found;
  };

  /** Layer units in document order: which elements become pictures. */
  const candidates = (slide, painting) => {
    const found = [];
    const visit = (el) => {
      if (UNPAINTED_TAGS.has(el.tagName) || cs(el).display === "none") return;
      if (el.hasAttribute(TABLE_ATTRIBUTE)) return;
      if (el.matches(PIC_PH) && cs(el).visibility === "visible") {
        const covered = painting.filter((it) => el.contains(it.el));
        if (pictureSlot(el)) found.push({ el, mode: "atomic", covered: [], picture: true, slot: true });
        else if (covered.length > 0) found.push({ el, mode: "atomic", covered, picture: true });
        return;
      }
      const chart = el.hasAttribute(CHART_ATTRIBUTE);
      if (chart || el.hasAttribute("data-mokun-text") || el.querySelector(TEXT_HOST + ", " + CHART_HOST + ", " + TABLE_HOST + ", " + PIC_PH)) {
        const own = painting.filter((it) => it.el === el && (it.kind === "box" || it.kind === "pseudo"));
        if (own.length > 0) found.push({ el, mode: "own", covered: own });
        if (!chart) for (const child of el.children) visit(child);
        return;
      }
      if (cs(el).visibility !== "visible") { for (const child of el.children) visit(child); return; }
      const covered = painting.filter((it) => el.contains(it.el));
      if (covered.length > 0) found.push({ el, mode: "atomic", covered });
    };
    for (const child of slide.children) visit(child);
    return found;
  };

  ${DECK_LAYER_SOURCE_SOURCE}
  ${DECK_LAYER_MASK_SOURCE}
  ${DECK_LAYER_SHAPE_SOURCE}

  let current = null;

  const originOfCandidate = (cand, bake, slide, sr, sf) => {
    if (bake) return {};
    try {
      const origin = unitOrigin(cand, slide, sr, sf);
      return origin ? { origin, leaf: cand.covered[0].el } : {};
    } catch (error) {
      return {};
    }
  };

  const paintOfCandidate = (cand, origin, bake, slide, sr, sf) => {
    if (origin.origin) return {};
    try {
      return boxPaintOf(cand, bake, slide, sr, sf);
    } catch (error) {
      return { paintRefusal: "unreadable" };
    }
  };

  /** A rect in the slide's own pixels, cut to the slide. */
  const pixelRect = (ink, sr) => ({
    left: Math.max(Math.floor(ink.left - sr.left), 0),
    top: Math.max(Math.floor(ink.top - sr.top), 0),
    right: Math.min(Math.ceil(ink.right - sr.left), Math.ceil(sr.width)),
    bottom: Math.min(Math.ceil(ink.bottom - sr.top), Math.ceil(sr.height))
  });

  /** The unit of a picture placeholder without a picture: its frame at the paint position of its box; null when it has none. */
  const slotUnit = (cand, items, slide, sr, sf) => {
    const box = items.find((item) => item.el === cand.el && item.kind === "box");
    const ink = clipped(cand.el, cand.el.getBoundingClientRect(), slide, sf);
    const { left, top, right, bottom } = pixelRect(ink, sr);
    if (!box || right - left < 1 || bottom - top < 1) return null;
    return {
      el: cand.el, mode: "atomic", bake: false, key: box.rank, slot: true, ph: phOf(cand.el),
      x: left, y: top, w: right - left, h: bottom - top
    };
  };

  const analyze = (slide) => {
    const sr = slide.getBoundingClientRect();
    const sf = slide.offsetWidth > 0 ? sr.width / slide.offsetWidth : 1;
    const { items } = paintOrder(slide);
    const painting = items.filter((item) => item.el !== slide && itemPaints(item, slide));
    const plan = [];
    for (const cand of candidates(slide, painting)) {
      if (plan.length >= MAX_LAYERS) break;
      const { bake, fixed } = surroundings(cand, slide);
      if (fixed) continue;
      if (cand.slot) {
        const unit = slotUnit(cand, items, slide, sr, sf);
        if (unit) plan.push({ ...unit, id: plan.length });
        continue;
      }
      const ink = clipped(cand.el, union(cand.covered.map((item) => inkOf(item, slide, sf))), slide, sf);
      const { left, top, right, bottom } = pixelRect(ink, sr);
      if (right - left < 1 || bottom - top < 1) continue;
      const origin = originOfCandidate(cand, bake, slide, sr, sf);
      plan.push({
        el: cand.el, mode: cand.mode, bake, id: plan.length,
        key: Math.min(...cand.covered.map((item) => item.rank)),
        ...origin,
        ...paintOfCandidate(cand, origin, bake, slide, sr, sf),
        ...(cand.mode === "atomic"
          ? { ...labelOf(cand.el), link: linkOf(cand.el) }
          : { decorative: true }),
        ...(cand.picture ? { ph: phOf(cand.el) } : {}),
        x: left, y: top, w: right - left, h: bottom - top
      });
    }
    plan.sort((a, b) => a.key - b.key).forEach((unit, id) => { unit.id = id; });
    const ownById = new Map(plan.filter((unit) => unit.mode === "own").map((unit) => [unit.el, unit.id]));
    for (const unit of plan) {
      const parent = enclosingOwn(unit.el, slide, ownById, true);
      if (parent !== undefined) unit.parent = parent;
    }
    return {
      units: plan.map(({ el, leaf, ...unit }) => unit),
      textKeys: textKeysOf(items),
      textParents: textParentsOf(slide, ownById),
      charts: nativesOf(slide, items, ownById, CHART_ATTRIBUTE, false),
      tables: nativesOf(slide, items, ownById, TABLE_ATTRIBUTE, true),
      plan,
      items,
      sf
    };
  };

  const clear = () => {
    document.documentElement.removeAttribute("data-mokun-solo-on");
    for (const el of document.querySelectorAll("[data-mokun-temp]")) el.remove();
    for (const el of document.querySelectorAll("[data-mokun-solo-unit], [data-mokun-above], [data-mokun-backdrop]")) {
      el.removeAttribute("data-mokun-solo-unit");
      el.removeAttribute("data-mokun-above");
      el.removeAttribute("data-mokun-backdrop");
    }
  };

  const clipOf = (slide, unit) => {
    const sr = slide.getBoundingClientRect();
    if (Math.abs(sr.left) > 0.5 || Math.abs(sr.top) > 0.5) {
      window.scrollTo({ left: window.scrollX + sr.left, top: window.scrollY + sr.top, behavior: "instant" });
    }
    const at = slide.getBoundingClientRect();
    return { x: at.left + unit.x, y: at.top + unit.y, width: unit.w, height: unit.h };
  };

  window.__mokunDeckLayers = {
    count: slides.length,
    slide(index) {
      try {
        const result = analyze(slides[index]);
        current = { slide: slides[index], plan: result.plan, items: result.items || [], sf: result.sf };
        return { units: result.units, textKeys: result.textKeys, textParents: result.textParents, charts: result.charts, tables: result.tables };
      } catch (error) {
        current = null;
        return { units: [], textKeys: {}, textParents: {}, charts: {}, tables: {}, failed: String((error && error.message) || error) };
      }
    },
    show(id, phase) {
      clear();
      const unit = current.plan[id];
      if (phase === "composite") {
        for (const item of current.items) {
          if (item.kind === "text" || item.rank <= unit.key || item.el === unit.el) continue;
          if (unit.mode === "atomic" && unit.el.contains(item.el)) continue;
          item.el.setAttribute("data-mokun-above", "");
        }
      } else {
        document.documentElement.setAttribute("data-mokun-solo-on", phase);
        unit.el.setAttribute("data-mokun-solo-unit", unit.mode);
        if (phase === "mask") {
          const scope = unit.mode === "atomic" ? [unit.el, ...unit.el.querySelectorAll("*")] : [unit.el];
          for (let node = unit.el.parentElement; node && node !== current.slide; node = node.parentElement) scope.push(node);
          for (const node of scope) if (!NONE(cs(node).backdropFilter)) node.setAttribute("data-mokun-backdrop", "");
        }
      }
      return clipOf(current.slide, unit);
    },
    clear,
    bytes: (id) => fetchBytes(current.plan[id].leaf),
    async svg(id) {
      try {
        const unit = current.plan[id];
        return unit.origin.kind === "mask"
          ? await maskIconSvg(unit, current.sf)
          : serializeSvg(unit.leaf, unit.origin.box, unit, current.sf);
      } catch (error) {
        return null;
      }
    },
    stage(id, spec) {
      clear();
      return stageSource(current.slide, current.plan[id], spec, clipOf);
    },
    commit() {
      clear();
      for (const unit of current.plan) unit.el.setAttribute("data-mokun-layer", unit.mode);
    }
  };
  return slides.length;
})()`
  .replace("__MAX_LAYERS__", String(MAX_LAYERS_PER_SLIDE))
  .replace("__CHART_ATTRIBUTE__", DECK_CHART_NATIVE_ATTRIBUTE)
  .replace("__TABLE_ATTRIBUTE__", DECK_TABLE_NATIVE_ATTRIBUTE);
