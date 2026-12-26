/**
 * Page-script source of the low-contrast check (spliced into
 * `render-inspect.ts`): colors, the effective backdrop, whether text is painted
 * at all, how an element is named, and the scan itself. Evaluated in the page;
 * the sections need the including script's `DETAIL`, `MAX_ELEMENTS` and
 * `MAX_REPORTED`, and each other in this order.
 */

export const CONTRAST_COLOR_SOURCE = `const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const known = new Map();
  const rgba = (value) => {
    if (known.has(value)) return known.get(value);
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = "#000";
    probe.fillStyle = value;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    const color = { r, g, b, a: a / 255 };
    known.set(value, color);
    return color;
  };
  const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a);
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const mix = (t, b) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
    return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
  };`;

export const CONTRAST_BACKDROP_SOURCE = `let grounded = true;
  const boxes = new Map();
  const box = (node) => {
    if (!boxes.has(node)) boxes.set(node, node.getBoundingClientRect());
    return boxes.get(node);
  };
  const overlaps = (a, b) =>
    Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
  const background = (el, rect) => {
    const layers = [];
    let opaque = false;
    for (let node = el; node && node.nodeType === 1 && !opaque; node = node.parentElement) {
      // An ancestor paints only inside its own box: text positioned outside it (a label above a bar) sits on what is behind the ancestor. The root and body paint the whole canvas.
      const onCanvas = node === document.documentElement || node === document.body;
      if (!onCanvas && !overlaps(rect, box(node))) continue;
      const style = getComputedStyle(node);
      if (style.backgroundImage !== "none") return null;
      const color = rgba(style.backgroundColor);
      if (color.a > 0) layers.push(color);
      opaque = color.a >= 0.99;
    }
    grounded = opaque;
    return layers.reduceRight((below, layer) => over(layer, below), { r: 255, g: 255, b: 255, a: 1 });
  };`;

export const CONTRAST_VISIBILITY_SOURCE = `const luminance = ({ r, g, b }) => {
    const [lr, lg, lb] = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const visibleOpacity = (el) => {
    let opacity = 1;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return 0;
      opacity *= Number(style.opacity);
    }
    return opacity;
  };
  const coveredByMedia = (el, rect) => {
    if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) return false;
    const x = Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
    const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
    const stack = document.elementsFromPoint(x, y);
    const below = stack.slice(stack.indexOf(el) + 1);
    return below.some((node) => !node.contains(el) && (/^(IMG|VIDEO|CANVAS|PICTURE|SVG)$/i.test(node.tagName) ||
      getComputedStyle(node).backgroundImage !== "none"));
  };
  // Text whose whole box lies outside an ancestor that clips its overflow is never painted. Only ancestors in the element's containing-block chain clip it: an absolutely positioned box escapes the clipping ancestors below its containing block, a fixed one escapes them all (transforms are not modelled, so such text stays measured).
  const clippedAway = (el, rect) => {
    let mode = getComputedStyle(el).position;
    let visible = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (mode === "fixed") return false;
      const contains = mode !== "absolute" || style.position !== "static";
      if (!contains) continue;
      if (style.position !== "static") mode = style.position;
      const clips = (value) => value === "hidden" || value === "clip";
      const nodeBox = node.getBoundingClientRect();
      if (clips(style.overflowX)) {
        visible.left = Math.max(visible.left, nodeBox.left);
        visible.right = Math.min(visible.right, nodeBox.right);
      }
      if (clips(style.overflowY)) {
        visible.top = Math.max(visible.top, nodeBox.top);
        visible.bottom = Math.min(visible.bottom, nodeBox.bottom);
      }
      if (visible.right <= visible.left || visible.bottom <= visible.top) return true;
    }
    return false;
  };`;

export const CONTRAST_NAMING_SOURCE = `const name = (el) => {
    const id = el.id ? "#" + el.id : "";
    const cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).filter(Boolean)[0] : "";
    return el.tagName.toLowerCase() + id + (cls ? "." + cls : "");
  };
  const hex = ({ r, g, b }) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const path = (el) => {
    const parts = [];
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const cls = typeof node.className === "string" ? node.className.trim().split(/\\s+/).filter(Boolean)[0] : "";
      const index = node.parentElement ? [...node.parentElement.children].indexOf(node) + 1 : 1;
      parts.unshift(node.tagName.toLowerCase() + (cls ? "." + cls : "") + ":nth-child(" + index + ")");
    }
    return parts.join(" > ");
  };`;

export const CONTRAST_SCAN_SOURCE = `const found = new Map();
  let scanned = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (scanned >= MAX_ELEMENTS) break;
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
    if (!/[\\p{L}\\p{N}]/u.test(text)) continue;
    scanned += 1;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (el.closest('[aria-hidden="true"]') || clippedAway(el, rect)) continue;
    const opacity = visibleOpacity(el);
    const fg = rgba(style.color);
    if (fg.a * opacity < 0.5) continue;
    if (style.webkitTextFillColor === "rgba(0, 0, 0, 0)" || style.backgroundClip === "text") continue;
    const bg = background(el, rect);
    if (!bg || coveredByMedia(el, rect)) continue;
    const solid = over({ ...fg, a: fg.a * opacity }, bg);
    const [light, dark] = [luminance(solid), luminance(bg)].sort((a, b) => b - a);
    const ratio = (light + 0.05) / (dark + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const needs = large ? 3 : 4.5;
    if (Math.round(ratio * 10) / 10 >= needs) continue;
    const key = DETAIL ? el : name(el);
    if (!found.has(key) || found.get(key).ratio > ratio) {
      const entry = { ratio, text: name(el) + " " + ratio.toFixed(1) + ":1 (needs " + needs + ":1)" };
      if (DETAIL) entry.detail = { path: path(el), text: text.replace(/\\s+/g, " ").trim().slice(0, 60), fg: hex(solid), bg: hex(bg), canvas: !grounded, ratio: Math.round(ratio * 100) / 100, needs, fontSize: size };
      found.set(key, entry);
    }
  }
  const ranked = [...found.values()].sort((a, b) => a.ratio - b.ratio).slice(0, MAX_REPORTED);
  return DETAIL ? ranked.map((entry) => entry.detail) : ranked.map((entry) => entry.text);`;
