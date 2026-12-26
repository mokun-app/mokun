/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): what an
 * element paints and how far its ink reaches, cut by the ancestors that clip it,
 * and whether it depends on its backdrop. Plain JS on purpose, evaluated in the
 * page; needs the including script's style readers, constants and
 * `chainOpacity`.
 */

export const DECK_LAYER_INK_SOURCE = String.raw`const boxPaints = (el, style) => {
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
  };`;
