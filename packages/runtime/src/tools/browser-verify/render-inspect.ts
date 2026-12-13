/**
 * Render check of a model-written page: load it under the viewer's network
 * policy (`render-network.ts`) with scripts on, at each width, and report what
 * the person opening it would hit — script errors, libraries that did not load,
 * requests the viewer blocks, horizontal overflow, empty panels, a blank first
 * screen and text that fails WCAG AA contrast.
 */

import { existsSync } from "node:fs";

import { withArtifactPage } from "./artifact-page.js";
import { readOverflowCulprits } from "./overflow-culprits.js";
import {
  FINISH_ANIMATIONS_SCRIPT,
  RenderDeadlineError,
  renderDeadline,
  type RenderPage
} from "./render-page.js";
import type { RenderNetworkReport, ViewerRequestPolicy } from "./render-network.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface RenderedPageInspection {
  /** Uncaught exceptions and console errors (load failures are in `failedLoads`). */
  errors: string[];
  /** Viewport widths (px) where the page scrolls horizontally. */
  overflowWidths: number[];
  /** The elements that overflow, across widths (`overflow-culprits.ts`). */
  overflowCulprits?: string[];
  /** `data-qa-panel` / `.panel` ids whose body rendered no visible content. */
  emptyPanels: string[];
  /**
   * Viewport widths (px) where the first screen shows nothing at all once the
   * page settled — e.g. slides that only a (failing) script would reveal.
   */
  blankWidths: number[];
  /** `host (resource type)` of requests the viewer policy blocks. */
  blockedRequests: string[];
  /** Scripts, styles and fonts from an admitted host that did not load. */
  failedLoads: string[];
  /** `path (resource type)` of files the page references beside itself that are not there. */
  missingFiles: string[];
  /** Elements whose text fails WCAG AA against its effective background: `selector 2.1:1 (needs 4.5:1)`. */
  lowContrast: string[];
}

/** Runs in the page: panels that rendered nothing a reader can see. */
const EMPTY_PANELS_SCRIPT = `(() => [...document.querySelectorAll(".panel")].filter((panel) => {
  const body = [...panel.children].slice(1);
  const text = body.map((node) => node.innerText || "").join("").trim();
  const media = panel.querySelector("svg, img, canvas, table");
  return !text && !media;
}).map((panel) => panel.id || panel.className))()`;

/**
 * True when the first screen shows any content: text, an image, SVG, canvas
 * or video inside the viewport whose effective opacity (the whole ancestor
 * chain) is visible. Checked after animations settled.
 */
const FIRST_SCREEN_HAS_CONTENT_SCRIPT = `(() => {
  const visible = (el) => {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.05) return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1 && rect.bottom > 0 && rect.right > 0 &&
      rect.top < innerHeight && rect.left < innerWidth;
  };
  const candidates = document.querySelectorAll("img, svg, canvas, video, body *");
  let checked = 0;
  for (const el of candidates) {
    if (++checked > 3000) return true;
    const media = /^(IMG|SVG|CANVAS|VIDEO)$/i.test(el.tagName);
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if ((media || ownText) && visible(el)) return true;
  }
  return false;
})()`;

/**
 * WCAG AA text contrast of the visible text elements (sampled, worst first). The effective
 * background is the colors of the ancestors whose box the text lies in, composited; where an image or gradient
 * sits behind the text the real background is unknown and the element is
 * skipped, never guessed. Text a reader barely sees (effective alpha, the color's
 * alpha times the ancestors' opacity, under one half) and text hidden from
 * assistive technology (`aria-hidden`) is decoration, not copy to read.
 */
const lowContrastScript = (detail: boolean): string => `(() => {
  const DETAIL = ${detail};
  const MAX_ELEMENTS = DETAIL ? 4000 : 600;
  const MAX_REPORTED = DETAIL ? Infinity : 8;
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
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
  };
  let grounded = true;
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
  };
  const luminance = ({ r, g, b }) => {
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
  };
  const name = (el) => {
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
  };
  const found = new Map();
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
  return DETAIL ? ranked.map((entry) => entry.detail) : ranked.map((entry) => entry.text);
})()`;

/** Every failing text element with its path, sample, effective colors, whether the page's default canvas shows through, and ratio (for audits); the render check itself reads the worst few. */
export const LOW_CONTRAST_DETAIL_SCRIPT = lowContrastScript(true);
const LOW_CONTRAST_SCRIPT = lowContrastScript(false);

const SETTLE_POLL_MS = 400;
const SETTLE_POLLS = 6;

/** Content that a script reveals (an intro tween) may take a moment: poll, bounded, only while blank. */
async function firstScreenSettles(page: RenderPage): Promise<boolean> {
  for (let poll = 0; poll <= SETTLE_POLLS; poll += 1) {
    await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
    if (await page.evaluate<boolean>(FIRST_SCREEN_HAS_CONTENT_SCRIPT)) return true;
    if (poll < SETTLE_POLLS) await page.waitForTimeout(SETTLE_POLL_MS);
  }
  return false;
}

/** Console text that only restates a request failure — those are in `failedLoads` / `blockedRequests` / `missingFiles`. */
const REQUEST_FAILURE_LOG = /net::ERR_|Failed to load resource/i;

interface WidthInspection {
  errors: string[];
  overflow: boolean;
  culprits?: string[];
  empty: string[];
  blank: boolean;
  contrast: string[];
  net: RenderNetworkReport | undefined;
}

const EMPTY_WIDTH: WidthInspection = {
  errors: [],
  overflow: false,
  empty: [],
  blank: false,
  contrast: [],
  net: undefined
};

function inspectAtWidth(
  html: string,
  width: number,
  options: InspectOptions
): Promise<WidthInspection | null> {
  const baseDir = options.baseDir && existsSync(options.baseDir) ? options.baseDir : undefined;
  return withArtifactPage(
    html,
    {
      width,
      height: 900,
      ...(options.deadlineMs
        ? { deadlineMs: options.deadlineMs }
        : { learn: renderDeadline("inspect", INSPECT_PRIOR_MS) }),
      ...(options.allowRequest ? { allowRequest: options.allowRequest } : {}),
      ...(baseDir ? { baseDir } : {})
    },
    async (page, load, network) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && !REQUEST_FAILURE_LOG.test(message.text()))
          errors.push(message.text());
      });
      await load();
      await page.waitForTimeout(150);
      const culprits = await readOverflowCulprits(page);
      const overflow = await page.evaluate<boolean>(
        "document.documentElement.scrollWidth > window.innerWidth + 1"
      );
      const empty = await page.evaluate<string[]>(EMPTY_PANELS_SCRIPT);
      const hasContent = await firstScreenSettles(page);
      const contrast = await page.evaluate<string[]>(LOW_CONTRAST_SCRIPT);
      return {
        errors,
        overflow,
        culprits,
        empty,
        blank: !hasContent,
        contrast,
        net: network?.report()
      };
    }
  );
}

export interface InspectOptions {
  /** Which requests leave the page; the viewer's policy by default. */
  allowRequest?: ViewerRequestPolicy;
  /** The page's folder: linked styles, scripts and images load from here, as they do where the viewer opens it. */
  baseDir?: string;
  /** Each width's render is closed after this long (default: learned from 45 s); the page is then reported as never finishing. */
  deadlineMs?: number;
}

const INSPECT_PRIOR_MS = 45_000; // @provenance prior

/**
 * Load a page with scripts on, under the viewer's network policy, at each
 * width. Null when Chromium is unavailable — callers report "not rendered" and
 * continue. A page that never lets the render return is reported as an error.
 */
export async function inspectRenderedPage(
  html: string,
  widths: readonly number[] = [390, 1280],
  options: InspectOptions = {}
): Promise<RenderedPageInspection | null> {
  const result: RenderedPageInspection = {
    errors: [],
    overflowWidths: [],
    emptyPanels: [],
    blankWidths: [],
    blockedRequests: [],
    failedLoads: [],
    missingFiles: [],
    lowContrast: []
  };
  const merge = (into: string[], from: readonly string[]): void => {
    for (const entry of from) if (!into.includes(entry)) into.push(entry);
  };
  for (const width of widths) {
    const inspected = await inspectAtWidth(html, width, options).catch((error: unknown) => {
      if (!(error instanceof RenderDeadlineError)) throw error;
      noteSuppressedError("render-inspect.deadline", error, "best-effort");
      return { ...EMPTY_WIDTH, errors: [`the page never finished running: ${error.message}`] };
    });
    if (!inspected) return null;
    merge(result.errors, inspected.errors);
    if (inspected.overflow) result.overflowWidths.push(width);
    if (inspected.culprits?.length) merge((result.overflowCulprits ??= []), inspected.culprits);
    merge(result.emptyPanels, inspected.empty);
    if (inspected.blank) result.blankWidths.push(width);
    merge(result.lowContrast, inspected.contrast);
    merge(result.blockedRequests, inspected.net?.blocked ?? []);
    merge(result.failedLoads, inspected.net?.failed ?? []);
    merge(result.missingFiles, inspected.net?.missing ?? []);
  }
  return result;
}
