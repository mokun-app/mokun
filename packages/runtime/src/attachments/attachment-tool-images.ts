/** Durable copies of images tools produced: beside a session's uploads, but not attachments. */

import path from "node:path";

import { classifyAttachmentFile } from "./attachment-classify.js";
import { assertAdmissibleSource, storeDurableCopy } from "./attachment-durable-store.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Images tools produced, in a dot folder for the same reason: context, not an upload of the chat. */
const TOOL_IMAGE_SUBDIRECTORY = ".tool-images";

export async function retainToolImageCopy(
  sessionId: string,
  sourcePath: string,
  layout: Parameters<typeof storeDurableCopy>[0]["layout"],
  /** Read only once the source is known to be an image, so other files leave no session entry. */
  hashIndex: () => Map<string, string>
): Promise<string> {
  try {
    await assertAdmissibleSource(sourcePath);
    const label = path.basename(sourcePath);
    const classification = await classifyAttachmentFile(sourcePath, label);
    if (classification.kind !== "image") return sourcePath;
    const stored = await storeDurableCopy({
      sessionId,
      sourcePath,
      label,
      classification,
      layout,
      hashIndex: hashIndex(),
      subdirectory: TOOL_IMAGE_SUBDIRECTORY,
      copyManaged: true
    });
    return stored.storedPath;
  } catch (error) {
    noteSuppressedError("attachment-tool-images.retainToolImage", error, "best-effort");
    return sourcePath;
  }
}
