/**
 * The one resolver a page gets for the colors its scripts paint with (`__mokunColor`): script
 * code cannot hand a canvas, a chart library or a WebGL shader `var(--accent)`, so the stager
 * rewrites a color literal in a script to a call that resolves a CSS color expression over the
 * roles against the page, once the design system's stylesheet is in:
 *
 *   __mokunColor("color-mix(in oklab, var(--bg), var(--fg) 8%)")   // "rgb(228, 228, 225)"
 *   __mokunColor.number("var(--accent)")                            // 0xc96442
 *   __mokunColor.vec3("var(--accent)")                              // "vec3(0.7882, 0.3922, 0.2588)"
 *
 * The expression is read through the browser (`color(from … srgb r g b / alpha)` on a probe
 * element), so every color syntax a page can write resolves to sRGB. Results are cached until the
 * root's attributes, the head or the color scheme change.
 */

import { CHROME_ATTRIBUTE } from "./design-pack-page-scan.mjs";

/** The attribute that tells the resolver's `<script>` from the page's own scripts. */
export const RESOLVER_ATTRIBUTE = "data-mokun-color";

/** Name of the global the rewritten script colors call. */
export const RESOLVER_NAME = "__mokunColor";

const RESOLVER_SOURCE = `(() => {
  if (window.${RESOLVER_NAME}) return;
  const root = document.documentElement;
  const probe = document.createElement("span");
  probe.hidden = true;
  const cache = new Map();
  const clear = () => cache.clear();
  const watch = new MutationObserver(clear);
  watch.observe(root, { attributes: true });
  if (document.head) watch.observe(document.head, { subtree: true, childList: true, attributes: true, characterData: true });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", clear);
  addEventListener("load", clear);
  const channels = (expr) => {
    if (watch.takeRecords().length) clear();
    if (!cache.has(expr)) {
      probe.style.color = "";
      probe.style.color = "color(from " + expr + " srgb r g b / alpha)";
      if (!probe.parentNode) root.appendChild(probe);
      const m = /^color\\(srgb (\\S+) (\\S+) (\\S+)(?: \\/ (\\S+))?\\)$/.exec(getComputedStyle(probe).color);
      const clamp = (v) => Math.min(1, Math.max(0, Number(v)));
      cache.set(expr, m ? [m[1], m[2], m[3]].map(clamp).concat(m[4] === undefined ? 1 : clamp(m[4])) : null);
    }
    return cache.get(expr);
  };
  const byte = (v) => Math.round(v * 255);
  const resolve = (expr) => {
    const c = channels(expr);
    if (c === null) return expr;
    const rgb = c.slice(0, 3).map(byte).join(", ");
    return c[3] < 1 ? "rgba(" + rgb + ", " + Number(c[3].toFixed(3)) + ")" : "rgb(" + rgb + ")";
  };
  resolve.number = (expr) => {
    const c = channels(expr) || [0, 0, 0];
    return (byte(c[0]) << 16) | (byte(c[1]) << 8) | byte(c[2]);
  };
  resolve.vec3 = (expr) => "vec3(" + (channels(expr) || [0, 0, 0]).slice(0, 3).map((v) => v.toFixed(4)).join(", ") + ")";
  window.${RESOLVER_NAME} = resolve;
})();`;

/** The resolver as a page block; marked as viewer chrome, so the contract check does not read it. */
export const RESOLVER_BLOCK = `<script ${CHROME_ATTRIBUTE} ${RESOLVER_ATTRIBUTE}>${RESOLVER_SOURCE}</script>\n`;
