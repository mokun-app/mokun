/**
 * `workspace_read` for documents (PDF / Office / spreadsheets / EPUB / zip /
 * OCR'd images): one cached artifact, windowed by `ref`, unit indexes or line
 * offset/limit, optional page/slide rasterization for vision. Every window
 * that stops early ends with a ready-to-call continuation.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import type { ImageAttachment } from "../../../image/types.js";
import { listZipArchive, readZipArchiveTextEntry } from "../../document/archive-read.js";
import {
  DOCUMENT_VISION_MAX_IMAGES,
  buildDocumentOutline,
  extractDocumentArtifact,
  renderDocumentVisionPages
} from "../../document/index.js";
import { readDocumentWindow } from "../../document/read-window.js";
import type { DocumentArtifact } from "../../document/types.js";
import { parseDocumentRef, parseRefAnchor, type RefAnchor } from "../../../utils/document-ref.js";
import { attachDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import { documentSource } from "../../document/citation-source.js";
import { appendToolVisionMarker } from "../../tool-result-vision.js";
import { validateSandbox } from "../../../workspace/guards.js";
import { EMAIL_EXTENSIONS } from "../../document/formats/email.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

/**
 * E-mail is read by the plane's mail owner, under its own extension list —
 * taken from there, never copied (a copy that misses `.msg` or `.eml` leaves
 * them "Cannot read binary file" or raw MIME). iWork
 * stays out: `.key` is also every TLS private key.
 */
const PLANE_FORMATS = EMAIL_EXTENSIONS.join("|");
const EXTRACTABLE_DOCUMENT_EXT_RE = new RegExp(
  `\\.(?:pdf|docx?|rtf|rtfd|odt|wordml|pptx?|odp|xlsx?|xls|ods|epub|zip|svg|png|jpe?g|webp|tiff?|bmp|gif|heic|heif|${PLANE_FORMATS})$`,
  "i"
);
const IMAGE_EXT_RE = /\.(?:svg|png|jpe?g|webp|tiff?|bmp|gif|heic|heif)$/i;
/** Binary documents that always go through the document plane (never the text reader). */
const STRUCTURED_DOCUMENT_EXT_RE = new RegExp(
  `\\.(?:pdf|docx?|rtf|rtfd|odt|wordml|pptx?|odp|xlsx?|xls|ods|epub|zip|${PLANE_FORMATS})$`,
  "i"
);
/** Text tables: the text reader by default, the document plane when a cell ref is given. */
const DELIMITED_EXT_RE = /\.(?:csv|tsv)$/i;

export function isExtractableDocumentPath(filePath: string): boolean {
  return EXTRACTABLE_DOCUMENT_EXT_RE.test(filePath.trim());
}

export function isStructuredDocumentPath(filePath: string): boolean {
  return STRUCTURED_DOCUMENT_EXT_RE.test(filePath.trim());
}

/**
 * The skeleton of a document is its outline — one line per slide, page, sheet
 * or section with its title and ref. A code skeleton parser on the bytes of a
 * .pptx found "(no definitions found)", and the model never saw the slide list
 * it asked for.
 */
export async function documentSkeleton(absolutePath: string, logicalPath: string): Promise<string> {
  const artifact = await extractDocumentArtifact(absolutePath);
  return (
    `${buildDocumentOutline(artifact, { refs: true })}\n` +
    `Open one with workspace_read ref="${logicalPath}#${artifact.units[0]?.ref ?? "p=1"}".`
  );
}

/** Whether a read with this request belongs to the document plane. */
export function wantsDocumentPlane(filePath: string, request: DocumentReadRequest): boolean {
  if (isStructuredDocumentPath(filePath)) return true;
  if (DELIMITED_EXT_RE.test(filePath.trim())) return Boolean(request.anchor);
  return (
    isExtractableDocumentPath(filePath) &&
    Boolean(request.anchor || request.unitIndexes?.length || request.includeVision)
  );
}

export interface DocumentReadRequest {
  anchor?: RefAnchor | null;
  unitIndexes?: number[];
  includeVision?: boolean;
  archiveEntry?: string;
  offset?: number;
  limit?: number;
}

export interface DocumentReadContext {
  workspaceRoot: string;
  readRoots: string[];
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  noteDocumentsTouched?: (absPaths: string[]) => void;
}

/**
 * Split `file#anchor` spellings off a model path. `ref` wins; a `path` with a
 * `#` is only split when its tail parses as an anchor.
 */
export function resolveDocumentReadTarget(args: { path?: string; ref?: unknown }): {
  path: string | undefined;
  anchor: RefAnchor | null;
} {
  const ref = typeof args.ref === "string" ? args.ref.trim() : "";
  if (ref) {
    const parsed = parseDocumentRef(ref);
    if (parsed.anchor) return { path: parsed.file || args.path, anchor: parsed.anchor };
    // A bare anchor ("Kosten!A1:C9", "p=4") with the file in `path`.
    const bare = parseRefAnchor(ref);
    if (bare) return { path: args.path, anchor: bare };
    return { path: args.path ?? ref, anchor: null };
  }
  if (args.path?.includes("#")) {
    const parsed = parseDocumentRef(args.path);
    if (parsed.anchor && parsed.file) return { path: parsed.file, anchor: parsed.anchor };
  }
  return { path: args.path, anchor: null };
}

function visionIndexes(request: DocumentReadRequest, artifact: DocumentArtifact): number[] {
  const anchor = request.anchor;
  if (anchor?.kind === "range" && anchor.sheet) {
    const sheet = artifact.units.find(
      (unit) => unit.kind === "sheet" && unit.title === anchor.sheet
    );
    if (sheet) return [sheet.index];
  }
  if (anchor?.kind === "page") {
    return Array.from({ length: anchor.to - anchor.from + 1 }, (_, i) => anchor.from + i);
  }
  if (anchor?.kind === "slide") return [anchor.index];
  return request.unitIndexes ?? [];
}

/** The window of the artifact the request names, with what limited the extraction. */
function documentWindowText(
  artifact: DocumentArtifact,
  logicalPath: string,
  request: DocumentReadRequest
): string {
  let text = readDocumentWindow(artifact, {
    file: logicalPath,
    ...(request.anchor ? { anchor: request.anchor } : {}),
    ...(request.unitIndexes ? { unitIndexes: request.unitIndexes } : {}),
    ...(request.offset !== undefined ? { offset: request.offset } : {}),
    ...(request.limit !== undefined ? { limit: request.limit } : {})
  });
  if (artifact.limitation) text += `\n\n[note: ${artifact.limitation.message}]`;
  return text;
}

/** Rasterize the wanted pages/slides and attach them; `notes` carries the renderer's warnings. */
async function renderForVision(
  absolutePath: string,
  artifact: DocumentArtifact,
  ctx: DocumentReadContext,
  request: DocumentReadRequest
): Promise<{ notes: string; attachments: ImageAttachment[] }> {
  const wanted = visionIndexes(request, artifact);
  const indexes = (wanted.length ? wanted : artifact.units.map((u) => u.index)).slice(
    0,
    DOCUMENT_VISION_MAX_IMAGES
  );
  const rendered = await renderDocumentVisionPages({
    filePath: absolutePath,
    indexes,
    cacheDir: path.join(ctx.workspaceRoot, ".mokun", "doc-vision"),
    ...(artifact.source.sourceHash ? { sourceHash: artifact.source.sourceHash } : {}),
    unitTitles: Object.fromEntries(
      artifact.units.filter((unit) => unit.title).map((unit) => [unit.index, unit.title!])
    ),
    ...(/\.docx$/i.test(absolutePath)
      ? {
          twin: async () =>
            (await import("../../document-writer-html.js")).docxTwinPdf(absolutePath, {
              workspaceRoot: ctx.workspaceRoot,
              grants: []
            })
        }
      : {})
  });
  const notes = rendered.warnings.length ? `\n\n[${rendered.warnings.join(" ")}]` : "";
  const sessionId = ctx.sessionId?.trim();
  const attachments: ImageAttachment[] = [];
  if (sessionId && ctx.attachImageFromPath) {
    for (const png of rendered.paths) {
      try {
        attachments.push(await ctx.attachImageFromPath(sessionId, png));
      } catch (error) {
        console.warn(`[workspace_read] vision attach skipped: ${unknownErrorMessage(error)}`);
      }
    }
  }
  return { notes, attachments };
}

/** Read a document window; null when the path is not a document. */
export async function readWorkspaceDocument(
  filePath: string,
  logicalPath: string,
  ctx: DocumentReadContext,
  request: DocumentReadRequest = {}
): Promise<string | null> {
  if (
    !isExtractableDocumentPath(filePath) &&
    !(DELIMITED_EXT_RE.test(filePath) && request.anchor)
  ) {
    return null;
  }
  try {
    const absolutePath = validateSandbox(ctx.workspaceRoot, filePath, ctx.readRoots);
    // A missing file is the reader's not-found envelope (with "did you mean"), not an extraction failure.
    if (!existsSync(absolutePath)) return null;
    if (/\.zip$/i.test(filePath)) {
      return request.archiveEntry
        ? await readZipArchiveTextEntry(absolutePath, request.archiveEntry)
        : await listZipArchive(absolutePath);
    }
    ctx.noteDocumentsTouched?.([absolutePath]);
    const artifact = await extractDocumentArtifact(absolutePath);
    if (artifact.extractionOutcome === "unavailable" || artifact.extractionOutcome === "failed") {
      const hint = artifact.visionCapable
        ? " Pages can still be rendered for vision: pass include_vision=true with a page ref."
        : "";
      return `Error: document extraction failed for ${logicalPath}: ${artifact.error ?? "unreadable"}.${hint}`;
    }
    let text = documentWindowText(artifact, logicalPath, request);
    // GUI source chip for the unit read (never model history).
    const firstUnit = request.anchor
      ? null
      : request.unitIndexes?.length
        ? artifact.units.find((unit) => unit.index === request.unitIndexes![0])
        : null;
    // The snippet is what this window showed (header line dropped), never the whole unit.
    const citation = documentSource(
      absolutePath,
      request.anchor ?? firstUnit?.ref ?? null,
      text.replace(/^\[[^\n]*\]\n/, "")
    );
    if (IMAGE_EXT_RE.test(filePath) && artifact.text.trim()) {
      text +=
        "\n[OCR text above. For visual layout, `workspace_read` on .png/.jpg/.webp also auto-attaches the image for the next vision turn.]";
    }

    if (request.includeVision && artifact.visionCapable) {
      const vision = await renderForVision(absolutePath, artifact, ctx, request);
      text += vision.notes;
      if (vision.attachments.length > 0) {
        text += `\n\n[Rendered ${vision.attachments.length} page/slide image(s) at 1280px long edge for vision.]`;
        return appendToolVisionMarker(text, vision.attachments);
      }
    } else if (
      !request.anchor &&
      !request.unitIndexes &&
      artifact.visionCapable &&
      /\.(?:pdf|pptx?|odp|docx?|odt|xlsx|xlsm|ods)$/i.test(filePath)
    ) {
      text +=
        "\n[Tip: pass a page/slide/sheet ref plus include_vision=true to rasterize key pages for the vision model.]";
    }
    return attachDualChannelTrailer(text, { sources: [citation] });
  } catch (error) {
    return `Error: document extraction failed for ${logicalPath}: ${unknownErrorMessage(error)}`;
  }
}
