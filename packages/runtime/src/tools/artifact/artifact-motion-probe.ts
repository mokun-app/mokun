/**
 * The scripts that run inside a film page for the motion check and the contact sheet: the boxes of
 * its text, its stage, and the elements whose stylesheet transform the registered timeline
 * overwrites. They return plain JSON that the pure analyzers in `artifact-motion-frames.ts` read.
 */

/**
 * Text elements the probe reports per sample: bounds the cost of a text-heavy page.
 * @provenance cap
 */
export const MAX_TEXT_BOXES = 80;

/**
 * Elements the picture-state probe reads per sample.
 * @provenance cap
 */
export const MAX_STATE_ELEMENTS = 400;

/**
 * Timeline elements the probe names whose transform the timeline replaces.
 * @provenance cap
 */
export const MAX_REPLACED_TRANSFORMS = 6;

/**
 * Page-side `transformParts(value)`: which of a computed `transform` matrix's components differ from
 * the identity — `translate`, `rotate` (rotation or skew), `scale` (or a mirror) and `perspective`.
 */
export const TRANSFORM_PARTS_SOURCE = `
  const transformParts = (value) => {
    const parts = { translate: false, rotate: false, scale: false, perspective: false };
    const match = /^matrix(3d)?\\(([^)]*)\\)$/.exec(value);
    if (!match) return parts;
    const m = match[2].split(",").map(Number);
    const off = (...values) => values.some((v) => Math.abs(v) > 1e-4);
    const far = (v) => Math.abs(v - 1) > 1e-4;
    if (match[1] && m.length === 16) {
      parts.translate = off(m[12], m[13], m[14]);
      parts.rotate = off(m[1], m[2], m[4], m[6], m[8], m[9]);
      parts.scale = far(Math.hypot(m[0], m[1], m[2])) || far(Math.hypot(m[4], m[5], m[6])) || far(Math.hypot(m[8], m[9], m[10]));
      parts.perspective = off(m[3], m[7], m[11]) || far(m[15]);
    } else if (m.length === 6) {
      const [a, b, c, d, e, f] = m;
      parts.translate = off(e, f);
      parts.rotate = off(b, c) || (a < 0 && d < 0);
      parts.scale = far(Math.hypot(a, b)) || far(Math.hypot(c, d)) || a * d - b * c < 0;
    }
    return parts;
  };
  const warpedBy = (el) => {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const parts = transformParts(getComputedStyle(node).transform);
      if (parts.rotate || parts.perspective) return true;
    }
    return false;
  };
`;

/**
 * Page-side helpers shared by both scripts: `name(el)`, `eachDeclaration(el, take)` (the stylesheet
 * rules matching an element, in cascade order, then its inline style), `declaredPx(el)`, `warpedBy(el)`
 * (the element or an ancestor is rotated, skewed or in perspective, so its bounding rect is a
 * projection) and `stageOf()` — `[data-mokun-stage]`, else the largest fixed-size element that fills
 * the viewport and is not warped.
 */
export const STAGE_HELPERS = `${TRANSFORM_PARTS_SOURCE}
  const name = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).filter(Boolean)[0] : "";
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
  };
  const eachDeclaration = (el, take) => {
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.selectorText) {
          let hit = false;
          try { hit = el.matches(rule.selectorText); } catch (error) { /* a selector this engine cannot match */ }
          if (hit) take(rule.style);
        } else if (rule.cssRules && (!rule.media || matchMedia(rule.media.mediaText).matches)) {
          walk(rule.cssRules);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try { walk(sheet.cssRules); } catch (error) { /* a cross-origin sheet declares nothing readable */ }
    }
    take(el.style);
  };
  const declaredPx = (el) => {
    let w = null;
    let h = null;
    eachDeclaration(el, (style) => {
      const pw = /^([\\d.]+)px$/.exec(style.width);
      const ph = /^([\\d.]+)px$/.exec(style.height);
      if (pw) w = Number(pw[1]);
      if (ph) h = Number(ph[1]);
    });
    return w && h ? { w, h } : null;
  };
  const stageOf = () => {
    const view = innerWidth * innerHeight;
    let el = document.querySelector("[data-mokun-stage]");
    let declared = el ? declaredPx(el) : null;
    if (!el) {
      let best = 0;
      for (const node of document.body.querySelectorAll("*")) {
        const r = node.getBoundingClientRect();
        const size = r.width * r.height;
        if (size < view * 0.9 - 1 || size <= best) continue;
        const px = declaredPx(node);
        if (px && !warpedBy(node)) { el = node; declared = px; best = size; }
      }
    }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const layout = el.offsetWidth > 0 && el.offsetHeight > 0 ? { w: el.offsetWidth, h: el.offsetHeight } : null;
    return { el, box: { name: name(el), x: r.left, y: r.top, w: r.width, h: r.height, declared, layout, warped: warpedBy(el) } };
  };
`;

/**
 * The elements the registered timeline tweens a transform property of (`x`, `scale`, `rotate` …;
 * the timeline's children and their tweens, read off Anime.js's internals) while their stylesheet declares a
 * transform component the timeline does not tween: a tween writes the inline `transform` from its
 * own properties, so a declared translation, rotation or scale that no tween covers is gone from the
 * first frame (a declared `scale(0.9)` under a `scale` tween loses nothing). Read once; the
 * stylesheet does not change while the film plays.
 */
const REPLACED_TRANSFORMS = `
  const replacedTransforms = () => {
    if (window.__mokunReplaced) return window.__mokunReplaced;
    const timeline = window.__mokunMotion && window.__mokunMotion.timeline;
    const tweened = new Map();
    const walk = (node, depth) => {
      let visited = 0;
      for (let child = node && node._head; child && visited < 5000; child = child._next, visited += 1) {
        if (typeof child.property === "string") {
          const transform = child._tweenType === 3 || /^(translate[XYZ]?|rotate[XYZ]?|scale[XYZ]?|skew[XY]?|perspective|[xyz])$/.test(child.property);
          if (transform && child.target instanceof Element) {
            const props = tweened.get(child.target) || new Set();
            props.add(child.property);
            tweened.set(child.target, props);
          }
        } else if (depth < 4) {
          walk(child, depth + 1);
        }
      }
    };
    walk(timeline, 0);
    const COVERS = { translate: /^(translate[XYZ]?|[xyz])$/, rotate: /^(rotate[XYZ]?|skew[XY]?)$/, scale: /^scale[XYZ]?$/, perspective: /^perspective$/ };
    const out = [];
    for (const [el, props] of tweened) {
      if (out.length >= ${MAX_REPLACED_TRANSFORMS}) break;
      const inline = el.style.transform;
      let css = "none";
      try {
        el.style.transform = "";
        css = getComputedStyle(el).transform;
      } finally {
        el.style.transform = inline;
      }
      const parts = transformParts(css);
      const lost = Object.keys(COVERS).filter((part) => parts[part] && ![...props].some((prop) => COVERS[part].test(prop)));
      if (lost.length === 0) continue;
      let declared = "";
      eachDeclaration(el, (style) => { if (style !== el.style && style.transform && style.transform !== "none") declared = style.transform; });
      out.push({ name: name(el), declared: declared || css, props: [...props], lost });
    }
    window.__mokunReplaced = out;
    return out;
  };
`;

/**
 * Page-side `pictureState()`: per element of the body (document order, so an index names the same
 * element at every time) whether it is drawn at all (`display`, `visibility`) and its effective opacity (its own times its ancestors').
 * Elements a CSS animation drives are left out: seeking the timeline does not rewind those.
 */
const PICTURE_STATE = `
  const pictureState = () => {
    const out = [];
    const through = new Map();
    const base = (el) => {
      let value = 1;
      for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === "none") return 0;
        value *= Number(style.opacity);
      }
      return value;
    };
    for (const el of document.body.querySelectorAll("*")) {
      if (out.length >= ${MAX_STATE_ELEMENTS}) break;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      const style = getComputedStyle(el);
      const parent = el.parentElement;
      const above = through.has(parent) ? through.get(parent) : base(parent);
      const reach = style.display === "none" ? 0 : above * Number(style.opacity);
      through.set(el, reach);
      const driven = el.getAnimations().length > 0;
      out.push(driven ? null : { name: name(el), shown: style.display === "none" ? "none" : style.visibility === "visible" ? "visible" : "hidden", opacity: reach });
    }
    return out;
  };`;

/** Runs in the page: `pictureState()` alone, for a time the film is revisited at after seeking back. */
export const PICTURE_STATE_SCRIPT = `(() => {
  ${STAGE_HELPERS}
  ${PICTURE_STATE}
  return pictureState();
})()`;

/**
 * Runs in the page: `{ boxes, stage, viewport, replaced, state }` — the boxes of every visible text element,
 * the stage, the viewport, the elements whose CSS transform the timeline overwrites and the picture
 * state, for `analyzeTextBoxes`, `replacedTransformFindings` and `scrubbedBackFindings`.
 */
export const TEXT_BOXES_SCRIPT = `(() => {
  const MAX = ${MAX_TEXT_BOXES};
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|HEAD|META|LINK)$/;
  const keys = (window.__mokunTextKeys = window.__mokunTextKeys || new WeakMap());
  const opacityOf = (el) => {
    let opacity = 1;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return 0;
      if (node.getAttribute("aria-hidden") === "true") return 0;
      opacity *= Number(style.opacity);
    }
    return opacity;
  };
  ${STAGE_HELPERS}
  ${REPLACED_TRANSFORMS}
  ${PICTURE_STATE}
  const viewport = { x: 0, y: 0, w: innerWidth, h: innerHeight };
  const clipOf = (el) => {
    let { x, y, w, h } = viewport;
    for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const rect = node.getBoundingClientRect();
      const right = Math.min(x + w, rect.right);
      const bottom = Math.min(y + h, rect.bottom);
      x = Math.max(x, rect.left);
      y = Math.max(y, rect.top);
      w = Math.max(0, right - x);
      h = Math.max(0, bottom - y);
    }
    return { x, y, w, h };
  };
  const opaque = (node) => {
    if (opacityOf(node) < 0.9) return false;
    if (/^(IMG|VIDEO|CANVAS|PICTURE|SVG)$/i.test(node.tagName)) return true;
    const style = getComputedStyle(node);
    const alpha = /rgba\\([^)]*,\\s*([\\d.]+)\\)$/.exec(style.backgroundColor);
    return style.backgroundImage !== "none" || (style.backgroundColor !== "rgba(0, 0, 0, 0)" && (!alpha || Number(alpha[1]) >= 0.9));
  };
  const stage = stageOf();
  const out = [];
  let nextKey = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (out.length >= MAX) break;
    if (SKIP.test(el.tagName)) continue;
    const texts = [...el.childNodes].filter((n) => n.nodeType === 3 && /[\\p{L}\\p{N}]/u.test(n.textContent));
    if (texts.length === 0) continue;
    const range = document.createRange();
    let box = null;
    for (const text of texts) {
      range.selectNodeContents(text);
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        box = box
          ? { l: Math.min(box.l, r.left), t: Math.min(box.t, r.top), r: Math.max(box.r, r.right), b: Math.max(box.b, r.bottom) }
          : { l: r.left, t: r.top, r: r.right, b: r.bottom };
      }
    }
    if (!box) continue;
    if (!keys.has(el)) keys.set(el, "t" + nextKey++);
    const opacity = opacityOf(el);
    const clip = clipOf(el);
    let coveredBy = null;
    const cx = (box.l + box.r) / 2;
    const cy = (box.t + box.b) / 2;
    if (opacity >= 0.6 && cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
      const stack = document.elementsFromPoint(cx, cy);
      const above = stack.slice(0, Math.max(0, stack.indexOf(el)));
      const cover = above.find((node) => !node.contains(el) && !el.contains(node) && opaque(node));
      if (cover) coveredBy = name(cover);
    }
    const within = [];
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      if (keys.has(node)) within.push(keys.get(node));
    }
    out.push({ key: keys.get(el), name: name(el), x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t, opacity, clip, coveredBy, within, inStage: Boolean(stage && stage.el.contains(el)) });
  }
  return { boxes: out, stage: stage ? stage.box : null, viewport: { w: innerWidth, h: innerHeight }, replaced: replacedTransforms(), state: pictureState() };
})()`;

/** Runs in the page: the stage's box (see `StageBox`), or null when there is none or it is warped (a projection is no frame to crop to) — what the contact sheet crops its tiles to. */
export const STAGE_BOX_SCRIPT = `(() => {
  ${STAGE_HELPERS}
  const stage = stageOf();
  return stage && !stage.box.warped ? stage.box : null;
})()`;
