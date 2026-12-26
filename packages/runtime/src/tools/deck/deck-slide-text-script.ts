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
import { DECK_TEXT_LIST_SOURCE } from "./deck-text-list-script.js";
import { DECK_TEXT_PARAGRAPH_SOURCE } from "./deck-text-paragraph-script.js";
import { DECK_TEXT_RUN_SOURCE } from "./deck-text-run-script.js";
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

  ${DECK_TEXT_RUN_SOURCE}

  ${DECK_TEXT_PARAGRAPH_SOURCE}

  ${DECK_TEXT_LIST_SOURCE}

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
