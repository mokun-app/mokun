/**
 * File references in answers — the path half of the answer link plane.
 *
 * The model names files the way its tools spell them: `src/app.ts:42` in
 * backticks, or a markdown link `[app.ts](src/app.ts#L42)`. A relative href
 * means nothing to a client (it has no base), and a bare code span is not a
 * link at all. At commit the runtime resolves each reference through the one
 * model-path owner (`tryResolveGrantedReadPath`: working folder first, then
 * the workspace, read roots only), or as the one file the chat worked on that
 * ends in it, and, when it names an existing file, writes
 * an absolute `file://` URL with a `#L<line>` / `#L<a>-L<b>` anchor. Clients
 * route those URLs (editor, canvas, preview) — they never resolve paths.
 *
 * A markdown image whose destination resolves the same way gets the absolute
 * `file://` URL too (clients render local images only from absolute paths).
 *
 * Never invents a link: a path that does not resolve to a readable file stays
 * as written, and a relative link that resolves to nothing loses its broken
 * href (the label stays). Fenced code blocks and URLs keep their text.
 */

import { statSync } from "node:fs";
import { basename, isAbsolute, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { tryResolveGrantedReadPath, type GrantPathContext } from "../../../tools/sandbox-roots.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/** Fenced blocks keep their text (a path in a shell snippet is not a reference). */
const FENCE_RE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$))/;
/**
 * A markdown link or image (`bang` set) or an inline code span — one alternation so
 * a code span inside a link label is consumed with its link.
 */
const LINK_OR_CODE_RE =
  /(!?)\[((?:[^\]\n]|\\\])*)\]\((<[^>\n]+>|[^)\s]+)(\s+"[^"\n]*")?\)|`([^`\n]+)`/g;
/** `https:`, `mailto:` — not `app.ts:42` (a line suffix) and not `C:/` (a drive). */
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const WINDOWS_DRIVE_RE = /^[a-z]:[\\/]/i;
/** `#L12`, `#L12-L20`, `#L12-20`. */
const HASH_LINE_RE = /#L(\d+)(?:-L?(\d+))?$/;
/** `:12`, `:12-20` (range), `:12:5` (line:column — the column is dropped). */
const COLON_LINE_RE = /:(\d+)(?:([-:])(\d+))?$/;
/** A code span that could name a file: no spaces, no glob/shell syntax. */
const CODE_PATH_RE = /^[^\s*?{}<>|"'`$;()[\]]+$/;
const FILE_NAME_RE = /(?:^|\/)[^/]*\.[A-Za-z0-9_-]{1,12}$/;

export interface FileReferenceLinkContext extends GrantPathContext {
  /** Test seam; production asks the filesystem. */
  isFile?: (absPath: string) => boolean;
  /** Files this chat's tools worked on, as they named them: what a shortened reference can mean. */
  knownFiles?: () => readonly string[];
}

interface LineSpan {
  path: string;
  start?: number;
  end?: number;
}

function splitLineSpan(raw: string): LineSpan {
  const hash = HASH_LINE_RE.exec(raw);
  if (hash) {
    return withLines(raw.slice(0, hash.index), hash[1], hash[2]);
  }
  const colon = COLON_LINE_RE.exec(raw);
  if (colon && colon.index > 0) {
    return withLines(raw.slice(0, colon.index), colon[1], colon[2] === "-" ? colon[3] : undefined);
  }
  return { path: raw };
}

function withLines(path: string, start?: string, end?: string): LineSpan {
  const first = start ? Number(start) : undefined;
  const last = end ? Number(end) : undefined;
  if (!first || first < 1) return { path };
  return { path, start: first, ...(last && last > first ? { end: last } : {}) };
}

function lineFragment(span: LineSpan): string {
  if (!span.start) return "";
  return span.end ? `#L${span.start}-L${span.end}` : `#L${span.start}`;
}

function defaultIsFile(absPath: string): boolean {
  try {
    return statSync(absPath).isFile();
  } catch (error) {
    noteSuppressedError("file-reference-links.defaultIsFile", error, "probe");
    return false;
  }
}

function isUrl(value: string): boolean {
  return SCHEME_RE.test(value) && !WINDOWS_DRIVE_RE.test(value);
}

function decodeHref(raw: string): string {
  const inner = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw;
  try {
    return decodeURIComponent(inner);
  } catch {
    return inner;
  }
}

function spanUrl(span: LineSpan, abs: string): string {
  return `${pathToFileURL(abs).href}${lineFragment(span)}`;
}

/** The one file the chat worked on that ends in `reference` (`app.ts` for `src/app.ts`); null when none or several do. */
function knownFileEndingIn(
  reference: string,
  ctx: FileReferenceLinkContext,
  isFile: (absPath: string) => boolean
): string | null {
  const ending = `/${reference}`;
  const found = new Set<string>();
  for (const known of ctx.knownFiles?.() ?? []) {
    if (!known.replaceAll("\\", "/").endsWith(ending)) continue;
    const abs = tryResolveGrantedReadPath(known, ctx);
    if (abs && isFile(abs)) found.add(abs);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** The place a tool reported (`src/app.ts:42`) as a link, spelled from the workspace when it lies in it. */
export function linkedPlace(
  place: string,
  ctx: FileReferenceLinkContext
): { place: string; url?: string } {
  const span = splitLineSpan(place);
  const abs = tryResolveGrantedReadPath(span.path, ctx);
  if (!abs || !(ctx.isFile ?? defaultIsFile)(abs)) return { place };
  const inside = ctx.workspaceRoot ? relative(ctx.workspaceRoot, abs) : "..";
  const path = isAbsolute(span.path) && !/^\.\.|^[a-z]:/i.test(inside) ? inside : span.path;
  return { place: `${path}${place.slice(span.path.length)}`, url: spanUrl(span, abs) };
}

/**
 * The answer with its file links as plain words, for a reader without clickable links: a label that
 * names the file stands alone, any other is followed by the place.
 */
export function plainFileReferences(text: string, workspaceRoot: string): string {
  const plain = (prose: string): string =>
    prose.replace(
      LINK_OR_CODE_RE,
      (match: string, bang?: string, label?: string, href?: string) => {
        if (bang || !label || !href?.startsWith("file://")) return match;
        const url = new URL(href);
        const abs = fileURLToPath(url);
        const line = HASH_LINE_RE.exec(url.hash);
        if (label.includes(basename(abs))) return label;
        const inside = relative(workspaceRoot, abs);
        const place = inside.startsWith("..") || isAbsolute(inside) ? abs : inside;
        return `${label} (${place}${line ? `:${line[1]}${line[2] ? `-${line[2]}` : ""}` : ""})`;
      }
    );
  return text
    .split(FENCE_RE)
    .map((part, index) => (index % 2 === 0 ? plain(part) : part))
    .join("");
}

/**
 * Rewrite workspace file references in an answer into `file://` links. Pure
 * apart from the filesystem check; resolution goes through the grant plane.
 */
export function resolveFileReferenceLinks(text: string, ctx: FileReferenceLinkContext): string {
  if (!text || !ctx.workspaceRoot || (!text.includes("`") && !text.includes("]("))) return text;
  const isFile = ctx.isFile ?? defaultIsFile;
  const resolved = new Map<string, string | null>();

  const fileUrl = (span: LineSpan): string | null => {
    const key = span.path;
    if (!key || key.length > 1024) return null;
    let abs = resolved.get(key);
    if (abs === undefined) {
      const candidate = tryResolveGrantedReadPath(key, ctx);
      abs = candidate && isFile(candidate) ? candidate : knownFileEndingIn(key, ctx, isFile);
      resolved.set(key, abs);
    }
    return abs ? spanUrl(span, abs) : null;
  };

  const rewrite = (prose: string): string =>
    prose.replace(
      LINK_OR_CODE_RE,
      (
        match: string,
        bang: string | undefined,
        label: string | undefined,
        href: string | undefined,
        title: string | undefined,
        code: string | undefined
      ) => {
        if (href !== undefined) {
          const target = decodeHref(href);
          if (isUrl(target)) return match;
          if (bang) {
            // An image keeps its href when it names nothing readable: the client decides.
            const url = fileUrl({ path: target });
            return url ? `![${label}](${url}${title ?? ""})` : match;
          }
          if (target.startsWith("#")) return match;
          const url = fileUrl(splitLineSpan(target));
          if (url) return `[${label}](${url}${title ?? ""})`;
          // A relative href no client can open: keep the words, drop the link.
          return label ?? match;
        }
        const raw = (code ?? "").trim();
        if (raw.length < 3 || !CODE_PATH_RE.test(raw) || isUrl(raw)) return match;
        const span = splitLineSpan(raw);
        if (!span.path.includes("/") && !FILE_NAME_RE.test(span.path)) return match;
        const url = fileUrl(span);
        return url ? `[${match}](${url})` : match;
      }
    );

  return text
    .split(FENCE_RE)
    .map((part, index) => (index % 2 === 0 ? rewrite(part) : part))
    .join("");
}
