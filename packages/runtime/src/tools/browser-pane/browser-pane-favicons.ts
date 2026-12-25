/**
 * The icon of each site the pane shows, for tab strips and the start page.
 * After a page's document loaded, its declared icons (`link rel=icon`, then
 * `apple-touch-icon`, then `/favicon.ico`) are read in the background and the
 * first that is a small raster image (or an SVG, rasterized in a scratch page)
 * is kept per origin in `BrowserPaneVisits`.
 *
 * The bytes are fetched by the page itself (`fetch`, same-origin credentials
 * only), so the request passes the context's network guard like any request
 * the page makes, and a page can never be made to reach more than it already
 * could. Nothing here delays a navigation or an agent action; a failure leaves
 * the origin without an icon.
 */

import { createHash } from "node:crypto";
import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  FAVICON_MAX_BYTES,
  FAVICON_SVG_MAX_BYTES,
  faviconDataUrl,
  sniffFavicon
} from "../../utils/favicon-image.js";
import { faviconOriginKey } from "./browser-pane-favicon-origin.js";
import { racePageRead } from "./browser-pane-page-state.js";
import type { BrowserPaneVisits } from "./browser-pane-visits.js";

/**
 * How long reading the declared icons and fetching one may take.
 * @provenance design
 */
const FAVICON_STEP_MS = 5_000;

/**
 * Declared icons tried per page before giving up.
 * @provenance cap
 */
const CANDIDATES_MAX = 4;

/** Edge of the PNG an SVG becomes; the second tries when the first exceeds the byte cap. */
const RASTER_EDGES = [64, 32] as const;

/** What the favicon reader needs from a page; a fake in tests. */
export interface FaviconPage {
  url(): string;
  /** Absolute addresses of the icons the document declares, best first. */
  declared(): Promise<string[]>;
  /** The body at `href` (at most `maxBytes`), or null. */
  fetch(href: string, maxBytes: number): Promise<Uint8Array | null>;
  /** An SVG as a PNG of `edge` pixels, or null. */
  rasterize(svg: Uint8Array, edge: number): Promise<Uint8Array | null>;
}

const DECLARED_SCRIPT = `(() => {
  const rank = (link) => {
    const rel = (link.getAttribute("rel") || "").toLowerCase().split(/\\s+/);
    if (rel.includes("mask-icon")) return 9;
    if (rel.includes("icon")) return 0;
    return rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed") ? 1 : 9;
  };
  return [...document.querySelectorAll("link[rel][href]")]
    .map((link) => ({ rank: rank(link), href: link.href }))
    .filter((entry) => entry.rank < 9 && entry.href)
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.href);
})()`;

function fetchScript(href: string, maxBytes: number): string {
  return `(async () => {
    const response = await fetch(${JSON.stringify(href)}, { credentials: "same-origin" });
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > ${maxBytes}) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    let binary = "";
    for (const chunk of chunks) for (let i = 0; i < chunk.length; i += 8192) binary += String.fromCharCode(...chunk.subarray(i, i + 8192));
    return btoa(binary);
  })()`;
}

function rasterScript(dataUrl: string, edge: number): string {
  return `(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(dataUrl)};
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = ${edge};
    canvas.height = ${edge};
    canvas.getContext("2d").drawImage(image, 0, 0, ${edge}, ${edge});
    return canvas.toDataURL("image/png").split(",")[1];
  })()`;
}

function fromBase64(value: unknown): Uint8Array | null {
  return typeof value === "string" ? new Uint8Array(Buffer.from(value, "base64")) : null;
}

/** The pane's page as a {@link FaviconPage}: reads and fetches in the page, rasterizes in a scratch context without network. */
export function faviconPageOf(page: Page): FaviconPage {
  return {
    url: () => page.url(),
    declared: async () => {
      const found = await racePageRead(page.evaluate<string[]>(DECLARED_SCRIPT), FAVICON_STEP_MS);
      return Array.isArray(found) ? found.filter((href) => typeof href === "string") : [];
    },
    fetch: async (href, maxBytes) =>
      fromBase64(await racePageRead(page.evaluate(fetchScript(href, maxBytes)), FAVICON_STEP_MS)),
    rasterize: async (svg, edge) => {
      const browser = page.context().browser();
      if (!browser) return null;
      const scratch = await browser.newContext({
        javaScriptEnabled: true,
        serviceWorkers: "block"
      });
      try {
        await scratch.routeWebSocket(/.*/, (socket) => void socket.close());
        await scratch.route("**/*", (route) => route.abort("blockedbyclient"));
        const blank = await scratch.newPage();
        const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
        return fromBase64(
          await racePageRead(blank.evaluate(rasterScript(dataUrl, edge)), FAVICON_STEP_MS)
        );
      } finally {
        await scratch
          .close()
          .catch((error: unknown) =>
            noteSuppressedError("browser-pane-favicons.scratch", error, "best-effort")
          );
      }
    }
  };
}

/** An icon declared inline: its bytes, no request. */
function inlineIcon(href: string): Uint8Array | null {
  const comma = href.indexOf(",");
  if (comma < 0 || !/^data:[^,]*;base64$/i.test(href.slice(0, comma))) return null;
  return new Uint8Array(Buffer.from(href.slice(comma + 1), "base64"));
}

async function rasterized(page: FaviconPage, svg: Uint8Array): Promise<string | null> {
  for (const edge of RASTER_EDGES) {
    const png = await page.rasterize(svg, edge);
    const url = png ? faviconDataUrl(png) : null;
    if (url) return url;
  }
  return null;
}

/** The icons tried for the page at `url`: the first declared ones, then the origin's `/favicon.ico`. */
export function faviconCandidates(url: string, declared: readonly string[]): string[] {
  return [...declared.slice(0, CANDIDATES_MAX - 1), new URL("/favicon.ico", url).href];
}

/** The data URL for the first declared icon that is acceptable; null when none is. */
export async function pickFavicon(
  page: FaviconPage,
  hrefs: readonly string[]
): Promise<string | null> {
  for (const href of hrefs.slice(0, CANDIDATES_MAX)) {
    try {
      const bytes = href.startsWith("data:")
        ? inlineIcon(href)
        : /^https?:/i.test(href)
          ? await page.fetch(href, FAVICON_SVG_MAX_BYTES)
          : null;
      if (!bytes || bytes.length === 0) continue;
      const kind = sniffFavicon(bytes);
      if (kind?.kind === "svg") {
        const url = bytes.length <= FAVICON_SVG_MAX_BYTES ? await rasterized(page, bytes) : null;
        if (url) return url;
      } else if (kind && bytes.length <= FAVICON_MAX_BYTES) {
        const url = faviconDataUrl(bytes);
        if (url) return url;
      }
    } catch (error) {
      noteSuppressedError("browser-pane-favicons.candidate", error, "best-effort");
    }
  }
  return null;
}

export class BrowserPaneFavicons {
  /** Origin to the declared icons it was last resolved for: the next read of the same list costs nothing. */
  private readonly resolved = new Map<string, string>();

  constructor(
    private readonly visits: Pick<BrowserPaneVisits, "setFavicon">,
    private readonly onChange: () => void
  ) {}

  /** Look up the icon after each document this tab loads. */
  watch(page: Page): void {
    page.on("domcontentloaded", () => void this.resolve(faviconPageOf(page)));
  }

  /** Resolve the icon of the origin `page` shows, at most once per list of declared icons. */
  async resolve(page: FaviconPage): Promise<void> {
    const url = page.url();
    const origin = faviconOriginKey(url);
    if (origin === null) return;
    try {
      const declared = await page.declared();
      const hrefs = faviconCandidates(url, declared);
      const signature = createHash("sha1").update(hrefs.join("\n")).digest("hex");
      if (this.resolved.get(origin) === signature) return;
      this.resolved.set(origin, signature);
      const favicon = await pickFavicon(page, hrefs);
      if (favicon && this.visits.setFavicon(url, favicon)) this.onChange();
    } catch (error) {
      noteSuppressedError("browser-pane-favicons.resolve", error, "best-effort");
    }
  }
}
