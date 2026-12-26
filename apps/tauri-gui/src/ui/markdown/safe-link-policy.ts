/**
 * Safe-link policy seed: external URLs the client may render as clickable.
 *
 * Only `http:`/`https:` origins are renderable. Generated artifact content,
 * SVG/Mermaid links, and preview subresources reuse this gate (it grows into
 * the markdown renderer's URL policy — do not add a second scheme allowlist).
 * Non-renderable URLs are shown as text, never as links.
 */

const RENDERABLE_SCHEME = /^https?:\/\//i;

export function isSafeExternalUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return RENDERABLE_SCHEME.test(value.trim());
}

export function safeExternalHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!isSafeExternalUrl(trimmed)) return null;
  return trimmed;
}

/**
 * Where a citation link opens. Web sources (`http(s)`) go to the OS browser;
 * runtime attachment citations (`file:///…/uploads/…/doc.pdf#page=3`) go to
 * the native managed-path opener, which re-validates the path against the
 * app's managed roots in Rust — the URL is data, not authority. Every other
 * scheme (and remote `file://host/…`) is refused.
 */
export type CitationOpenTarget =
  { kind: "external"; href: string } | { kind: "managedPath"; href: string; path: string };

/** Local filesystem path of a `file:` URL (fragment/query dropped), or null. */
export function managedPathFromFileUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^file:/i.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "file:") return null;
  if (url.hostname !== "" && url.hostname.toLowerCase() !== "localhost") return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (path.includes("\0")) return null;
  // `file:///C:/…` → `C:/…` (Windows drive paths); POSIX paths keep their `/`.
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) return null;
  return path;
}

export function citationOpenTarget(value: unknown): CitationOpenTarget | null {
  const href = safeExternalHref(value);
  if (href) return { kind: "external", href };
  const path = managedPathFromFileUrl(value);
  if (path === null) return null;
  return { kind: "managedPath", href: (value as string).trim(), path };
}

/**
 * A local file link from the answer link plane: the runtime writes file
 * references as absolute `file://` URLs, optionally with a `#L<line>` /
 * `#L<a>-L<b>` anchor (`agent/presentation/formatters/file-reference-links.ts`). Clients
 * route them (editor, canvas, native opener) — they never resolve paths.
 */
export interface FileLinkTarget {
  href: string;
  /** Decoded local path (`managedPathFromFileUrl`). */
  path: string;
  /** 1-based first line of a `#L` anchor. */
  line?: number;
  /** 1-based last line of a `#L<a>-L<b>` range (≥ `line`). */
  endLine?: number;
}

const LINE_ANCHOR = /^L(\d{1,9})(?:-L?(\d{1,9}))?$/;

/** `#L42` → `{ line: 42 }`, `#L12-L20` → `{ line: 12, endLine: 20 }`; anything else → `{}`. */
export function fileLineAnchor(value: unknown): { line?: number; endLine?: number } {
  if (typeof value !== "string") return {};
  const hash = value.trim().split("#")[1];
  const match = hash === undefined ? null : LINE_ANCHOR.exec(hash);
  if (!match) return {};
  const line = Number(match[1]);
  if (line < 1) return {};
  const end = match[2] === undefined ? null : Number(match[2]);
  return end !== null && end > line ? { line, endLine: end } : { line };
}

export function fileLinkTarget(value: unknown): FileLinkTarget | null {
  const path = managedPathFromFileUrl(value);
  if (path === null) return null;
  return { href: (value as string).trim(), path, ...fileLineAnchor(value) };
}
