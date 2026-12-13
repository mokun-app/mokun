/**
 * `renderDocumentPreview`: a paged PDF of
 * a Word / Excel / PowerPoint file for the desktop clients' inline preview —
 * the same PDF the model's vision pages come from (`office-render.ts`) — or a
 * PDF itself, so clients without a PDF view page through either as images
 * (the Canvas, `contracts/canvas-renderers.json`). Only files inside the
 * workspace, the session's own roots or its granted folders render; `pdfPath`
 * is a host path, so remote clients are not offered this.
 */

import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isEscapingRelative } from "@mokun/core";

import { CODE_MOCKUPS_SEGMENTS } from "../design/code-mockups.js";
import { OFFICE_RENDER_EXTENSIONS, renderOfficeToPdf } from "../tools/document/office-render.js";
import { openPdfDocument } from "../tools/document/pdfjs-loader.js";
import { rasterizePdfPages } from "../tools/document/platform-services.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Most page images one request returns; the Canvas asks window by window. */
export const MAX_PREVIEW_IMAGES = 8; // @provenance design

export interface DocumentPreviewResult {
  success: boolean;
  pdfPath?: string;
  engine?: string;
  pages?: number;
  /** Requested pages as PNG (clients without a PDF view). */
  images?: Array<{ page: number; pngBase64: string }>;
  error?: string;
}

function realOrSelf(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** `target` relative to `root` (symlinks resolved), or null when it lies outside. */
export function relativeWithin(root: string, target: string): string | null {
  const rel = path.relative(realOrSelf(root), target);
  return isEscapingRelative(rel) ? null : rel;
}

/**
 * Hidden subtrees a preview may read although a segment starts with a dot: the
 * code surface's design mockups. A subtree is named by exact, case-sensitive
 * segments below a root; the rule is judged on the resolved path, so no
 * spelling that is not exactly this prefix (`.Mokun`, `mockups.`, a trailing
 * space) gets through.
 */
const PREVIEWABLE_HIDDEN_SUBTREES: ReadonlyArray<readonly string[]> = [CODE_MOCKUPS_SEGMENTS];

/** The previewable subtree a root-relative path lies strictly below, if any. */
function previewableSubtreeOf(segments: readonly string[]): readonly string[] | null {
  return (
    PREVIEWABLE_HIDDEN_SUBTREES.find(
      (prefix) =>
        segments.length > prefix.length && prefix.every((name, index) => segments[index] === name)
    ) ?? null
  );
}

/** Whether `segments` name a hidden path: a dot segment below the root, outside a previewable subtree. */
function isHiddenBelowRoot(segments: readonly string[]): boolean {
  const subtree = previewableSubtreeOf(segments);
  return segments.slice(subtree?.length ?? 0).some((segment) => segment.startsWith("."));
}

/**
 * Whether `candidate` is written inside a previewable subtree of `root` but
 * resolves (`segments`) to another place: a link out of the subtree is not
 * served under the subtree's exception.
 */
function leavesSubtree(root: string, candidate: string, segments: readonly string[]): boolean {
  const written = path.resolve(candidate);
  const subtree = [root, realOrSelf(root)]
    .map((base) => path.relative(path.resolve(base), written))
    .filter((rel) => !isEscapingRelative(rel))
    .map((rel) => previewableSubtreeOf(rel.split(path.sep)))
    .find((found) => found !== null);
  return subtree != null && previewableSubtreeOf(segments) !== subtree;
}

/**
 * The file at `candidate` (symlinks resolved first) when it lies inside one of
 * `roots`. `denyHidden` also refuses any path segment below a root that starts
 * with a dot (`.env`, `.git`, `.mokun`) — dotfiles are credentials and tooling
 * state, not content a page may load — except below `.mokun/mockups/`, whose
 * own dot segments are refused all the same.
 */
export function resolveFileInRoots(
  candidate: string,
  roots: readonly string[],
  options: { denyHidden?: boolean } = {}
): { ok: true; target: string } | { ok: false; error: string } {
  if (!existsSync(candidate)) return { ok: false, error: "File not found." };
  const target = realOrSelf(candidate);
  for (const root of roots) {
    const rel = root ? relativeWithin(root, target) : null;
    if (rel === null) continue;
    if (options.denyHidden) {
      const segments = rel.split(path.sep);
      if (isHiddenBelowRoot(segments) || leavesSubtree(root, candidate, segments)) continue;
    }
    return { ok: true, target };
  }
  return { ok: false, error: "This file is outside the chat's folders." };
}

/**
 * The gate for the clients' file previews (pages here, tables in
 * `table-preview.ts`): the file exists and lies inside the workspace, the
 * session's own roots or its granted folders — symlinks resolved first. The
 * HTTP artifact route is stricter (`artifactFileScopeFor`): the session's own
 * roots only.
 */
export function resolvePreviewTarget(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[]
): { ok: true; target: string } | { ok: false; error: string } {
  const candidate = path.isAbsolute(requested) ? requested : path.join(workspaceRoot, requested);
  if (!existsSync(candidate)) return { ok: false, error: `File not found: ${requested}` };
  return resolveFileInRoots(candidate, [workspaceRoot, ...roots]);
}

export async function renderDocumentPreview(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[],
  imagePages?: readonly number[]
): Promise<DocumentPreviewResult> {
  const resolved = resolvePreviewTarget(workspaceRoot, requested, roots);
  if (!resolved.ok) return { success: false, error: resolved.error };
  const { target } = resolved;
  const ext = path.extname(target).slice(1).toLowerCase();
  let rendered: { pdfPath: string; engine: string };
  if (ext === "pdf") {
    rendered = { pdfPath: target, engine: "pdf" };
  } else {
    if (!OFFICE_RENDER_EXTENSIONS.has(ext))
      return { success: false, error: `.${ext} has no paged preview.` };
    const office = await renderOfficeToPdf(target, {
      cacheDir: path.join(workspaceRoot, ".mokun", "doc-vision", "office-pdf")
    });
    if (!office.ok)
      return {
        success: false,
        error: `No renderer for this file here (tried: ${office.tried.join(", ")}).`
      };
    rendered = { pdfPath: office.pdfPath, engine: office.engine };
  }
  let pages: number | undefined;
  try {
    const doc = await openPdfDocument(new Uint8Array(await readFile(rendered.pdfPath)));
    pages = doc.numPages;
    await doc.destroy();
  } catch (error) {
    console.warn(`[document-preview] page count failed: ${unknownErrorMessage(error)}`);
  }
  const images = imagePages?.length
    ? await pageImages(rendered.pdfPath, imagePages.slice(0, MAX_PREVIEW_IMAGES))
    : undefined;
  return {
    success: true,
    pdfPath: rendered.pdfPath,
    engine: rendered.engine,
    ...(pages ? { pages } : {}),
    ...(images ? { images } : {})
  };
}

/** Page PNGs through the one rasterizer (helper PDFKit / pdf.js in Chromium), long edge 1280. */
async function pageImages(
  pdfPath: string,
  pages: readonly number[]
): Promise<Array<{ page: number; pngBase64: string }>> {
  const dir = await mkdtemp(path.join(tmpdir(), "mokun-preview-pages-"));
  try {
    const rendered = await rasterizePdfPages(pdfPath, [...pages], { outDir: dir, longEdge: 1280 });
    return Promise.all(
      rendered.pages.map(async (image) => ({
        page: image.page,
        pngBase64: (await readFile(image.path)).toString("base64")
      }))
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
