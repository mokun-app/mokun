/**
 * Re-admission of a stored message's attachments: every saved path is admitted
 * again and each one that cannot be is reported as a structured failure.
 */

import { AttachmentAdmissionError } from "./attachment-limits.js";
import { toDocumentContext } from "./attachment-decode.js";
import type {
  AttachmentRecord,
  AttachmentReference,
  AttachmentSummary,
  ReadmitResult
} from "./attachment-types.js";
import type { ImageAttachment } from "../image/types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type StoredAttachmentMessage = {
  attachmentPaths?: readonly string[];
  documentAttachments?: ReadonlyArray<{
    filename: string;
    originalPath?: string;
    sourceHash?: string;
    reference?: AttachmentReference;
  }>;
};

/** What re-admission needs from the registry. */
export interface ReadmitPort {
  admit(
    storedPath: string,
    label: string,
    reference?: AttachmentReference
  ): Promise<AttachmentSummary>;
  record(id: string): AttachmentRecord;
  pixels(record: AttachmentRecord): Promise<ImageAttachment | null>;
}

export async function readmitStoredAttachments(
  message: StoredAttachmentMessage,
  port: ReadmitPort
): Promise<ReadmitResult> {
  const result: ReadmitResult = { images: [], documents: [], ids: [], failures: [] };
  const readmit = async (
    storedPath: string,
    label: string,
    expectedHash?: string,
    reference?: AttachmentReference
  ) => {
    try {
      const summary = await port.admit(storedPath, label, reference);
      result.ids.push(summary.id);
      const record = port.record(summary.id);
      if (expectedHash && summary.sourceHash !== expectedHash) {
        result.failures.push({
          label,
          path: storedPath,
          code: "attachment_source_changed",
          message: "The file at the saved attachment path changed since it was attached."
        });
        return;
      }
      if (record.summary.kind === "image") {
        const image = await port.pixels(record);
        if (image) result.images.push(image);
        else result.documents.push(toDocumentContext(record));
      } else {
        result.documents.push(toDocumentContext(record));
      }
    } catch (error) {
      result.failures.push({
        label,
        path: storedPath,
        code: error instanceof AttachmentAdmissionError ? error.code : "attachment_unavailable",
        message: unknownErrorMessage(error)
      });
    }
  };
  for (const storedPath of message.attachmentPaths ?? []) {
    await readmit(storedPath, labelFromPath(storedPath));
  }
  for (const doc of message.documentAttachments ?? []) {
    if (!doc.originalPath) {
      result.failures.push({
        label: doc.filename,
        path: "",
        code: "attachment_missing",
        message: "The attachment has no saved path."
      });
      continue;
    }
    await readmit(doc.originalPath, doc.filename, doc.sourceHash, doc.reference);
  }
  return result;
}

function labelFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || "attachment";
}
