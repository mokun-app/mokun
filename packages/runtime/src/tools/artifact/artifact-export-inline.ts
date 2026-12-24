/**
 * The self-contained form of an HTML page (the `html` export and the copy the
 * Mac app opens in the browser): every local file the page names becomes part
 * of the document, so it renders the same over `file://`, where a mask or a
 * font fetched in CORS mode gets no grant. Relative assets resolve from the
 * page's own folder only; remote and out-of-folder references stay as written.
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { RENDER_ASSET_TYPES } from "../browser-verify/render-export.js";
import { CSS_URL, isLocalReference, resolveReference } from "../page-references.js";

/**
 * Largest file one export reads or embeds (dump size, not a window budget).
 * @provenance cap
 */
export const MAX_EXPORT_SOURCE_BYTES = 25 * 1024 * 1024;

/** A file under `root` for a relative reference from `fromDir`, or null when outside / missing. */
function resolveInside(root: string, fromDir: string, ref: string): string | null {
  const candidate = resolveReference(ref, fromDir);
  if (!existsSync(candidate)) return null;
  const real = realpathSync(candidate);
  const inside = path.relative(root, real);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return null;
  const stat = statSync(real);
  return stat.isFile() && stat.size <= MAX_EXPORT_SOURCE_BYTES ? real : null;
}

function dataUri(file: string): string | null {
  const type = RENDER_ASSET_TYPES[path.extname(file).toLowerCase()];
  return type ? `data:${type};base64,${readFileSync(file).toString("base64")}` : null;
}

/** The data URI of a local reference from `fromDir`, or null when remote, outside the folder or unknown. */
function localDataUri(ref: string, root: string, fromDir: string): string | null {
  if (!isLocalReference(ref)) return null;
  const file = resolveInside(root, fromDir, ref);
  return file ? dataUri(file) : null;
}

/**
 * `url(...)` references of a stylesheet, inlined as data URIs (relative to
 * `fromDir`). In a `style="…"` attribute the URI is written unquoted: base64
 * holds no quote, paren or space, so the attribute's own quote stays whole.
 */
function inlineCssUrls(css: string, root: string, fromDir: string, inAttribute = false): string {
  return css.replace(CSS_URL, (match, _quote: string, ref: string) => {
    const uri = localDataUri(ref, root, fromDir);
    if (!uri) return match;
    return inAttribute ? `url(${uri})` : `url("${uri}")`;
  });
}

/** `srcset` candidates (`url descriptor, …`) with their local urls inlined. */
function inlineSrcset(srcset: string, root: string): string {
  return srcset
    .split(",")
    .map((candidate) => {
      const [ref, ...descriptor] = candidate.trim().split(/\s+/);
      const uri = ref ? localDataUri(ref, root, root) : null;
      return uri ? [uri, ...descriptor].join(" ") : candidate.trim();
    })
    .join(", ");
}

const STYLESHEET_LINK = /<link\b[^>]*>/gi;
const EXTERNAL_SCRIPT = /<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi;
/** Tags that name a media file: HTML media and the SVG `<image>` / `<feImage>`. */
const MEDIA_TAG = /<(?:img|source|video|audio|image|feImage)(?=[\s/>])[^>]*>/gi;
const MEDIA_FILE = /(\s(?:src|poster|href|xlink:href)\s*=\s*)(["'])([^"']+)\2/gi;
const MEDIA_SRCSET = /(\ssrcset\s*=\s*)(["'])([^"']+)\2/gi;
const STYLE_BLOCK = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi;
const STYLE_ATTRIBUTE = /(<[a-z][^>]*?\sstyle\s*=\s*)(["'])([\s\S]*?)\2/gi;

/**
 * A classic `defer` or `async` script: the browser ignores both on an inline
 * body, so it has to keep a `src` to run when the page expects it to. A module
 * is deferred either way.
 */
function runsAfterParsing(attrs: string): boolean {
  const names = attrs
    .replace(/=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/g, "")
    .toLowerCase()
    .split(/\s+/);
  return (
    (names.includes("defer") || names.includes("async")) &&
    !/\btype\s*=\s*["']?module\b/i.test(attrs)
  );
}

/** Media tags, `<style>` blocks and `style` attributes of `markup` with their local files embedded. */
function inlineMarkupAssets(markup: string, root: string): string {
  let out = markup.replace(MEDIA_TAG, (tag) =>
    tag
      .replace(MEDIA_FILE, (match, lead: string, quote: string, ref: string) => {
        const uri = localDataUri(ref, root, root);
        return uri ? `${lead}${quote}${uri}${quote}` : match;
      })
      .replace(
        MEDIA_SRCSET,
        (_match, lead: string, quote: string, srcset: string) =>
          `${lead}${quote}${inlineSrcset(srcset, root)}${quote}`
      )
  );
  out = out.replace(
    STYLE_BLOCK,
    (_match, open: string, css: string, close: string) =>
      `${open}${inlineCssUrls(css, root, root)}${close}`
  );
  return out.replace(
    STYLE_ATTRIBUTE,
    (_match, lead: string, quote: string, css: string) =>
      `${lead}${quote}${inlineCssUrls(css, root, root, true)}${quote}`
  );
}

/**
 * One self-contained page: local stylesheets become `<style>`, local scripts
 * inline `<script>`, local images (`src`, `srcset`, `poster`, SVG `<image>`)
 * and the `url()`s of `<style>` blocks and `style` attributes (masks,
 * backgrounds) data URIs. Remote and out-of-folder references stay as they are.
 */
export function inlineHtmlAssets(html: string, baseDir: string): string {
  const root = realpathSync(baseDir);
  const read = (ref: string): { file: string; text: string } | null => {
    if (!isLocalReference(ref)) return null;
    const file = resolveInside(root, root, ref);
    return file ? { file, text: readFileSync(file, "utf8") } : null;
  };
  let out = html.replace(STYLESHEET_LINK, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet\b/i.test(tag)) return tag;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const css = href ? read(href) : null;
    if (!css) return tag;
    return `<style>${inlineCssUrls(css.text, root, path.dirname(css.file)).replace(/<\/style/gi, "<\\/style")}</style>`;
  });
  out = out.replace(EXTERNAL_SCRIPT, (tag, before: string, src: string, after: string) => {
    const script = read(src);
    if (!script) return tag;
    const attrs = `${before} ${after}`.replace(/\s+/g, " ").trim();
    const open = `<script${attrs ? ` ${attrs}` : ""}`;
    if (runsAfterParsing(attrs)) {
      // Encoded text is out of reach of the pass over the page, so it gets that pass first.
      const data = Buffer.from(inlineMarkupAssets(script.text, root), "utf8").toString("base64");
      return `${open} src="data:text/javascript;charset=utf-8;base64,${data}"></script>`;
    }
    return `${open}>${script.text.replace(/<\/script/gi, "<\\/script")}</script>`;
  });
  return inlineMarkupAssets(out, root);
}
