/**
 * The page script that reads the tables of a deck slide (editable PowerPoint
 * export, `artifact-export-pptx-table-capture.ts`). It runs before the text
 * read. A `<table>` (or an element with the ARIA table / grid roles whose rows
 * and cells are marked up) is read from its rendered layout: the cells' rects
 * give the grid (columns, rows, spans), the computed styles give each cell's
 * fill, padding, alignment and the border candidates of every side, and the
 * text reader of `deck-slide-text-script.ts` gives the cell's paragraphs. A
 * table PowerPoint's table model cannot show is refused with a reason and
 * stays text boxes and pictures. For the tables the export takes, `accept`
 * marks them native: the text and layer scripts then leave their subtree alone
 * and the background capture hides it. Plain JS on purpose, evaluated in the page.
 */

import { DECK_CHART_NATIVE_ATTRIBUTE } from "./deck-chart-script.js";
import { DECK_PAGE_STYLE_SOURCE, DECK_UNFIT_SOURCE } from "./deck-page-script-common.js";
import type { DeckTextParagraph } from "./deck-slide-text-script.js";

/**
 * Most grid positions (columns times rows) one native table has.
 * @provenance cap
 */
export const MAX_TABLE_GRID = 1000;

/** One border side as the browser computes it, in slide px; `hidden` has no width and beats every other candidate. */
export interface DeckTableBorder {
  w: number;
  style: string;
  /** RRGGBB. */
  color: string;
  /** 0–1. */
  alpha: number;
}

/** The four sides of an element's border; null = no border on that side. */
export interface DeckTableBox {
  top: DeckTableBorder | null;
  right: DeckTableBorder | null;
  bottom: DeckTableBorder | null;
  left: DeckTableBorder | null;
}

/** A row, row group or the table itself, whose border takes part in the collapsed-border resolution; ranges are grid lines, end exclusive. */
export interface DeckTableBlock {
  /** CSS precedence: row 4, row group 3, table 0 (a cell is 5). */
  rank: number;
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  box: DeckTableBox;
}

export interface DeckTableCellRead {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  /** The cell's paint over its row, row group and table; null = transparent. */
  fill: { color: string; alpha: number } | null;
  box: DeckTableBox;
  /** Top, right, bottom, left, in slide px. */
  padding: [number, number, number, number];
  valign: "top" | "middle" | "bottom";
  paragraphs: DeckTextParagraph[];
  indentPx: number;
  rtl: boolean;
  /** The cell's own font: what an empty cell's paragraph is set in. */
  font: { face: string; sizePx: number };
}

/** What the page tells about one table. `refused` names why it stays text boxes and pictures. */
export interface DeckTableRead {
  /** Position among the slide's table elements: the key of `accept` and of the layer plan. */
  index: number;
  refused?: string;
  /** The grid's frame in the slide's pixel space; `rect` is the table element's own border box (an ARIA table has no table box: its grid). */
  x: number;
  y: number;
  rect: { x: number; y: number; w: number; h: number };
  collapse: boolean;
  colW: number[];
  rowH: number[];
  cells: DeckTableCellRead[];
  blocks: DeckTableBlock[];
}

export const DECK_TABLE_API = "window.__mokunDeckTables";
export const DECK_TABLE_NATIVE_ATTRIBUTE = "data-mokun-table-native";

/** An accepted table is hidden from the background, its own paint included: the cells carry it. */
export const DECK_TABLE_HIDE_CSS = `[${DECK_TABLE_NATIVE_ATTRIBUTE}], [${DECK_TABLE_NATIVE_ATTRIBUTE}] * { visibility: hidden !important; }`;

/**
 * Installs `window.__mokunDeckTables` = `{ slide(index), accept(indices), release() }`:
 * `slide` lists the table elements of a slide with their reads, `accept` marks
 * the given ones native, `release` takes the marks off again. Needs
 * `window.__mokunDeckText` (the cell text reader).
 */
export const DECK_TABLE_SCRIPT = String.raw`(() => {
  const slides = [...document.querySelectorAll("[data-deck] > [data-slide]")];
  ${DECK_PAGE_STYLE_SOURCE}
  ${DECK_UNFIT_SOURCE}
  const HOST = "table, [role=table], [role=grid], [role=treegrid]";
  const NATIVE = "__ATTRIBUTE__";
  const NOTES = "[data-notes]";
  const CHART_NATIVE = "[__CHART_ATTRIBUTE__]";
  const MAX_GRID = __MAX_GRID__;
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"];
  const INERT = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);
  const NON_TEXT = new Set(["IMG", "PICTURE", "CANVAS", "VIDEO", "AUDIO", "IFRAME", "OBJECT", "EMBED",
    "INPUT", "TEXTAREA", "SELECT", "TABLE", "PROGRESS", "METER"]);
  const CELL_ROLES = new Set(["cell", "gridcell", "columnheader", "rowheader"]);
  const VALIGN = { top: "top", "text-top": "top", baseline: "top", middle: "middle", bottom: "bottom", "text-bottom": "bottom" };
  const num = (value) => parseFloat(value) || 0;
  const NONE = (value) => !value || value === "none";
  let hosts = [];

  const fail = (reason) => { throw { refusal: reason }; };
  const role = (el) => (el.getAttribute("role") || "").trim().split(/\s+/)[0].toLowerCase();
  const kids = (el) => [...el.children].filter((child) => !INERT.has(child.tagName) && cs(child).display !== "none");
  const visibleBorder = (style) => SIDES.some((side) => style["border" + side + "Style"] !== "none" && num(style["border" + side + "Width"]) > 0);

  /** The browser paints nothing here that a table cell, row or table could not: shadow, outline, radius, image or backdrop effect. */
  const checkPaint = (style) => {
    if (!NONE(style.boxShadow) || !NONE(style.backgroundImage) || !NONE(style.borderImageSource) || !NONE(style.backdropFilter) ||
      CORNERS.some((corner) => num(style["border" + corner + "Radius"]) > 0) ||
      (style.outlineStyle !== "none" && num(style.outlineWidth) > 0)) fail("paint");
  };

  /** Inside the table nothing rotates, fades, blends or is cut off on its own, and text runs along a horizontal line. */
  const checkPlain = (el, host) => {
    const style = cs(el);
    if (style.writingMode !== "horizontal-tb" || style.mixBlendMode !== "normal" || !NONE(style.clipPath) || unfit(el, host)) fail("layout");
  };

  const paints = (style) => color(style.backgroundColor).a > 0.004 || !NONE(style.backgroundImage) || visibleBorder(style) ||
    !NONE(style.boxShadow) || (style.outlineStyle !== "none" && num(style.outlineWidth) > 0);

  /** Generated content that paints or says something. */
  const pseudoPaints = (el) => ["::before", "::after"].some((which) => {
    const style = getComputedStyle(el, which);
    if (!style.content || style.content === "none" || style.content === "normal" || style.display === "none") return false;
    return /^(""|'')$/.test(style.content) ? paints(style) : true;
  });

  /** A cell holds text only: no picture, no nested table, no painted inline box, no generated content, no layout of its own. */
  const checkContent = (cell) => {
    if (pseudoPaints(cell)) fail("content");
    for (const el of cell.querySelectorAll("*")) {
      if (INERT.has(el.tagName) || el.getClientRects().length === 0) continue;
      const style = cs(el);
      if (NON_TEXT.has(el.tagName) || el instanceof SVGElement) fail("content");
      if (/flex|grid|table/.test(style.display) || style.position === "absolute" || style.position === "fixed" ||
        style.cssFloat !== "none" || paints(style) || pseudoPaints(el)) fail("content");
    }
  };

  const sideOf = (style, name, sf) => {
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
  };

  /** Column or row boundaries: the sorted positions, those closer than half a pixel one. */
  const clusters = (values) => {
    const out = [];
    for (const value of [...values].sort((a, b) => a - b)) if (out.length === 0 || value - out[out.length - 1] > 0.5) out.push(value);
    return out;
  };
  const nearest = (edges, value) => {
    let best = -1;
    let gap = 0.75;
    edges.forEach((edge, at) => { if (Math.abs(edge - value) <= gap) { gap = Math.abs(edge - value); best = at; } });
    return best;
  };

  /** An ancestor that cuts the table off (overflow, clip path, mask, a rounded corner it reaches into) which a table frame would not follow. */
  const clippedByAncestor = (host, slide) => {
    const box = host.getBoundingClientRect();
    for (let node = host.parentElement; node && node !== slide; node = node.parentElement) {
      const style = cs(node);
      if (!NONE(style.clipPath) || !NONE(style.maskImage) || !NONE(style.webkitMaskImage)) return true;
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const r = node.getBoundingClientRect();
      if (box.left < r.left - 1 || box.top < r.top - 1 || box.right > r.right + 1 || box.bottom > r.bottom + 1) return true;
      const k = node.offsetWidth > 0 ? r.width / node.offsetWidth : 1;
      const corners = [["TopLeft", r.left, r.top, 1, 1], ["TopRight", r.right, r.top, -1, 1],
        ["BottomRight", r.right, r.bottom, -1, -1], ["BottomLeft", r.left, r.bottom, 1, -1]];
      for (const [name, x, y, dx, dy] of corners) {
        const radius = num(style["border" + name + "Radius"]) * k;
        const reachX = dx > 0 ? x + radius - box.left : box.right - (x - radius);
        const reachY = dy > 0 ? y + radius - box.top : box.bottom - (y - radius);
        if (radius > 0 && reachX > 0 && reachY > 0) return true;
      }
    }
    return false;
  };

  const columns = (group) => {
    for (const el of [group, ...group.children]) {
      const style = cs(el);
      if (color(style.backgroundColor).a > 0.004 || !NONE(style.backgroundImage) || visibleBorder(style)) fail("paint");
    }
  };

  /** Rows of the table in document order, each with its row group and cells; anything that is not table structure refuses. */
  const collectRows = (host, aria) => {
    const rows = [];
    const addRow = (el, group) => {
      if (aria ? role(el) !== "row" : el.tagName !== "TR") fail("content");
      if (!aria && cs(el).display !== "table-row") fail("layout");
      const cells = kids(el);
      for (const cell of cells) {
        if (aria ? !CELL_ROLES.has(role(cell)) : cell.tagName !== "TD" && cell.tagName !== "TH") fail("content");
        if (!aria && cs(cell).display !== "table-cell") fail("layout");
        if (aria && /flex|grid/.test(cs(cell).display)) fail("layout");
      }
      rows.push({ el, group, cells });
    };
    for (const child of kids(host)) {
      if (aria ? role(child) === "rowgroup" : /^(THEAD|TBODY|TFOOT)$/.test(child.tagName)) {
        if (!aria && !/^table-(row|header|footer)-group$/.test(cs(child).display)) fail("layout");
        for (const row of kids(child)) addRow(row, child);
      } else if (!aria && child.tagName === "COLGROUP") columns(child);
      else addRow(child, null);
    }
    return rows;
  };

  const rectOf = (el, sr) => {
    const r = el.getBoundingClientRect();
    return { l: r.left - sr.left, t: r.top - sr.top, r: r.right - sr.left, b: r.bottom - sr.top };
  };

  /** Without table layout, a painted container must be exactly the area of its cells. */
  const checkSpan = (el, style, members, sr) => {
    if (!fillOf(style)) return;
    const box = rectOf(el, sr);
    const l = Math.min(...members.map((m) => m.l));
    const t = Math.min(...members.map((m) => m.t));
    const r = Math.max(...members.map((m) => m.r));
    const b = Math.max(...members.map((m) => m.b));
    if (Math.abs(box.l - l) > 1 || Math.abs(box.t - t) > 1 || Math.abs(box.r - r) > 1 || Math.abs(box.b - b) > 1) fail("layout");
  };

  const readTable = (host, n, slide, sr) => {
    const aria = host.tagName !== "TABLE";
    const hostStyle = cs(host);
    if (unfit(host, slide) || clippedByAncestor(host, slide)) fail("layout");
    if (!aria && !/^(inline-)?table$/.test(hostStyle.display)) fail("layout");
    const hr = host.getBoundingClientRect();
    const sf = host.offsetWidth > 0 ? hr.width / host.offsetWidth : 1;
    const collapse = !aria && hostStyle.borderCollapse === "collapse";
    if (!aria && !collapse) {
      if (hostStyle.borderSpacing.split(/\s+/).some((value) => num(value) > 0.01)) fail("spacing");
      if (hostStyle.emptyCells === "hide") fail("paint");
    }
    const rows = collectRows(host, aria);
    checkPaint(hostStyle);
    checkPlain(host, host);
    const boxless = (style) => visibleBorder(style) || SIDES.some((side) => num(style["padding" + side]) > 0);
    if (!collapse && boxless(hostStyle)) fail("paint");
    for (const { el, group } of rows) {
      for (const container of group ? [group, el] : [el]) {
        checkPlain(container, host);
        checkPaint(cs(container));
        if (aria && boxless(cs(container))) fail("paint");
      }
    }

    const cellEls = rows.flatMap((row) => row.cells.map((el) => ({ el, row })));
    if (cellEls.length === 0) fail("layout");
    const rects = cellEls.map(({ el }) => rectOf(el, sr));
    if (rects.some((r) => !(r.r - r.l >= 0.5 && r.b - r.t >= 0.5))) fail("layout");
    const xs = clusters(rects.flatMap((r) => [r.l, r.r]));
    const ys = clusters(rects.flatMap((r) => [r.t, r.b]));
    const C = xs.length - 1;
    const R = ys.length - 1;
    if (C < 1 || R < 1) fail("layout");
    if (C * R > MAX_GRID) fail("size");
    const owner = Array.from({ length: R }, () => new Array(C).fill(-1));
    const spans = rects.map((r, i) => {
      const c0 = nearest(xs, r.l);
      const c1 = nearest(xs, r.r);
      const r0 = nearest(ys, r.t);
      const r1 = nearest(ys, r.b);
      if (c0 < 0 || c1 <= c0 || r0 < 0 || r1 <= r0) fail("layout");
      for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) {
        if (owner[y][x] >= 0) fail("layout");
        owner[y][x] = i;
      }
      return { r0, r1, c0, c1 };
    });
    if (owner.some((line) => line.includes(-1))) fail("layout");

    if (aria) {
      checkSpan(host, hostStyle, rects, sr);
      for (const { el, group } of rows) {
        if (group) checkSpan(group, cs(group), cellEls.flatMap((cell, i) => cell.row.group === group ? [rects[i]] : []), sr);
        checkSpan(el, cs(el), cellEls.flatMap((cell, i) => cell.row.el === el ? [rects[i]] : []), sr);
      }
    }

    const cells = cellEls.map(({ el, row }, i) => {
      const style = cs(el);
      checkPlain(el, host);
      checkPaint(style);
      checkContent(el);
      const align = VALIGN[style.verticalAlign];
      if (!align) fail("layout");
      const text = window.__mokunDeckText.cellText(slide, el);
      if (!text) fail("text");
      const span = spans[i];
      const fill = [hostStyle, row.group && cs(row.group), cs(row.el), style].reduce((below, layer) => layer ? over(fillOf(layer), below) : below, null);
      return {
        row: span.r0, col: span.c0, rowSpan: span.r1 - span.r0, colSpan: span.c1 - span.c0,
        fill, box: boxOf(style, sf),
        padding: SIDES.map((side) => num(style["padding" + side]) * sf),
        valign: align, paragraphs: text.paragraphs, indentPx: text.indentPx, rtl: text.rtl,
        font: { face: family(style.fontFamily), sizePx: (parseFloat(style.fontSize) || 16) * sf }
      };
    });

    const blocks = [];
    if (collapse) {
      const band = (el, rank) => {
        const r = rectOf(el, sr);
        const r0 = nearest(ys, r.t);
        const r1 = nearest(ys, r.b);
        if (r0 >= 0 && r1 > r0) blocks.push({ rank, r0, r1, c0: 0, c1: C, box: boxOf(cs(el), sf) });
      };
      blocks.push({ rank: 0, r0: 0, r1: R, c0: 0, c1: C, box: boxOf(hostStyle, sf) });
      for (const group of new Set(rows.flatMap((row) => row.group ? [row.group] : []))) band(group, 3);
      for (const { el } of rows) band(el, 4);
    }
    return {
      index: n, x: xs[0], y: ys[0],
      rect: aria
        ? { x: xs[0], y: ys[0], w: xs[C] - xs[0], h: ys[R] - ys[0] }
        : { x: hr.left - sr.left, y: hr.top - sr.top, w: hr.width, h: hr.height },
      collapse,
      colW: xs.slice(1).map((edge, at) => edge - xs[at]),
      rowH: ys.slice(1).map((edge, at) => edge - ys[at]),
      cells, blocks
    };
  };

  window.__mokunDeckTables = {
    slide(index) {
      const slide = slides[index];
      const sr = slide.getBoundingClientRect();
      hosts = [...slide.querySelectorAll(HOST)].filter(
        (host) => !(host.parentElement && host.parentElement.closest(HOST)) && !host.closest(NOTES) && !host.closest(CHART_NATIVE)
      );
      const found = [];
      hosts.forEach((host, n) => {
        const r = host.getBoundingClientRect();
        if (host.getClientRects().length === 0 || cs(host).visibility !== "visible" || !(r.width >= 1 && r.height >= 1)) return;
        try {
          found.push(readTable(host, n, slide, sr));
        } catch (error) {
          found.push({ index: n, refused: (error && error.refusal) || "layout" });
        }
      });
      return found;
    },
    accept(indices) {
      for (const index of indices) hosts[index].setAttribute(NATIVE, String(index));
    },
    release() {
      for (const host of hosts) host.removeAttribute(NATIVE);
    }
  };
  return slides.length;
})()`
  .replace("__ATTRIBUTE__", DECK_TABLE_NATIVE_ATTRIBUTE)
  .replace("__CHART_ATTRIBUTE__", DECK_CHART_NATIVE_ATTRIBUTE)
  .replace("__MAX_GRID__", String(MAX_TABLE_GRID));
