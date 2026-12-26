/**
 * The page script that finds the charts a deck slide declares for itself
 * (`tools/chart/design-chart-declaration.ts`; editable PowerPoint export,
 * `artifact-export-pptx-chart-capture.ts`). It runs before the text read: it
 * returns, per `[data-mokun-chart]` element, the declaration's text, the
 * element's frame and the look of the text the chart shows. The export checks
 * the declaration; for the charts it takes, `accept` resolves their CSS colors
 * (custom properties included) in the page and marks them native: the text and
 * layer scripts then leave their subtree alone and the background capture
 * hides it. Plain JS on purpose, evaluated in the page.
 */

import { DECK_PAGE_STYLE_SOURCE, DECK_UNFIT_SOURCE } from "./deck-page-script-common.js";

/** What the page tells about one chart element. */
export interface DeckChartRead {
  /** Position among the slide's chart elements: the key of `accept` and of the layer plan. */
  index: number;
  /** The declaration block's text; null when the element names none. */
  text: string | null;
  /** The element is rotated, translucent or filtered: a chart frame would not match what the page shows. */
  unfit: boolean;
  /** Pixels in the slide's own coordinate space. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The first text the chart shows: its family, rendered size and color (RRGGBB). */
  look: { fontFace: string; fontSizePx: number; textColor: string };
}

export const DECK_CHART_API = "window.__mokunDeckCharts";
export const DECK_CHART_NATIVE_ATTRIBUTE = "data-mokun-chart-native";

/** The drawing of an accepted chart is hidden from the background; the element keeps its own paint. */
export const DECK_CHART_HIDE_CSS = `[${DECK_CHART_NATIVE_ATTRIBUTE}] * { visibility: hidden !important; }`;

/**
 * Installs `window.__mokunDeckCharts` = `{ slide(index), accept(specs), release() }`:
 * `slide` lists the chart elements of a slide, `accept([{index, colors}])` marks
 * them native and answers each color text as RRGGBB (null when it is no color),
 * `release` takes the marks off again.
 */
export const DECK_CHART_SCRIPT = String.raw`(() => {
  const slides = [...document.querySelectorAll("[data-deck] > [data-slide]")];
  ${DECK_PAGE_STYLE_SOURCE}
  const HOST = "[data-mokun-chart]";
  const NATIVE = "${DECK_CHART_NATIVE_ATTRIBUTE}";
  const NOTES = "[data-notes]";
  let hosts = [];

  const dataText = (host) => {
    const ref = host.getAttribute("data-mokun-chart");
    const block = ref ? document.getElementById(ref) : host.querySelector("script[data-mokun-chart-data]");
    return block && block.matches("script[data-mokun-chart-data]") ? block.textContent : null;
  };

  ${DECK_UNFIT_SOURCE}

  /** The element holding the first text the chart shows (the chart element itself when it shows none). */
  const textHost = (host) => {
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (node.nodeValue.trim() && parent && !parent.closest("script, style")) return parent;
    }
    return host;
  };

  const lookOf = (host) => {
    const el = textHost(host);
    const style = cs(el);
    let scale = 1;
    if (el instanceof SVGGraphicsElement) {
      const matrix = el.getScreenCTM();
      if (matrix) scale = Math.hypot(matrix.a, matrix.b);
    } else if (host.offsetWidth > 0) scale = host.getBoundingClientRect().width / host.offsetWidth;
    const ink = el instanceof SVGElement && style.fill && style.fill !== "none" ? style.fill : style.color;
    return { fontFace: family(style.fontFamily), fontSizePx: (parseFloat(style.fontSize) || 16) * scale, textColor: color(ink).hex };
  };

  /** A CSS color text (custom properties and keywords included) as the page computes it. */
  const resolve = (host, text) => {
    const probe = document.createElement("span");
    probe.style.color = text;
    if (!probe.style.color) return null;
    host.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value ? color(value).hex : null;
  };

  window.__mokunDeckCharts = {
    slide(index) {
      const slide = slides[index];
      const sr = slide.getBoundingClientRect();
      hosts = [...slide.querySelectorAll(HOST)].filter(
        (host) => !(host.parentElement && host.parentElement.closest(HOST)) && !host.closest(NOTES)
      );
      const found = [];
      hosts.forEach((host, n) => {
        const r = host.getBoundingClientRect();
        if (host.getClientRects().length === 0 || cs(host).visibility !== "visible" || !(r.width >= 1 && r.height >= 1)) return;
        found.push({
          index: n, text: dataText(host), unfit: unfit(host, slide),
          x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height, look: lookOf(host)
        });
      });
      return found;
    },
    accept(specs) {
      return specs.map((spec) => {
        const host = hosts[spec.index];
        host.setAttribute(NATIVE, String(spec.index));
        return { index: spec.index, colors: spec.colors.map((text) => resolve(host, text)) };
      });
    },
    release() {
      for (const host of hosts) host.removeAttribute(NATIVE);
    }
  };
  return slides.length;
})()`;
