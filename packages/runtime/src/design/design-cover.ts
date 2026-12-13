/**
 * Project covers for the Design tab overview: a small JPEG of the project's newest HTML page across all its
 * chats. Rendered on request and cached in the project's `.mokun/` keyed by
 * the page, its mtime and the local files it links (stylesheets and design-system
 * files), so projects nobody looks at cost nothing and a page whose tokens
 * changed is redrawn while an unchanged one is never rendered twice.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  listProjectArtifactPreviews,
  newestArtifactPreviewPage,
  type ArtifactPreviewPage
} from "../chat/chat-artifact-previews.js";
import { pageReferences } from "../tools/page-references.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { designSystemRefs } from "./design-system-page-copy.js";
import { localTokenFileRef } from "./design-system-tokens.js";

const COVER_DIR = ".mokun";
const COVER_IMAGE = "design-cover.jpg";
const COVER_KEY = "design-cover.json";
/** Rendered at a desktop viewport, stored at half size — enough for an overview card. */
const COVER_VIEWPORT = { width: 1280, height: 800 };

export interface DesignCover {
  /** Session ref of the page the cover shows (`artifacts/…`). */
  ref: string;
  sessionId: string;
  title?: string;
  modifiedAt: number;
  jpegBase64: string;
}

type Raster = (
  html: string,
  options: {
    width: number;
    height: number;
    scale: number;
    type: "jpeg";
    quality: number;
    baseDir: string;
  }
) => Promise<Buffer | null>;

/** The newest previewable page of any chat in the project. */
export function newestProjectPage(
  projectRoot: string
): { sessionId: string; page: ArtifactPreviewPage } | null {
  return newestArtifactPreviewPage(listProjectArtifactPreviews(projectRoot).units);
}

/** Local files a page links, relative to its folder: stylesheet targets and design-system files. */
function linkedLocalFiles(html: string): string[] {
  const refs = new Set(designSystemRefs(html));
  for (const { ref, kind } of pageReferences(html)) {
    const local = kind === "stylesheet" ? localTokenFileRef(ref) : null;
    if (local) refs.add(local);
  }
  return [...refs].sort();
}

function stamp(file: string): string {
  const stat = statSync(file, { throwIfNoEntry: false });
  return stat ? `${stat.mtimeMs}:${stat.size}` : "-";
}

function cacheKey(sessionId: string, page: ArtifactPreviewPage, html: string): string {
  const pageDir = path.dirname(page.absolutePath);
  const linked = linkedLocalFiles(html).map((ref) => `${ref}=${stamp(path.join(pageDir, ref))}`);
  return [`${sessionId}:${page.ref}:${page.modifiedAt}:${page.size}`, ...linked].join("|");
}

function readCachedKey(dir: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(dir, COVER_KEY), "utf8"));
    return isRecord(parsed) && typeof parsed.key === "string" ? parsed.key : null;
  } catch (error) {
    noteSuppressedError("design-cover.readCachedKey", error, "probe");
    return null; // no cover cached yet
  }
}

/** The project's cover, rendering it when the newest page changed. Null without pages or Chromium. */
export async function designProjectCover(
  projectRoot: string,
  raster?: Raster
): Promise<DesignCover | null> {
  const newest = newestProjectPage(projectRoot);
  if (!newest) return null;
  const { sessionId, page } = newest;
  const dir = path.join(projectRoot, COVER_DIR);
  let html: string;
  try {
    html = readFileSync(page.absolutePath, "utf8");
  } catch (error) {
    noteSuppressedError("design-cover.read-page", error, "best-effort");
    return null;
  }
  const key = cacheKey(sessionId, page, html);
  const cover = (jpeg: Buffer): DesignCover => ({
    ref: page.ref,
    sessionId,
    ...(page.title ? { title: page.title } : {}),
    modifiedAt: page.modifiedAt,
    jpegBase64: jpeg.toString("base64")
  });
  if (readCachedKey(dir) === key) {
    try {
      return cover(readFileSync(path.join(dir, COVER_IMAGE)));
    } catch (error) {
      noteSuppressedError("design-cover.read-cached", error, "probe");
    }
  }
  const render: Raster =
    raster ?? (await import("../tools/browser-verify/render-export.js")).rasterizeHtml;
  const jpeg = await render(html, {
    ...COVER_VIEWPORT,
    scale: 0.5,
    type: "jpeg",
    quality: 70,
    baseDir: path.dirname(page.absolutePath)
  });
  if (!jpeg) return null;
  try {
    openHarnessOwnedDirSync(projectRoot, COVER_DIR);
    writeFileAtomic(path.join(dir, COVER_IMAGE), jpeg, { durable: false });
    writeFileAtomic(path.join(dir, COVER_KEY), JSON.stringify({ key }), { durable: false });
  } catch (error) {
    noteSuppressedError("design-cover.write-cache", error, "best-effort");
  }
  return cover(jpeg);
}
