/**
 * The native Design preview's frame URLs (`src-tauri/src/design_preview.rs`):
 * Rust stages a page and answers `mokun-design://localhost/<token>/<ref>`
 * (Windows: `http://mokun-design.localhost/<token>/<ref>`); the token reaches
 * the page's own folder. A link inside the page moves the frame to another
 * file of that folder under the same token, and the page agent reports the
 * new `location.href` in `ready` — mapped back here to the ref the frame
 * shows. The reported URL is page data: anything outside the staged token's
 * base, outside the staged page's own folder (all the token reaches), not an
 * HTML file, or with a hidden / empty segment, maps to nothing.
 */

/**
 * How long a loaded page may take to say `ready`: the scheme's upstream wait
 * (`UPSTREAM_TIMEOUT_SECS` in `src-tauri/src/design_preview.rs`, pinned by a
 * test) plus a margin for the agent to boot.
 */
export const DESIGN_FRAME_READY_TIMEOUT_MS = 70_000;

/** The folder a staged page's token reaches (`artifacts/<unit>/`); "" at the root. */
export function designFrameFolder(pageRef: string): string {
  const cut = pageRef.lastIndexOf("/");
  return cut < 0 ? "" : pageRef.slice(0, cut + 1);
}

const isPageFile = (ref: string): boolean => /\.html?$/i.test(ref);

/** A page `ref` inside the folder of `stagedRef` (the pages a link may lead to). */
export function isPageInFolder(stagedRef: string, ref: string): boolean {
  return ref.startsWith(designFrameFolder(stagedRef)) && isPageFile(ref);
}

const TOKEN_SEGMENT = /\/[0-9a-f]{32}\//i;

/** The staged URL's base up to and including `/<token>/`; null when it has none. */
export function designFrameBase(stagedUrl: string): string | null {
  const match = TOKEN_SEGMENT.exec(stagedUrl);
  return match ? stagedUrl.slice(0, match.index + match[0].length) : null;
}

/**
 * The ref a frame URL under `base` shows (query and fragment dropped) — a page
 * of the staged page's folder; null otherwise.
 */
export function designFrameRef(base: string, url: string, stagedRef: string): string | null {
  if (!url.startsWith(base)) return null;
  const path = url.slice(base.length).split(/[?#]/, 1)[0] ?? "";
  const segments: string[] = [];
  for (const raw of path.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (
      !segment ||
      segment.startsWith(".") ||
      ["/", "\\", "\0"].some((bad) => segment.includes(bad))
    ) {
      return null;
    }
    segments.push(segment);
  }
  const ref = segments.join("/");
  return isPageInFolder(stagedRef, ref) ? ref : null;
}

const queryOf = (url: string): URLSearchParams =>
  new URLSearchParams(url.split("#", 1)[0]?.split("?")[1] ?? "");

/** The `version` a frame URL carries (only the page the host opened ever has one). */
export function designFrameVersion(url: string): string | null {
  return queryOf(url).get("version");
}

/**
 * The load number (`r`) a frame URL carries: the host numbers every `src` it
 * sets, a link target has none. Null when absent or not a number.
 */
export function designFrameLoad(url: string): number | null {
  const raw = queryOf(url).get("r");
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
}

/**
 * The frame's `src`: the staged URL with the version shown and a reload
 * counter. A draft (`draftRevision`, the page Mokun is still writing) asks the
 * scheme for the newest state of the page instead of a version (`draft=1`) and
 * carries its revision, so each revision is a URL of its own.
 */
export function designFrameSrc(
  stagedUrl: string,
  version: string | null,
  nonce: number,
  draftRevision: number | null = null
): string {
  const query = new URLSearchParams();
  if (draftRevision !== null) {
    query.set("draft", "1");
    query.set("rev", String(draftRevision));
  } else if (version) {
    query.set("version", version);
  }
  query.set("r", String(nonce));
  return `${stagedUrl}?${query.toString()}`;
}
