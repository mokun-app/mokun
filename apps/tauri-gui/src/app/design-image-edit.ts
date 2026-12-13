/**
 * What a picked image can be changed by besides its style (`editDesignPage` kinds `image` and
 * `attribute`): the file of a picture the user chose is stored with the runtime's attachment plane
 * (`attach`, the same inline upload the composer's fallback uses) and the page then names that
 * attachment. The runtime owns every rule (types, sizes, the page's markup); this only
 * refuses what it would refuse anyway before the bytes travel.
 */

import { ATTACHMENT_LIMITS } from "@mokun/runtime/ipc/browser";
import { readAttachResult } from "../application/attachment-store.js";
import type { ChatStore } from "../application/chat-store.js";
import { readFileBase64 } from "../features/chat/Attachments.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";

/** A write of the picked image: swap its file for an attachment, or set an attribute (the alt text). */
export type ImageWrite =
  | { kind: "image"; selector: string; attachmentId: string }
  | { kind: "attribute"; selector: string; name: "alt"; value: string };

const EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "avif"] as const;
const MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"] as const;

/** The picker's `accept`: the web pictures a page can show. */
export const IMAGE_FILE_ACCEPT = [...EXTENSIONS.map((ext) => `.${ext}`), ...MEDIA_TYPES].join(",");

/** Why a file cannot replace the picture, or null when it can be sent. */
export function imageFileRefusal(file: Pick<File, "name" | "type" | "size">): string | null {
  const extension = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  const known =
    (MEDIA_TYPES as readonly string[]).includes(file.type) ||
    (file.type === "" && (EXTENSIONS as readonly string[]).includes(extension));
  if (!known) return uiText("designRefine.image.unsupported");
  if (file.size > ATTACHMENT_LIMITS.maxInlineBytes) {
    const megabytes = (bytes: number): string => `${Math.ceil(bytes / (1024 * 1024))} MB`;
    return uiText("app.domain.attachments.tooLarge", {
      size: megabytes(file.size),
      limit: megabytes(ATTACHMENT_LIMITS.maxInlineBytes)
    });
  }
  return null;
}

/** Stores the chosen picture with the page's chat; the attachment id the page edit names, or why not. */
export async function attachImageFile(
  chatStore: ChatStore,
  sessionId: string,
  file: File
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  try {
    const data = await readFileBase64(file);
    const outcome = await chatStore.executeRaw(
      "attach",
      { data, filename: file.name },
      { sessionId }
    );
    const read =
      outcome.kind === "ok"
        ? readAttachResult(outcome.result)
        : { ok: false as const, reason: outcome.message };
    return read.ok ? { ok: true, id: read.summary.id } : { ok: false, reason: read.reason };
  } catch (cause) {
    return { ok: false, reason: unknownErrorMessage(cause) };
  }
}
