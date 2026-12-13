/**
 * An HTML page opened as the viewer shows it: scripts on, the viewer's network
 * policy, and sibling files served from the page's own folder only. The one
 * place a rendered page, a still, a video frame source and the render check
 * share, so they all see the same page.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { settleFonts, withRenderPage, type AssetServer, type RenderPage } from "./render-page.js";
import { resolveServedFile, type ArtifactMount } from "./served-files.js";
import type { RenderNetwork, ViewerRequestPolicy } from "./render-network.js";

/** Reserved origin a page with sibling assets loads from (served only from its own folder). */
const ARTIFACT_PAGE_HOST = "https://artifact.mokun.invalid/";
const ARTIFACT_PAGE_URL = `${ARTIFACT_PAGE_HOST}__page__.html`;

export const RENDER_ASSET_TYPES: Record<string, string> = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf"
};

/** Media a page plays from its own folder: served to the render, never inlined into an export. */
const RENDER_MEDIA_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ico": "image/x-icon"
};

/** Serve a page's files — siblings of `baseDir`, or a mount's folders — realpath-confined to the folder each comes from. */
function siblingAssetServer(baseDir: string, mounts: readonly ArtifactMount[]): AssetServer {
  return (url) => {
    if (!url.startsWith(ARTIFACT_PAGE_HOST) || url === ARTIFACT_PAGE_URL) return null;
    const rel = decodeURIComponent(url.slice(ARTIFACT_PAGE_HOST.length).replace(/[?#].*$/, ""));
    const file = resolveServedFile(rel, baseDir, mounts);
    if (!file) return { unavailable: rel, why: "missing" };
    const ext = path.extname(rel).toLowerCase();
    const type = RENDER_ASSET_TYPES[ext] ?? RENDER_MEDIA_TYPES[ext];
    return type
      ? { body: readFileSync(file), contentType: type }
      : { unavailable: rel, why: "type" };
  };
}

export type { ArtifactMount };

export interface ArtifactPageOptions {
  width?: number;
  height?: number;
  /** Device scale factor (2 = retina). */
  scale?: number;
  /** The page's folder: relative CSS/JS/images load from here (and nowhere else). */
  baseDir?: string;
  /** Folders served under a prefix of the page's own (only with `baseDir`; see `resolveServedFile`). */
  mounts?: readonly ArtifactMount[];
  /**
   * Load the page from the reserved https origin even without `baseDir`: a
   * secure context (WebCodecs, crypto.subtle) instead of `about:blank`.
   */
  secureOrigin?: boolean;
  /** Which requests leave the page; the viewer's policy by default. */
  allowRequest?: ViewerRequestPolicy;
  /** Passed to the render (see `RenderPageOptions.deadlineMs`). */
  deadlineMs?: number;
  /** Passed to the render (see `RenderPageOptions.learn`). */
  learn?: LearnedDeadlineSpec;
}

/**
 * Open an HTML page with its scripts on under the viewer's network policy
 * (library CDN scripts, styles and fonts load; nothing else does); with
 * `baseDir`, sibling assets resolve from the page's folder only. `work` sets up what it needs (CDP, clock) and then calls `load()`.
 * Null when Chromium is unavailable.
 */
export async function withArtifactPage<T>(
  html: string,
  options: ArtifactPageOptions,
  work: (page: RenderPage, load: () => Promise<void>, network: RenderNetwork | null) => Promise<T>
): Promise<T | null> {
  const siblings = options.baseDir
    ? siblingAssetServer(options.baseDir, options.mounts ?? [])
    : null;
  const viaOrigin = Boolean(siblings) || options.secureOrigin === true;
  const assets: AssetServer = (url) => {
    if (viaOrigin && url === ARTIFACT_PAGE_URL) {
      return { body: Buffer.from(html, "utf8"), contentType: "text/html; charset=utf-8" };
    }
    return siblings?.(url) ?? null;
  };
  return withRenderPage(
    {
      javaScript: true,
      width: options.width ?? 1280,
      height: options.height ?? 800,
      deviceScaleFactor: options.scale ?? 1,
      assets,
      network: options.allowRequest ?? true,
      ...(options.deadlineMs ? { deadlineMs: options.deadlineMs } : {}),
      ...(options.learn ? { learn: options.learn } : {})
    },
    (page, network) =>
      work(
        page,
        async () => {
          if (viaOrigin) await page.goto(ARTIFACT_PAGE_URL, { waitUntil: "load" });
          else await page.setContent(html, { waitUntil: "load" });
          await settleFonts(page);
        },
        network
      )
  );
}
