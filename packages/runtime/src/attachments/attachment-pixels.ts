/**
 * The vision pixels of an image attachment: decoded from its durable file when
 * needed, released when the run or the chip is done with them.
 */

import type { ImageAttachment } from "../image/types.js";
import type { AttachmentRecord, AttachmentRegistryDeps } from "./attachment-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export async function decodeImage(
  deps: AttachmentRegistryDeps,
  record: AttachmentRecord
): Promise<void> {
  try {
    record.image = await ingest(deps, record);
  } catch (error) {
    // Undecodable pixels stay attached as a file the model can reach by path.
    record.summary.kind = "document";
    record.summary.status = "limited";
    record.summary.extractionOutcome = "unavailable";
    record.summary.limitation = {
      code: "attachment_image_unreadable",
      message: `The image could not be decoded for vision: ${unknownErrorMessage(error)}`
    };
  }
}

async function ingest(
  deps: AttachmentRegistryDeps,
  record: AttachmentRecord
): Promise<ImageAttachment> {
  const image = await deps.ingestImage(record.sessionId, record.summary.originalPath);
  return record.clientPath ? { ...image, sourcePath: record.clientPath } : image;
}

export async function livePixels(
  deps: AttachmentRegistryDeps,
  record: AttachmentRecord
): Promise<ImageAttachment | null> {
  if (record.summary.kind !== "image") return null;
  if (record.image) return record.image;
  try {
    record.image = await ingest(deps, record);
    return record.image;
  } catch (error) {
    record.summary.status = "limited";
    record.summary.limitation = {
      code: "attachment_image_unreadable",
      message: unknownErrorMessage(error)
    };
    return null;
  }
}

export async function releasePixels(
  deps: AttachmentRegistryDeps,
  record: AttachmentRecord
): Promise<void> {
  const image = record.image;
  if (!image) return;
  delete record.image;
  await deps.releaseImage(image.id);
}
