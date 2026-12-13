/**
 * The ONE reader of the files a page names: `src`, `srcset`, `poster`, `data`,
 * `<link href>` and SVG `<use>` / `<image>` `href` (or `xlink:href`) in HTML,
 * `url()` and `@import` in CSS (a stylesheet is read with `css: true`), and the
 * `<a href>` links of a page (`pageLinks`). Loose-page packing, the design-system asset copy,
 * the cover key, the motion scan and the HTML export's inlining all start
 * here, so a new way of naming a file is taught once.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { decodeUriComponentOrRaw } from "../utils/text-utils.js";

export type PageReferenceKind = "stylesheet" | "script" | "asset";

export interface PageReference {
  ref: string;
  kind: PageReferenceKind;
}

/** `url(...)` with its quote and target; global, for `replace` as well as `matchAll`. */
export const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
const CSS_IMPORT = /@import\s+(['"])([^'"]+)\1/gi;
const FILE_ATTRIBUTE = /\b(src|poster|data)\s*=\s*(["'])([^"']+)\2/gi;
const SRCSET = /\bsrcset\s*=\s*(["'])([^"']+)\1/gi;
const LINK_TAG = /<link\b[^>]*>/gi;
const ANCHOR_TAG = /<a\b[^>]*>/gi;
const SVG_REFERENCE_TAG = /<(?:use|image|feImage)\b[^>]*>/gi;
const SCRIPT_START = /^<script\b/i;
const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined);

/** Every file reference of an HTML page or a stylesheet, as written. */
export function pageReferences(text: string, options: { css?: boolean } = {}): PageReference[] {
  const refs: PageReference[] = [];
  const add = (ref: string | undefined, kind: PageReferenceKind): void => {
    if (ref?.trim()) refs.push({ ref: ref.trim(), kind });
  };
  for (const match of text.matchAll(CSS_URL)) add(match[2], "asset");
  for (const match of text.matchAll(CSS_IMPORT)) add(match[2], "stylesheet");
  if (options.css) return refs;
  for (const match of text.matchAll(FILE_ATTRIBUTE)) {
    const tagStart = text.lastIndexOf("<", match.index);
    const inScript = tagStart >= 0 && SCRIPT_START.test(text.slice(tagStart, tagStart + 8));
    add(match[3], inScript && match[1]!.toLowerCase() === "src" ? "script" : "asset");
  }
  for (const match of text.matchAll(SRCSET)) {
    for (const candidate of match[2]!.split(",")) add(candidate.trim().split(/\s+/)[0], "asset");
  }
  for (const [tag] of text.matchAll(LINK_TAG)) {
    const rel = attribute(tag, "rel")?.toLowerCase().split(/\s+/);
    add(attribute(tag, "href"), rel?.includes("stylesheet") ? "stylesheet" : "asset");
  }
  for (const [tag] of text.matchAll(SVG_REFERENCE_TAG)) add(attribute(tag, "href"), "asset");
  return refs;
}

/**
 * A value a server or build step fills in before the browser sees it
 * (`{% … %}`, `{{ … }}`, `{# … #}`, `<% … %>`, `<? … ?>`, `${…}`, `#{…}`): it
 * names no file until rendered, so no static check can resolve it.
 */
export function hasTemplateSyntax(ref: string): boolean {
  return /\{[{%#]|<[%?]|[$#]\{/.test(ref);
}

/** A reference to a file next to the page: no scheme, no `//host`, no root path, no fragment-only, no template syntax. */
export function isLocalReference(ref: string): boolean {
  const trimmed = ref.trim();
  return (
    trimmed.length > 0 &&
    !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(trimmed) &&
    !hasTemplateSyntax(trimmed)
  );
}

/** The absolute path a local reference names from `fromDir` (query, fragment and `%` escapes read). */
export function resolveReference(ref: string, fromDir: string): string {
  return path.resolve(fromDir, decodeUriComponentOrRaw(ref.trim().replace(/[?#].*$/, "")));
}

/**
 * The real path of the regular file a local reference names from `fromDir`,
 * or null when it is missing, not a file, or (through `..` or a link) outside
 * `root`. `root` must be a real path.
 */
export function resolveContainedReference(
  ref: string,
  fromDir: string,
  root: string
): string | null {
  const candidate = resolveReference(ref, fromDir);
  if (!existsSync(candidate)) return null;
  const real = realpathSync(candidate);
  const inside = path.relative(root, real);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return null;
  return statSync(real).isFile() ? real : null;
}

export interface PageLink {
  /** The `href` as written. */
  href: string;
  /** Selects the first anchor that carries this `href`. */
  selector: string;
}

/** The `<a href>` links of an HTML page, one per distinct `href`, in document order. */
export function pageLinks(html: string): PageLink[] {
  const seen = new Set<string>();
  const links: PageLink[] = [];
  for (const [tag] of html.matchAll(ANCHOR_TAG)) {
    const href = attribute(tag, "href")?.trim();
    // A quote or backslash cannot sit inside the selector's quoted attribute value.
    if (!href || /["\\]/.test(href) || seen.has(href)) continue;
    seen.add(href);
    links.push({ href, selector: `a[href="${href}"]` });
  }
  return links;
}
