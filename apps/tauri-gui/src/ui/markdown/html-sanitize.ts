/**
 * SVG/HTML sanitization for rendered diagrams and math.
 *
 * DOMPurify with the SVG profile, event-handler attributes and scripts
 * forbidden. Foreign content (`foreignObject`) is dropped — generated SVG
 * must not smuggle HTML/JS into the main DOM (diagram labels are therefore
 * drawn as SVG text). Same trust class as the
 * safe-link gate: markup from model output is untrusted input.
 */

import DOMPurify, { type Config as SanitizeConfig } from "dompurify";

const SANITIZE_CONFIG: SanitizeConfig = {
  USE_PROFILES: { svg: true },
  FORBID_TAGS: ["script", "style", "foreignObject", "iframe", "object", "embed", "link", "meta"],
  FORBID_ATTR: [
    "onerror",
    "onload",
    "onclick",
    "onmouseover",
    "onfocus",
    "onblur",
    "formaction",
    "xlink:href"
  ]
};

/**
 * Mermaid styles every diagram through one `<style>` element, so the SVG gate
 * keeps `style` and instead strips what CSS could fetch: `@import` and any
 * `url()` that is not a same-document `#fragment` reference.
 */
const SVG_CONFIG: SanitizeConfig = {
  ...SANITIZE_CONFIG,
  FORBID_TAGS: (SANITIZE_CONFIG.FORBID_TAGS ?? []).filter((tag) => tag !== "style")
};

function scrubStyleBlocks(svg: string): string {
  return svg.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_block, open, css, close) => {
    const safe = String(css)
      .replace(/@import\b[^;{]*;?/gi, "")
      .replace(/url\(\s*(?!["']?#)[^)]*\)/gi, "none");
    return `${String(open)}${safe}${String(close)}`;
  });
}

/** Sanitize renderer-produced SVG (mermaid) for inline insertion. */
export function sanitizeSvg(svg: string): string {
  if (!svg) return "";
  return scrubStyleBlocks(DOMPurify.sanitize(svg, SVG_CONFIG).toString());
}

/** Sanitize renderer-produced math HTML (KaTeX) for inline insertion. */
export function sanitizeMathHtml(html: string): string {
  if (!html) return "";
  return DOMPurify.sanitize(html, { ...SANITIZE_CONFIG, USE_PROFILES: { html: true } }).toString();
}

/**
 * Sanitize model-authored HTML fences for sandboxed iframe `srcdoc`.
 * Scripts/iframes/handlers stay forbidden; structural tags remain for preview.
 */
export function sanitizeDocumentHtml(html: string): string {
  if (!html) return "";
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "iframe", "object", "embed", "link", "meta", "base"],
    FORBID_ATTR: [
      "onerror",
      "onload",
      "onclick",
      "onmouseover",
      "onfocus",
      "onblur",
      "formaction",
      "xlink:href"
    ]
  }).toString();
}
