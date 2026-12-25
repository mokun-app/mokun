/**
 * The icon of a page a web tool read, for that page's source row. Only the
 * page's own origin is asked — the icons the page declares there, then its
 * `/favicon.ico` — so an icon never opens a connection to a site the read did
 * not already reach; a redirect off that origin is refused. Choosing and
 * checking the bytes is the browser pane's (`faviconCandidates`,
 * `pickFavicon`); an SVG icon is skipped, as there is no browser here to
 * rasterize it. One answer per origin is kept for the process, so the next
 * page of a site costs no request.
 */

import { pickFavicon, faviconCandidates } from "../browser-pane/browser-pane-favicons.js";
import { faviconOriginKey } from "../browser-pane/browser-pane-favicon-origin.js";
import { currentHopAdmission, toolCallTimeoutSignal } from "../../utils/tool-call-context.js";
import { safeFetch } from "./web-search-ssrf.js";
import { readCapped } from "../../utils/guarded-fetch.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * How long one icon request may take.
 * @provenance design
 */
const ICON_FETCH_MS = 5_000;

/**
 * How long a read waits for its page's icon; a slower icon still lands in the cache for the next read.
 * @provenance design
 */
export const ICON_WAIT_MS = 2_000;

/**
 * Origins whose answer is kept.
 * @provenance cap
 */
const ORIGINS_MAX = 256;

/** The page a tool read: where it ended up and the icons its document declared. */
export interface LoadedPage {
  finalUrl: string;
  icons?: readonly string[] | undefined;
}

/** The body at `href` (at most `maxBytes`), or null; `origin` is the only origin a redirect may reach. */
export type IconFetch = (
  href: string,
  maxBytes: number,
  origin: string
) => Promise<Uint8Array | null>;

/** The icons of `page` that may be asked for: inline ones and those on the page's own origin, then `/favicon.ico`. */
export function sameOriginCandidates(page: LoadedPage): string[] {
  const origin = faviconOriginKey(page.finalUrl);
  if (origin === null) return [];
  const declared = (page.icons ?? []).filter(
    (href) => href.startsWith("data:") || faviconOriginKey(href) === origin
  );
  return faviconCandidates(page.finalUrl, declared);
}

/** An icon request through the web fetch's network guard, every redirect hop kept on `origin`. */
export const fetchIconBytes: IconFetch = async (href, maxBytes, origin) => {
  const admitRun = currentHopAdmission();
  const { response } = await safeFetch(
    href,
    {
      headers: { "User-Agent": "Mokun/1.0 (Agent Content Fetcher)", Accept: "image/*" },
      signal: toolCallTimeoutSignal(ICON_FETCH_MS)
    },
    (hop) => (faviconOriginKey(hop) === origin ? admitRun(hop) : "an icon stays on its page's site")
  );
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const body = await readCapped(response, maxBytes);
  return body ? new Uint8Array(body) : null;
};

function resolveIcon(
  page: LoadedPage,
  origin: string,
  fetchBytes: IconFetch
): Promise<string | null> {
  return pickFavicon(
    {
      url: () => page.finalUrl,
      declared: () => Promise.resolve([...(page.icons ?? [])]),
      fetch: (href, maxBytes) => fetchBytes(href, maxBytes, origin),
      rasterize: () => Promise.resolve(null)
    },
    sameOriginCandidates(page)
  );
}

/**
 * The icon reader for loaded pages: a page's data URL, or null when its site
 * has none this reader accepts or it took longer than `waitMs`.
 */
export function createPageFavicons(
  fetchBytes: IconFetch,
  waitMs: number = ICON_WAIT_MS
): (page: LoadedPage) => Promise<string | null> {
  const byOrigin = new Map<string, Promise<string | null>>();
  return async (page) => {
    const origin = faviconOriginKey(page.finalUrl);
    if (origin === null) return null;
    let pending = byOrigin.get(origin);
    if (!pending) {
      pending = resolveIcon(page, origin, fetchBytes).catch((error: unknown) => {
        noteSuppressedError("web-page-favicon.resolve", error, "best-effort");
        return null;
      });
      byOrigin.set(origin, pending);
      if (byOrigin.size > ORIGINS_MAX) byOrigin.delete(byOrigin.keys().next().value as string);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    try {
      return await Promise.race([pending, late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The process-wide reader the web tools are wired with. */
export const pageFavicon = createPageFavicons(fetchIconBytes);
