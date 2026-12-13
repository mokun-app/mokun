/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): what an
 * atomic layer unit really is when it is exactly one `<img>`, one inline
 * `<svg>` or one box tinting an svg through a mask (`deck-layer-mask-script.ts`),
 * so the export can embed the original file or a self-contained SVG
 * instead of a screenshot. `unitOrigin` reads the geometry PowerPoint needs
 * (the painted rect of the image under object-fit / object-position, the part
 * of it that stays visible, a rounded-corner geometry); it returns null for
 * anything a picture cannot reproduce (transforms, filters, blend modes, other masks,
 * clip paths, borders, padding, several rounded clips). `serializeSvg` writes an inline SVG
 * with the computed presentation styles inlined. Whether a candidate is faithful
 * is not decided here: the export renders it next to the unit's own capture and
 * compares (`artifact-export-pptx-sources.ts`). Plain JS on purpose, evaluated
 * in the page; needs `cs`, `color`, `num`, `NONE`, `SIDES`, `clips`, `clipped`
 * and `chainOpacity` from the layer script.
 */
export const DECK_LAYER_SOURCE_SOURCE = String.raw`
  const NEAR_PX = 0.5;
  const near = (a, b) => Math.abs(a - b) <= NEAR_PX;
  const MASK_PROPS = ["maskImage", "webkitMaskImage"];
  const RETAINED_PROPS = ["transform", "translate", "rotate", "scale", "perspective", "filter", "backdropFilter", "clipPath", ...MASK_PROPS];
  const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"];
  const SVG_NS = "http://www.w3.org/2000/svg";

  /**
   * An element's box as the browser paints it: both edges rounded to a whole
   * CSS pixel (with keepSize, for an svg root, only the origin is rounded: it
   * draws at its own size).
   */
  const snapped = (r, keepSize) => {
    const left = Math.round(r.left);
    const top = Math.round(r.top);
    const right = keepSize ? left + r.width : Math.round(r.right);
    const bottom = keepSize ? top + r.height : Math.round(r.bottom);
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const rectIn = (r, sr) => ({ x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height });
  const hasRadius = (style) => CORNERS.some((corner) => style["border" + corner + "Radius"] !== "0px");

  /** Equal corner radii of a box in screen px (CSS clamping applied), or null when the corners differ. */
  const radiusOf = (style, w, h, sf) => {
    const length = (value, base) => value.endsWith("%") ? parseFloat(value) * base / 100 : parseFloat(value) * sf;
    const radii = CORNERS.map((corner) => {
      const [a, b = a] = String(style["border" + corner + "Radius"]).split(" ");
      return [length(a, w), length(b, h)];
    });
    if (radii.some((radius) => !near(radius[0], radii[0][0]) || !near(radius[1], radii[0][1]))) return null;
    const [rx, ry] = radii[0];
    const fit = Math.min(1, rx > 0 ? w / (2 * rx) : 1, ry > 0 ? h / (2 * ry) : 1);
    return { rx: rx * fit, ry: ry * fit };
  };

  const geometryOf = (radius, frame, box) => {
    if (radius.rx < NEAR_PX && radius.ry < NEAR_PX) return { kind: "rect" };
    if (![["x", "x"], ["y", "y"], ["w", "w"], ["h", "h"]].every(([a, b]) => near(frame[a], box[b]))) return null;
    if (near(radius.rx, box.w / 2) && near(radius.ry, box.h / 2)) return { kind: "ellipse" };
    if (!near(radius.rx, radius.ry)) return null;
    return { kind: "roundRect", adj: Math.min(50000, Math.round(100000 * radius.rx / Math.min(box.w, box.h))) };
  };

  /** A natural-size image's painted rect in box under an object-fit keyword and a two-token position, in slide px; null when the position is not a percentage or px pair. */
  const fitRect = (fit, position, box, nw, nh, sf) => {
    const contain = Math.min(box.w / nw, box.h / nh);
    const scale = { fill: null, contain, cover: Math.max(box.w / nw, box.h / nh), none: sf, "scale-down": Math.min(sf, contain) }[fit];
    if (scale === undefined) return null;
    const w = scale === null ? box.w : nw * scale;
    const h = scale === null ? box.h : nh * scale;
    const at = position.split(" ");
    const place = (token, free) => token.endsWith("%") ? parseFloat(token) * free / 100 : token.endsWith("px") ? parseFloat(token) * sf : NaN;
    if (at.length !== 2) return null;
    const x = place(at[0], box.w - w);
    const y = place(at[1], box.h - h);
    return Number.isFinite(x + y) ? { x: box.x + x, y: box.y + y, w, h } : null;
  };
  const paintedRect = (style, box, nw, nh, sf) => fitRect(style.objectFit, style.objectPosition, box, nw, nh, sf);

  const intersect = (a, b) => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.w, b.x + b.w) - x;
    const h = Math.min(a.y + a.h, b.y + b.h) - y;
    return w >= 1 && h >= 1 ? { x, y, w, h } : null;
  };

  /** Opacity of el's chain and its one rounded clipping ancestor; null when something above changes how el paints (el's own mask only when ownMask says it is handled). */
  const chainFacts = (el, slide, ownMask) => {
    let roundClip = null;
    for (let node = el; node && node !== slide; node = node.parentElement) {
      const style = cs(node);
      const retained = ownMask && node === el ? RETAINED_PROPS.filter((prop) => !MASK_PROPS.includes(prop)) : RETAINED_PROPS;
      if (retained.some((prop) => !NONE(style[prop])) || style.mixBlendMode !== "normal") return null;
      if (node !== el && clips(style) && hasRadius(style)) {
        if (roundClip) return null;
        roundClip = node;
      }
    }
    return { roundClip, opacity: chainOpacity(el, slide) };
  };

  const plainBox = (style) => SIDES.every((side) => num(style["border" + side + "Width"]) === 0 && num(style["padding" + side]) === 0);

  /** The radius that rounds el: its own, or the one of a clipping ancestor that hugs it. */
  const cornerOf = (el, facts, box, sr, sf) => {
    const own = hasRadius(cs(el));
    if (own && facts.roundClip) return null;
    const owner = facts.roundClip || el;
    const ownerStyle = cs(owner);
    if (owner !== el) {
      if (!plainBox(ownerStyle)) return null;
      const r = rectIn(owner.getBoundingClientRect(), sr);
      if (!["x", "y", "w", "h"].every((key) => near(r[key], box[key]))) return null;
    }
    return hasRadius(ownerStyle) ? radiusOf(ownerStyle, box.w, box.h, sf) : { rx: 0, ry: 0 };
  };

  const imgOrigin = (el, facts, box, sr, sf, slide) => {
    if (!el.complete || !el.currentSrc) return null;
    const nw = el.naturalWidth;
    const nh = el.naturalHeight;
    const style = cs(el);
    const painted = nw > 0 && nh > 0 ? paintedRect(style, box, nw, nh, sf) : box;
    const r = snapped(el.getBoundingClientRect());
    const cut = clipped(el, r, slide, sf);
    const visible = painted && intersect(painted, { x: cut.left - sr.left, y: cut.top - sr.top, w: cut.right - cut.left, h: cut.bottom - cut.top });
    const radius = visible && cornerOf(el, facts, box, sr, sf);
    const geometry = radius && geometryOf(radius, visible, box);
    if (!geometry) return null;
    const crop = {
      l: (visible.x - painted.x) / painted.w, t: (visible.y - painted.y) / painted.h,
      r: (painted.x + painted.w - visible.x - visible.w) / painted.w, b: (painted.y + painted.h - visible.y - visible.h) / painted.h
    };
    return { kind: "img", box, natural: nw > 0 && nh > 0 ? { w: nw, h: nh } : null, frame: visible, crop, geometry, opacity: facts.opacity };
  };

  /** What an atomic unit is when it is one image, one inline svg or one box seen through an svg mask, with what a picture of it needs; null otherwise. */
  const unitOrigin = (cand, slide, sr, sf) => {
    if (cand.mode !== "atomic" || cand.covered.length !== 1) return null;
    if (cand.covered[0].kind === "box") return maskOrigin(cand, slide, sr, sf);
    if (cand.covered[0].kind !== "replaced") return null;
    const el = cand.covered[0].el;
    const isSvg = el instanceof SVGSVGElement && !el.ownerSVGElement;
    if (el.tagName !== "IMG" && !isSvg) return null;
    const facts = chainFacts(el, slide);
    const r = snapped(el.getBoundingClientRect(), el.tagName !== "IMG");
    const box = rectIn(r, sr);
    if (!facts || !plainBox(cs(el)) || !(box.w > 0 && box.h > 0)) return null;
    if (el.tagName === "IMG") return imgOrigin(el, facts, box, sr, sf, slide);
    const cut = clipped(el, r, slide, sf);
    const whole = near(cut.right - cut.left, r.width) && near(cut.bottom - cut.top, r.height);
    return whole && !facts.roundClip && !hasRadius(cs(el)) ? { kind: "svg", box, opacity: facts.opacity } : null;
  };

  const localUrl = (value) => value.replace(/url\(\s*["']?([^"')#]*)(#[^"')\s]+)["']?\s*\)/g, (all, base, fragment) =>
    base === "" || base === location.href.split("#")[0] ? "url(" + fragment + ")" : all);

  /** Presentation properties [css name, initial value] an SVG element inherits from its parent. */
  const SVG_INHERITED = [
    ["fill-rule", "nonzero"], ["clip-rule", "nonzero"], ["stroke-width", "1px"], ["stroke-linecap", "butt"],
    ["stroke-linejoin", "miter"], ["stroke-miterlimit", "4"], ["stroke-dasharray", "none"], ["stroke-dashoffset", "0px"],
    ["visibility", "visible"], ["paint-order", "normal"], ["shape-rendering", "auto"], ["marker-start", "none"],
    ["marker-mid", "none"], ["marker-end", "none"]
  ];
  const SVG_TEXT = ["font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor"];
  const SVG_OWN = [["opacity", "1"], ["clip-path", "none"], ["mask", "none"], ["filter", "none"]];
  const SVG_RENDERED = new Set(["g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "image", "use", "a", "svg", "switch"]);

  /** A paint (fill or stroke) and its opacity as presentation attributes: hex plus one combined opacity. */
  const paintAttrs = (style, parent, name, initial, out) => {
    const value = style.getPropertyValue(name);
    const opacity = style.getPropertyValue(name + "-opacity");
    const same = parent
      ? parent.getPropertyValue(name) === value && parent.getPropertyValue(name + "-opacity") === opacity
      : value === initial && opacity === "1";
    if (same) return;
    let paint = localUrl(value).trim();
    let alpha = parseFloat(opacity);
    if (paint.startsWith("url(")) paint = /^url\([^)]*\)/.exec(paint)[0];
    else if (paint !== "none") { const c = color(paint); paint = "#" + c.hex; alpha *= c.a; }
    out[name] = paint;
    if (alpha < 0.999) out[name + "-opacity"] = String(Math.round(alpha * 1000) / 1000);
  };

  const styleAttrs = (orig, parent, withText) => {
    const style = cs(orig);
    const parentStyle = parent && parent instanceof SVGElement ? cs(parent) : null;
    const out = {};
    paintAttrs(style, parentStyle, "fill", "rgb(0, 0, 0)", out);
    paintAttrs(style, parentStyle, "stroke", "none", out);
    for (const [name, initial] of SVG_INHERITED) {
      const value = style.getPropertyValue(name);
      if (value !== (parentStyle ? parentStyle.getPropertyValue(name) : initial)) {
        out[name] = name.startsWith("stroke-") ? value.replace(/(\d)px\b/g, "$1") : localUrl(value);
      }
    }
    const ink = style.getPropertyValue("color");
    if (!parentStyle || ink !== parentStyle.getPropertyValue("color")) out.color = "#" + color(ink).hex;
    if (withText) {
      for (const name of SVG_TEXT) {
        const value = style.getPropertyValue(name);
        if (!parentStyle || value !== parentStyle.getPropertyValue(name)) out[name] = value;
      }
    }
    for (const [name, initial] of SVG_OWN) {
      const value = style.getPropertyValue(name);
      if (value === initial) continue;
      if (name !== "opacity" && !value.startsWith("url(")) throw new Error(name + " " + value);
      out[name] = localUrl(value);
    }
    if (orig.localName === "stop") {
      const stop = color(style.getPropertyValue("stop-color"));
      out["stop-color"] = "#" + stop.hex;
      const alpha = stop.a * parseFloat(style.getPropertyValue("stop-opacity"));
      if (alpha < 0.999) out["stop-opacity"] = String(Math.round(alpha * 1000) / 1000);
    }
    if (["translate", "rotate", "scale"].some((prop) => !NONE(style[prop]))) throw new Error("individual transform");
    if (style.transform !== "none") {
      if (style.transformOrigin !== "0px 0px") throw new Error("transform-origin");
      out.transform = style.transform;
    }
    if (style.display === "none" && SVG_RENDERED.has(orig.localName)) out.display = "none";
    return out;
  };

  const DROPPED_ATTRS = /^(?:class|style|data-.*|on.*)$/;
  const RESOLVED_ATTRS = new Set(["fill", "stroke", "fill-opacity", "stroke-opacity", "color", "stop-color", "stop-opacity",
    ...SVG_INHERITED.map(([name]) => name), ...SVG_TEXT, ...SVG_OWN.map(([name]) => name)]);

  /**
   * A copy of orig and its subtree with the computed presentation styles written
   * as attributes. What the svg itself paints is resolved: its authored
   * presentation attributes give way to the computed ones (no currentColor
   * left). What it only references from elsewhere keeps its authored ones,
   * since those resolve against the instance that uses them.
   */
  const copyStyled = (orig, parent, withText, resolved) => {
    if (orig.localName === "script" || orig.localName === "foreignObject") throw new Error(orig.localName);
    const copy = orig.cloneNode(false);
    for (const attr of [...copy.attributes]) {
      if (DROPPED_ATTRS.test(attr.name) || (resolved && RESOLVED_ATTRS.has(attr.name))) copy.removeAttribute(attr.name);
    }
    for (const [name, value] of Object.entries(styleAttrs(orig, parent, withText))) copy.setAttribute(name, value);
    for (const child of orig.childNodes) {
      if (child.nodeType === 3) copy.appendChild(child.cloneNode());
      else if (child.nodeType === 1 && child.localName !== "style") copy.appendChild(copyStyled(child, orig, withText, resolved));
    }
    return copy;
  };

  const referencedIds = (node, ids) => {
    for (const attr of node.attributes) {
      if (attr.localName === "href" && attr.value.startsWith("#")) ids.add(attr.value.slice(1));
      for (const m of attr.value.matchAll(/url\(#([^)\s"']+)\)/g)) ids.add(m[1]);
    }
    for (const child of node.children) referencedIds(child, ids);
    return ids;
  };

  const css = (px, sf) => String(Math.round(px / sf * 100) / 100);

  /**
   * The svg as the child of a viewport of exactly the unit's rect (the svg's box
   * rounded outward to whole pixels): placed at its own box, clipped by its own
   * viewport, so the picture needs no stretching.
   */
  const placedInUnit = (inner, box, unit, sf) => {
    const root = document.createElementNS(SVG_NS, "svg");
    root.setAttribute("width", css(unit.w, sf));
    root.setAttribute("height", css(unit.h, sf));
    root.setAttribute("viewBox", "0 0 " + css(unit.w, sf) + " " + css(unit.h, sf));
    inner.setAttribute("x", css(box.x - unit.x, sf));
    inner.setAttribute("y", css(box.y - unit.y, sf));
    root.appendChild(inner);
    return root;
  };

  /** Self-contained SVG text of an inline svg: styles inlined, what it references (even outside it) kept in defs. */
  const serializeSvg = (svg, box, unit, sf) => {
    const inner = copyStyled(svg, null, !!svg.querySelector("text, textPath"), true);
    inner.removeAttribute("opacity");
    inner.removeAttribute("x");
    inner.removeAttribute("y");
    inner.setAttribute("width", css(box.w, sf));
    inner.setAttribute("height", css(box.h, sf));
    if (!inner.hasAttribute("viewBox")) inner.setAttribute("viewBox", "0 0 " + css(box.w, sf) + " " + css(box.h, sf));
    const aligned = ["x", "y", "w", "h"].every((key) => Math.abs(box[key] - unit[key]) < 0.01);
    const root = aligned ? inner : placedInUnit(inner, box, unit, sf);
    const known = new Set([...root.querySelectorAll("[id]")].map((node) => node.id));
    const defs = document.createElementNS(SVG_NS, "defs");
    let pending = referencedIds(root, new Set());
    for (let round = 0; pending.size > 0 && round < 32; round += 1) {
      const next = new Set();
      for (const id of pending) {
        if (known.has(id)) continue;
        known.add(id);
        const target = document.getElementById(id);
        if (!(target instanceof SVGElement)) throw new Error("missing #" + id);
        const copy = copyStyled(target, target.parentElement, !!target.querySelector("text, textPath"), false);
        defs.appendChild(copy);
        referencedIds(copy, next);
      }
      pending = next;
    }
    if (defs.childNodes.length > 0) root.insertBefore(defs, root.firstChild);
    return new XMLSerializer().serializeToString(root);
  };

  /** The image file behind an img element, fetched through the page (its network policy applies); null when it cannot be read. */
  const fetchBytes = async (el) => {
    try {
      const response = await fetch(el.currentSrc);
      if (!response.ok) return null;
      const data = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (let at = 0; at < data.length; at += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(at, at + 0x8000));
      return { type: response.headers.get("content-type") || "", base64: btoa(binary) };
    } catch (error) {
      return null;
    }
  };

  /**
   * A candidate picture alone on the transparent page where the unit is: an svg
   * (base64 text) filling the unit's rect, or the unit's own image file placed
   * the way a PowerPoint picture is (its frame, cut by the crop fractions,
   * rounded by the geometry). Returns the clip to screenshot.
   */
  const stageSource = async (slide, unit, spec, clipOf) => {
    const px = (value) => value + "px";
    const clip = clipOf(slide, unit);
    const host = document.createElement("div");
    host.setAttribute("data-mokun-temp", "");
    host.setAttribute("data-mokun-solo-unit", "atomic");
    host.style.cssText = "position:fixed;margin:0;padding:0;border:0;overflow:hidden;left:" + px(clip.x) + ";top:" + px(clip.y) +
      ";width:" + px(clip.width) + ";height:" + px(clip.height);
    const img = new Image();
    if (spec.svg) {
      img.src = "data:image/svg+xml;base64," + spec.svg;
      img.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;opacity:" + spec.opacity;
      host.appendChild(img);
    } else {
      const at = clipOf(slide, spec.frame);
      const geometry = spec.geometry;
      const radius = geometry.kind === "ellipse" ? "50%"
        : geometry.kind === "roundRect" ? px(geometry.adj / 100000 * Math.min(at.width, at.height)) : "0";
      const wrap = document.createElement("div");
      wrap.style.cssText = "position:absolute;overflow:hidden;opacity:" + spec.opacity + ";border-radius:" + radius +
        ";left:" + px(at.x - clip.x) + ";top:" + px(at.y - clip.y) + ";width:" + px(at.width) + ";height:" + px(at.height);
      const full = { w: at.width / (1 - spec.crop.l - spec.crop.r), h: at.height / (1 - spec.crop.t - spec.crop.b) };
      img.src = unit.leaf.currentSrc;
      img.style.cssText = "position:absolute;max-width:none;display:block;left:" + px(-spec.crop.l * full.w) + ";top:" + px(-spec.crop.t * full.h) +
        ";width:" + px(full.w) + ";height:" + px(full.h);
      wrap.appendChild(img);
      host.appendChild(wrap);
    }
    document.documentElement.setAttribute("data-mokun-solo-on", "solo");
    document.body.appendChild(host);
    await img.decode().catch(() => undefined);
    return clip;
  };
`;
