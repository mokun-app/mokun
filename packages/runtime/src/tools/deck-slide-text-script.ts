/**
 * The page script that reads one deck slide's text structurally (editable
 * PowerPoint export, `artifact-export-pptx-editable.ts`). It runs in the
 * rendered deck: block-level text containers become text boxes with their
 * geometry and computed typography, `ul` / `ol` become one box of bulleted
 * paragraphs, and every box it takes is marked so the background capture can
 * hide exactly that text. Anything it cannot place faithfully (rotated text,
 * line clamps, icon fonts, invisible text) is left unmarked and stays in the
 * picture of the element that holds it (`deck-slide-layer-script.ts`).
 */

import { DECK_CHART_NATIVE_ATTRIBUTE } from "./deck-chart-script.js";
import { DECK_LINK_SOURCE, type DeckLink } from "./deck-link-script.js";
import { DECK_PAGE_STYLE_SOURCE } from "./deck-page-script-common.js";
import { DECK_TEXT_GRADIENT_SOURCE, type DeckTextGradient } from "./deck-text-gradient.js";
import { DECK_TABLE_NATIVE_ATTRIBUTE } from "./deck-table-script.js";

/** Pixels in the slide's own coordinate space (origin: the slide's top-left corner). */
export interface DeckTextRun {
  text: string;
  /** A soft line break precedes this run. */
  breakBefore?: boolean;
  font: string;
  sizePx: number;
  bold: boolean;
  /** The CSS weight (100–900); absent where only `bold` is known. */
  weight?: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** `super` | `sub` baseline shift. */
  shift?: "super" | "sub";
  /** RRGGBB; a gradient run's first stop. */
  color: string;
  /** 0–1, text opacity including every ancestor's. */
  alpha: number;
  /** The linear gradient the glyphs are painted with (`background-clip: text`); the stops' own alpha is not in `alpha`. */
  gradient?: DeckTextGradient;
  spacingPx: number;
  /** The hyperlink the run's text sits in. */
  link?: DeckLink;
}

export interface DeckTextBullet {
  /** `bullet` = a character, `number` = auto-numbered. */
  kind: "bullet" | "number";
  /** PowerPoint auto-number scheme (`arabicPeriod`, `alphaLcPeriod` …) for `number`. */
  scheme?: string;
  /** Unicode hex of the bullet character for `bullet`. */
  code?: string;
  startAt?: number;
}

export interface DeckTextParagraph {
  runs: DeckTextRun[];
  align: "left" | "center" | "right" | "justify";
  lineHeightPx: number;
  /** Gap above the paragraph inside its box. */
  spaceBeforePx: number;
  /** Nesting depth of a list paragraph. */
  level: number;
  bullet?: DeckTextBullet;
}

/** A placeholder an element declares (`data-ph`, `data-ph-idx`): the box is that placeholder of its slide's layout. */
export interface DeckPlaceholder {
  /** `title`, `ctrTitle`, `subTitle`, `body`, `dt`, `ftr`, `sldNum` … as PowerPoint names them. */
  type: string;
  idx?: number;
}

export interface DeckTextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A one-line text keeps to its line (no wrapping at the box edge). */
  wrap: boolean;
  rtl: boolean;
  /** Hanging indent of list bullets in px (0 without bullets). */
  indentPx: number;
  paragraphs: DeckTextParagraph[];
  /** Paint position among the slide's layers (`deck-slide-layer-script.ts`); text without one sits on top. */
  paintKey?: number;
  /** The own-paint layer unit (`deck-slide-layer-script.ts`) whose element contains this text. */
  parent?: number;
  /** The element declared itself a placeholder and all of its text was read into this one box. */
  ph?: DeckPlaceholder;
}

export interface DeckSlideText {
  width: number;
  height: number;
  boxes: DeckTextBox[];
  /** Set when the slide's text could not be read: the slide stays an image. */
  failed?: string;
}

/** Hides the text of marked boxes while borders, images and backgrounds stay. */
export const DECK_TEXT_HIDE_CSS = `
[data-mokun-text], [data-mokun-text] * {
  color: transparent !important;
  -webkit-text-fill-color: transparent !important;
  -webkit-text-stroke-color: transparent !important;
  text-shadow: none !important;
  caret-color: transparent !important;
  text-decoration-color: transparent !important;
}
[data-mokun-text]::marker, [data-mokun-text] *::marker { color: transparent !important; }
[data-mokun-text-clip] { background-image: none !important; }`;

/** Most text boxes read from one slide; the rest of its text stays in the image. */
export const MAX_BOXES_PER_SLIDE = 400; // @provenance cap

/**
 * Installs `window.__mokunDeckText` = `{ count, slide(index) }` in the page.
 * Plain JS on purpose: a transpiler that injects helpers would break it in the page.
 */
export const DECK_SLIDE_TEXT_SCRIPT = String.raw`(() => {
  const MAX_BOXES = __MAX_BOXES__;
  const slides = [...document.querySelectorAll("[data-deck] > [data-slide]")];
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "CANVAS", "VIDEO", "AUDIO",
    "IFRAME", "OBJECT", "EMBED", "IMG", "PICTURE", "INPUT", "TEXTAREA", "SELECT", "HEAD"]);
  const ICON_FONT = /icon|symbols|awesome|phosphor|lucide|glyph/i;
  const PRIVATE_USE = /[\uE000-\uF8FF]/;
  const NOTES = "[data-notes]";
  const LIST_SCHEMES = { decimal: "arabicPeriod", "decimal-leading-zero": "arabicPeriod",
    "lower-alpha": "alphaLcPeriod", "lower-latin": "alphaLcPeriod", "upper-alpha": "alphaUcPeriod",
    "upper-latin": "alphaUcPeriod", "lower-roman": "romanLcPeriod", "upper-roman": "romanUcPeriod" };
  const LIST_CODES = { disc: "2022", circle: "25CB", square: "25AA" };

  ${DECK_PAGE_STYLE_SOURCE}
  ${DECK_LINK_SOURCE}
  ${DECK_TEXT_GRADIENT_SOURCE}

  const chains = new Map();
  /** Opacity and rotation accumulated from the slide down to el. */
  const chainOf = (el, slide) => {
    if (el === slide || !el || el === document.documentElement) return { opacity: 1, rotated: false };
    let known = chains.get(el);
    if (known) return known;
    const parent = chainOf(el.parentElement, slide);
    const style = cs(el);
    let rotated = parent.rotated;
    if (!rotated && style.transform && style.transform !== "none") {
      const m = style.transform.match(/-?[\d.e-]+/g);
      const v = m ? m.map(Number) : [];
      rotated = style.transform.startsWith("matrix3d")
        ? Math.abs(v[1]) > 1e-3 || Math.abs(v[4]) > 1e-3 || Math.abs(v[2]) > 1e-3 || Math.abs(v[8]) > 1e-3
        : Math.abs(v[1]) > 1e-3 || Math.abs(v[2]) > 1e-3;
    }
    known = { opacity: parent.opacity * (parseFloat(style.opacity) || 0), rotated };
    chains.set(el, known);
    return known;
  };

  const isSkipped = (el) =>
    SKIP.has(el.tagName) || el instanceof SVGElement || el.matches(NOTES) || el.hasAttribute("data-mokun-text") ||
    el.hasAttribute("__CHART_ATTRIBUTE__") || el.hasAttribute("__TABLE_ATTRIBUTE__");
  const isHidden = (el) => {
    const style = cs(el);
    return style.display === "none" || style.visibility !== "visible" || style.opacity === "0";
  };
  const INLINE = new Set(["inline", "inline-block", "contents", "ruby"]);
  const inlineLevel = (el) => {
    if (el.tagName === "BR") return true;
    if (!INLINE.has(cs(el).display)) return false;
    for (const child of el.querySelectorAll("*")) {
      if (!INLINE.has(cs(child).display) && child.tagName !== "BR" && !SKIP.has(child.tagName) &&
        !(child instanceof SVGElement)) return false;
    }
    return true;
  };

  const transformCase = (text, mode) => {
    if (mode === "uppercase") return text.toUpperCase();
    if (mode === "lowercase") return text.toLowerCase();
    if (mode === "capitalize") return text.replace(/(^|\s)(\S)/gu, (m, lead, ch) => lead + ch.toUpperCase());
    return text;
  };

  /** Decoration lines from el up to (and including) the container. */
  const decorated = (el, container, line) => {
    for (let node = el; node; node = node.parentElement) {
      if (cs(node).textDecorationLine.includes(line)) return true;
      if (node === container) break;
    }
    return false;
  };

  /** The element from el up to the slide that clips its background to the glyphs: the gradient shows through them. */
  const clipHost = (el, slide) => {
    for (let node = el; node && node !== slide; node = node.parentElement) {
      const style = cs(node);
      if (style.backgroundClip === "text" || style.webkitBackgroundClip === "text") return node;
    }
    return null;
  };

  /** The look of text in el; "invisible" for text nobody sees, null for text that is not plain text (icon fonts). */
  const runStyle = (el, container, slide, ctx) => {
    const style = cs(el);
    const chain = chainOf(el, slide);
    if (ICON_FONT.test(style.fontFamily)) return null;
    let fill = color(style.webkitTextFillColor || style.color);
    let gradient;
    if (fill.a < 0.02) {
      const host = clipHost(el, slide);
      if (!host) return "invisible";
      const image = cs(host).backgroundImage;
      gradient = parseLinearGradient(image, host.offsetWidth, host.offsetHeight) || undefined;
      const token = image.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i);
      fill = gradient ? { hex: gradient.stops[0].color, a: 1 } : token ? color(token[0]) : { hex: "000000", a: 1 };
      ctx.clip.add(host);
    }
    const sf = ctx.scale;
    return {
      font: family(style.fontFamily),
      sizePx: (parseFloat(style.fontSize) || 16) * sf,
      bold: (parseInt(style.fontWeight, 10) || 400) >= 600,
      weight: parseInt(style.fontWeight, 10) || 400,
      italic: style.fontStyle === "italic" || style.fontStyle === "oblique",
      underline: decorated(el, container, "underline"),
      strike: decorated(el, container, "line-through"),
      shift: style.verticalAlign === "super" ? "super" : style.verticalAlign === "sub" ? "sub" : undefined,
      color: fill.hex,
      alpha: Math.max(0, Math.min(1, fill.a * chain.opacity)),
      gradient,
      spacingPx: (style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing) || 0) * sf,
      link: linkOf(el)
    };
  };

  /** Raw text pieces of a node group in document order; null when a piece cannot be placed. */
  const gather = (nodes, container, slide, ctx) => {
    const out = [];
    let ok = true;
    const visit = (node) => {
      if (!ok) return;
      if (node.nodeType === 3) {
        const parent = node.parentElement;
        if (!parent || !node.nodeValue) return;
        if (PRIVATE_USE.test(node.nodeValue)) { ok = false; return; }
        const style = cs(parent);
        const text = transformCase(node.nodeValue, style.textTransform);
        const look = runStyle(parent, container, slide, ctx);
        if (look === "invisible" || !text) return;
        if (!look) { ok = false; return; }
        out.push({ text, look });
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.tagName === "BR") { out.push({ br: true }); return; }
      if (node.tagName === "WBR" || isSkipped(node) || isHidden(node)) return;
      for (const child of node.childNodes) visit(child);
    };
    for (const node of nodes) visit(node);
    return ok ? out : null;
  };

  /** White space collapsed the way the container renders it, runs merged. */
  const buildRuns = (pieces, container) => {
    const white = cs(container).whiteSpace;
    const keep = white === "pre" || white === "pre-wrap" || white === "break-spaces";
    const keepBreaks = keep || white === "pre-line";
    const runs = [];
    let pendingBreak = false;
    let atLineStart = true;
    const push = (text, look) => {
      const last = runs[runs.length - 1];
      const same = last && !pendingBreak && JSON.stringify(last.look) === JSON.stringify(look);
      if (same) last.text += text;
      else runs.push({ text, look, breakBefore: pendingBreak && runs.length > 0 });
      pendingBreak = false;
      atLineStart = false;
    };
    for (const piece of pieces) {
      if (piece.br) { pendingBreak = true; atLineStart = true; continue; }
      let text = piece.text;
      const lines = keepBreaks ? text.split(/\r?\n/) : [text];
      lines.forEach((line, index) => {
        if (index > 0) { pendingBreak = true; atLineStart = true; }
        let value = keep ? line : line.replace(/[ \t\f\r\n]+/g, " ");
        if (!keep && atLineStart) value = value.replace(/^ /, "");
        else if (!keep && runs.length > 0 && !pendingBreak && /^ /.test(value) && /\s$/.test(runs[runs.length - 1].text)) value = value.slice(1);
        if (value) push(value, piece.look);
      });
    }
    if (!keep) {
      for (let i = runs.length - 1; i >= 0; i--) {
        if (runs[i].breakBefore) break;
        runs[i].text = runs[i].text.replace(/ +$/, "");
        if (runs[i].text) break;
      }
      const cleaned = runs.filter((run) => run.text !== "");
      return cleaned;
    }
    return runs;
  };

  const union = (rects) => {
    let box = null;
    for (const r of rects) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      box = box
        ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
            right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return box;
  };

  const lineRects = (rects) => {
    const sorted = [...rects].filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
    const lines = [];
    for (const r of sorted) {
      const line = lines[lines.length - 1];
      if (line && r.top < line.bottom - 0.3 * (line.bottom - line.top)) {
        line.bottom = Math.max(line.bottom, r.bottom);
        line.top = Math.min(line.top, r.top);
      } else lines.push({ top: r.top, bottom: r.bottom });
    }
    return lines;
  };

  const alignOf = (style) => {
    const rtl = style.direction === "rtl";
    switch (style.textAlign) {
      case "center": return "center";
      case "right": return "right";
      case "left": return "left";
      case "justify": return "justify";
      case "end": return rtl ? "left" : "right";
      default: return rtl ? "right" : "left";
    }
  };

  const truncated = (style) =>
    (style.webkitLineClamp && style.webkitLineClamp !== "none") || style.textOverflow === "ellipsis";

  /** One paragraph from a node group inside container; null when nothing places. */
  const paragraphOf = (nodes, container, slide, ctx) => {
    const style = cs(container);
    if (truncated(style) || chainOf(container, slide).rotated || chainOf(container, slide).opacity < 0.02) return null;
    const local = { scale: ctx.scale, clip: new Set() };
    const pieces = gather(nodes, container, slide, local);
    if (!pieces) return null;
    const runs = buildRuns(pieces, container);
    if (!runs.some((run) => run.text.trim())) return null;
    const range = document.createRange();
    range.setStartBefore(nodes[0]);
    range.setEndAfter(nodes[nodes.length - 1]);
    const rects = [...range.getClientRects()];
    const box = union(rects);
    if (!box) return null;
    const sr = slide.getBoundingClientRect();
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    if (cx < sr.left || cx > sr.right || cy < sr.top || cy > sr.bottom) return null;
    const sf = local.scale;
    for (const el of local.clip) ctx.clip.add(el);
    const first = runs[0].look;
    const lh = style.lineHeight === "normal" ? first.sizePx * 1.2 : (parseFloat(style.lineHeight) || first.sizePx * 1.2) * sf;
    const lines = lineRects(rects);
    return { runs, box, lines, lineHeightPx: lh, style, container };
  };

  const contentBox = (el, sf) => {
    const r = el.getBoundingClientRect();
    const s = cs(el);
    const left = r.left + (parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft)) * sf;
    const right = r.right - (parseFloat(s.borderRightWidth) + parseFloat(s.paddingRight)) * sf;
    return { left, right };
  };

  const scaleOf = (el) => {
    const r = el.getBoundingClientRect();
    return el.offsetWidth > 0 && r.width > 0 ? r.width / el.offsetWidth : 1;
  };

  const finishParagraph = (p, extra) => ({
    runs: p.runs.map((run) => ({ text: run.text, breakBefore: run.breakBefore || undefined, ...run.look })),
    align: alignOf(p.style),
    lineHeightPx: p.lineHeightPx,
    spaceBeforePx: 0,
    level: 0,
    ...extra
  });

  /** A lone text container → one text box. */
  const singleBox = (p, slide, ctx) => {
    const sr = slide.getBoundingClientRect();
    const sf = ctx.scale;
    const lines = Math.max(1, p.lines.length);
    const naturalH = (p.lines[0] ? p.lines[0].bottom - p.lines[0].top : p.lineHeightPx);
    const top = p.box.top - (p.lineHeightPx - naturalH) / 2;
    const content = contentBox(p.container, sf);
    const paragraph = finishParagraph(p, {});
    let x, w;
    if (lines === 1) {
      const width = (p.box.right - p.box.left) * 1.04 + 2;
      if (paragraph.align === "center") x = (p.box.left + p.box.right) / 2 - width / 2;
      else if (paragraph.align === "right") x = p.box.right - width;
      else x = p.box.left;
      w = width;
    } else {
      x = Math.min(content.left, p.box.left);
      w = Math.max(content.right, p.box.right) - x;
    }
    return {
      x: x - sr.left, y: top - sr.top, w, h: lines * p.lineHeightPx, wrap: lines > 1,
      rtl: cs(p.container).direction === "rtl", indentPx: 0, paragraphs: [paragraph]
    };
  };

  const bulletOf = (li, list) => {
    const after = getComputedStyle(li, "::before").content;
    if (after && after !== "none" && after !== "normal") return null;
    const type = cs(li).listStyleType;
    if (type === "none") return null;
    if (list.tagName === "OL" || LIST_SCHEMES[type]) {
      const start = parseInt(list.getAttribute("start") || "1", 10);
      return { kind: "number", scheme: LIST_SCHEMES[type] || "arabicPeriod", startAt: start > 1 ? start : undefined };
    }
    return { kind: "bullet", code: LIST_CODES[type] || "2022" };
  };

  /** Flatten the blocks under el into paragraphs; the first one takes the pending bullet. */
  const flatten = (el, level, out, slide, ctx, pending) => {
    let group = [];
    const flush = () => {
      if (group.length === 0) return;
      const p = paragraphOf(group, el, slide, ctx);
      group = [];
      if (!p) return;
      out.push({ p, level, bullet: pending.value });
      pending.value = null;
    };
    for (const node of el.childNodes) {
      if (node.nodeType === 3) { group.push(node); continue; }
      if (node.nodeType !== 1 || isSkipped(node)) continue;
      if (isHidden(node)) continue;
      if (inlineLevel(node)) { group.push(node); continue; }
      flush();
      if (node.tagName === "UL" || node.tagName === "OL") listItems(node, level + 1, out, slide, ctx);
      else flatten(node, level, out, slide, ctx, pending);
    }
    flush();
  };

  const listItems = (list, level, out, slide, ctx) => {
    for (const li of list.children) {
      if (li.tagName !== "LI" || isHidden(li) || isSkipped(li)) continue;
      flatten(li, level, out, slide, ctx, { value: bulletOf(li, list) });
    }
  };

  /** A list whose items stack in one column reads as one box of paragraphs. */
  const stacked = (list) => {
    const items = [...list.children].filter((li) => li.tagName === "LI" && !isHidden(li));
    if (items.length === 0) return false;
    let bottom = -Infinity;
    const left = items[0].getBoundingClientRect().left;
    return items.every((li) => {
      const r = li.getBoundingClientRect();
      const fine = Math.abs(r.left - left) < 3 && r.top >= bottom - 2;
      bottom = r.bottom;
      return fine;
    });
  };

  const listBox = (entries, list, slide, ctx) => {
    const sr = slide.getBoundingClientRect();
    const sf = ctx.scale;
    const fontPx = entries[0].p.runs[0].look.sizePx;
    const pad = (parseFloat(cs(list).paddingLeft) || 0) * sf;
    const indentPx = entries.some((e) => e.bullet) ? Math.min(80, Math.max(12, pad, fontPx * 0.9)) : 0;
    const top = entries.map((e) => {
      const natural = e.p.lines[0] ? e.p.lines[0].bottom - e.p.lines[0].top : e.p.lineHeightPx;
      return e.p.box.top - (e.p.lineHeightPx - natural) / 2;
    });
    const bottom = entries.map((e, i) => top[i] + Math.max(1, e.p.lines.length) * e.p.lineHeightPx);
    const base = entries.find((e) => e.level === 0) || entries[0];
    const textLeft = Math.min(...entries.filter((e) => e.level === base.level).map((e) => contentBox(e.p.container, sf).left));
    const left = textLeft - indentPx * (base.level + 1);
    const right = Math.max(...entries.map((e) => Math.max(contentBox(e.p.container, sf).right, e.p.box.right)));
    const paragraphs = entries.map((e, i) =>
      finishParagraph(e.p, {
        level: e.level,
        bullet: e.bullet || undefined,
        spaceBeforePx: i === 0 ? 0 : Math.max(0, top[i] - bottom[i - 1])
      })
    );
    return { x: left - sr.left, y: top[0] - sr.top, w: right - left, h: bottom[bottom.length - 1] - top[0],
      wrap: true, rtl: cs(list).direction === "rtl", indentPx, paragraphs };
  };

  /** The paragraphs under el; null when some of its text cannot be placed (it then keeps the reading of its blocks) or, unless keepClip, is clipped to a background (a table cell stays a text-box reading). */
  const readBlock = (el, slide, ctx, keepClip) => {
    const entries = [];
    if (el.tagName === "UL" || el.tagName === "OL") listItems(el, 0, entries, slide, ctx);
    else flatten(el, -1, entries, slide, ctx, { value: null });
    const bare = (text) => text.replace(/\s+/gu, "");
    const read = entries.map((entry) => entry.p.runs.map((run) => run.text).join("")).join("");
    return (ctx.clip.size > 0 && !keepClip) || bare(read) !== bare(el.innerText || "") ? null : entries;
  };

  /** An element that declares data-ph is one box of all its paragraphs, placeholder and all; null when it cannot be read whole. */
  const placeholderBox = (el, slide, ctx) => {
    const local = { boxes: [], marks: [], clip: new Set(), scale: ctx.scale };
    const entries = readBlock(el, slide, local, true);
    if (!entries || entries.length === 0) return null;
    for (const host of local.clip) ctx.clip.add(host);
    // A list inside the element sets the bullets' indent, as it does where the element is not a placeholder.
    const list = entries.some((entry) => entry.bullet) ? el.querySelector("ul, ol") : null;
    const box = listBox(entries, el.matches("ul, ol") ? el : (list ?? el), slide, local);
    const idx = parseInt(el.getAttribute("data-ph-idx") || "", 10);
    return {
      ...box,
      paragraphs: box.paragraphs.map((p) => ({ ...p, level: Math.max(0, p.level) })),
      ph: { type: el.getAttribute("data-ph"), ...(idx >= 0 ? { idx } : {}) }
    };
  };

  /** A picture placeholder holds a picture (deck-slide-layer-script.ts); its text, if any, is read as ordinary text. */
  const textPlaceholder = (el) => !!el.getAttribute("data-ph") && el.getAttribute("data-ph") !== "pic";

  /** The placeholders a hidden element still shows (the template's chrome is hidden, a declared placeholder in it is shown again). */
  const shownPlaceholders = (el) =>
    [...el.querySelectorAll("[data-ph]")].filter((inner) =>
      inner.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));

  const collect = (slide, ctx) => {
    const walk = (el) => {
      if (ctx.boxes.length >= MAX_BOXES) return;
      if (isSkipped(el) || isHidden(el)) return;
      ctx.scale = scaleOf(el);
      const declared = textPlaceholder(el) ? placeholderBox(el, slide, ctx) : null;
      if (declared) {
        ctx.boxes.push(declared);
        ctx.marks.push({ el });
        return;
      }
      if ((el.tagName === "UL" || el.tagName === "OL") && stacked(el)) {
        const entries = [];
        listItems(el, 0, entries, slide, ctx);
        if (entries.length > 0) {
          ctx.boxes.push(listBox(entries, el, slide, ctx));
          ctx.marks.push({ el });
          return;
        }
      }
      let group = [];
      let sawBlock = false;
      const flush = () => {
        if (group.length === 0) return;
        const nodes = group;
        group = [];
        ctx.scale = scaleOf(el);
        const p = paragraphOf(nodes, el, slide, ctx);
        if (!p) return;
        ctx.boxes.push(singleBox(p, slide, ctx));
        ctx.marks.push(sawBlock ? { wrap: nodes, parent: el } : { el });
      };
      for (const node of [...el.childNodes]) {
        if (node.nodeType === 3) { group.push(node); continue; }
        if (node.nodeType !== 1 || isSkipped(node)) continue;
        if (isHidden(node)) {
          const inside = shownPlaceholders(node);
          if (inside.length > 0) { sawBlock = true; flush(); inside.forEach(walk); }
          continue;
        }
        if (inlineLevel(node)) { group.push(node); continue; }
        sawBlock = true;
        flush();
        walk(node);
      }
      flush();
    };
    walk(slide);
  };

  const commit = (ctx) => {
    for (const [index, mark] of ctx.marks.entries()) {
      const tag = String(index);
      if (mark.el) { mark.el.setAttribute("data-mokun-text", tag); continue; }
      const wrapper = document.createElement("span");
      wrapper.setAttribute("data-mokun-text", tag);
      mark.nodes = mark.wrap;
      mark.parent.insertBefore(wrapper, mark.wrap[0]);
      for (const node of mark.wrap) wrapper.appendChild(node);
    }
    for (const el of ctx.clip) el.setAttribute("data-mokun-text-clip", "");
  };

  window.__mokunDeckText = {
    count: slides.length,
    /** The paragraphs of one table cell (deck-table-script.ts); null when its text cannot be placed whole. */
    cellText(slide, cell) {
      const ctx = { boxes: [], marks: [], clip: new Set(), scale: scaleOf(cell) };
      const entries = readBlock(cell, slide, ctx);
      if (!entries) return null;
      if (entries.length === 0) return { paragraphs: [], indentPx: 0, rtl: cs(cell).direction === "rtl" };
      const { paragraphs, indentPx, rtl } = listBox(entries, cell, slide, ctx);
      return { paragraphs: paragraphs.map((p) => ({ ...p, level: Math.max(0, p.level) })), indentPx, rtl };
    },
    slide(index) {
      const slide = slides[index];
      const sr = slide.getBoundingClientRect();
      const ctx = { boxes: [], marks: [], clip: new Set(), scale: 1 };
      try {
        collect(slide, ctx);
        commit(ctx);
      } catch (error) {
        for (const el of [slide, ...slide.querySelectorAll("[data-mokun-text], [data-mokun-text-clip]")]) {
          el.removeAttribute("data-mokun-text");
          el.removeAttribute("data-mokun-text-clip");
        }
        return { width: sr.width, height: sr.height, boxes: [], failed: String((error && error.message) || error) };
      }
      return { width: sr.width, height: sr.height, boxes: ctx.boxes };
    }
  };
  return slides.length;
})()`
  .replace("__MAX_BOXES__", String(MAX_BOXES_PER_SLIDE))
  .replace("__CHART_ATTRIBUTE__", DECK_CHART_NATIVE_ATTRIBUTE)
  .replace("__TABLE_ATTRIBUTE__", DECK_TABLE_NATIVE_ATTRIBUTE);
