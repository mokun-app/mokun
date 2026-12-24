/**
 * Auto-attach a first-page/slide vision preview for Office/PDF documents.
 * Local VL models (Qwen 3.x class) otherwise treat a .pptx in uploads/ as
 * "unseen" because they expect pixels, not only DOC_CONTEXT text.
 *
 * One preview PER renderable document, bounded by `maxPreviews` (the caller
 * derives it from the turn's remaining vision budget): with several PDFs
 * attached, only first-doc pixels made layouts answerable from the attachment
 * alone — every later doc needed an explicit workspace_read include_vision
 * round trip the model rarely knew it needed. The text DOC_CONTEXT remains
 * the source of truth regardless; previews are layout enrichment.
 */

import path from "node:path";

import type { ImageAttachment } from "../../image/types.js";
import type { DocumentAttachmentContext } from "../../agent/composer/composer-resume.js";
import { renderDocumentVisionPages } from "./page-render.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function attachDocumentVisionPreviews(options: {
  documents: DocumentAttachmentContext[];
  existingImages: ImageAttachment[];
  sessionId: string;
  workspaceRoot: string;
  attachImageFromPath: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** Turn-total preview cap; default 1 (the historical behavior). */
  maxPreviews?: number;
}): Promise<ImageAttachment[]> {
  const cap = options.maxPreviews ?? 1;
  if (cap <= 0) return [];

  const previews: ImageAttachment[] = [];
  const cacheDir = path.join(options.workspaceRoot, ".mokun", "doc-vision");

  for (const doc of options.documents) {
    if (previews.length >= cap) return previews;
    // A workbook's grid adds nothing the table text lacks — layout previews are for pages and slides.
    if (!doc.visionCapable || !doc.originalPath || doc.kind === "spreadsheet") continue;
    try {
      const rendered = await renderDocumentVisionPages({
        filePath: doc.originalPath,
        indexes: [1],
        cacheDir,
        ...(doc.sourceHash ? { sourceHash: doc.sourceHash } : {})
      });
      const png = rendered.paths[0];
      if (!png) continue;
      previews.push(await options.attachImageFromPath(options.sessionId, png));
    } catch (error) {
      // preview is best-effort — text DOC_CONTEXT remains the source of truth
      noteSuppressedError("vision-preview.attachDocumentVisionPreviews", error);
    }
  }
  return previews;
}
