/**
 * Root-element surgery on Mermaid's SVG text. Mermaid emits `width="100%"` plus
 * an inline `max-width`; inside a shrink-wrapped container a percentage width
 * collapses to the 300 px replaced-element fallback. The rendered size is
 * therefore taken from the viewBox and the root is rewritten: sized by the
 * wrapper (`100%` of a pixel-sized box) for display, or pinned to the natural
 * pixel size for export. Only the box declarations of the root's inline style
 * go: the rest carries the custom properties every fill and stroke reads.
 */

import type { Size } from "./diagram-layout.js";
import { trimEnds } from "../../../domain/char-trim.js";

const ROOT_TAG = /<svg\b(?:"[^"]*"|'[^']*'|[^'">])*>/i;
const SIZING_ATTRS = /\s(?:width|height|style)\s*=\s*(?:"[^"]*"|'[^']*')/gi;
/** A box declaration at the start of the style or after a `;`, up to the next `;`. */
const BOX_DECLARATION = /(?:^|;)\s*(?:(?:max-|min-)?(?:width|height)|display)\s*:[^;]*/gi;
const SVG_NS = "http://www.w3.org/2000/svg";

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

function pixels(value: string | null): number | null {
  if (value === null || value.includes("%")) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Natural size: the viewBox, else plain pixel width/height; null when neither exists. */
export function naturalSize(svg: string): Size | null {
  const tag = ROOT_TAG.exec(svg)?.[0];
  if (!tag) return null;
  const box = attribute(tag, "viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box && box.length === 4) {
    const [, , width, height] = box;
    if (width !== undefined && height !== undefined && width > 0 && height > 0) {
      return { width, height };
    }
  }
  const width = pixels(attribute(tag, "width"));
  const height = pixels(attribute(tag, "height"));
  return width !== null && height !== null ? { width, height } : null;
}

/** The root's inline style without its box declarations; empty when nothing is left. */
function keptStyle(tag: string): string {
  const style = attribute(tag, "style") ?? "";
  return trimEnds(style.replace(BOX_DECLARATION, ""), ";", true).replace(/"/g, "&quot;");
}

function rewriteRoot(svg: string, extra: string, boxStyle = ""): string {
  return svg.replace(ROOT_TAG, (tag) => {
    const style = [boxStyle, keptStyle(tag)].filter(Boolean).join(";");
    const attrs = style ? `${extra} style="${style}"` : extra;
    const bare = tag.replace(SIZING_ATTRS, "");
    return bare.replace(/\s*\/?>$/, (end) => ` ${attrs}${end.trimStart()}`);
  });
}

/** Display form: fills whatever pixel-sized box the caller puts it in. */
export function displaySvg(svg: string): string {
  return rewriteRoot(svg, 'width="100%" height="100%"', "display:block");
}

/** Standalone file form: natural pixel size and an explicit namespace. */
export function standaloneSvg(svg: string, size: Size): string {
  const sized = rewriteRoot(svg, `width="${size.width}" height="${size.height}"`);
  const root = ROOT_TAG.exec(sized)?.[0] ?? "";
  return /\sxmlns\s*=/.test(root) ? sized : sized.replace(/<svg\b/i, `<svg xmlns="${SVG_NS}"`);
}
