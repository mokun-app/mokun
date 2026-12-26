/**
 * The two steps that turn a stored copy into a registry entry: the session's
 * storage budget, then the record with its wire summary.
 */

import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";

import type { classifyAttachmentFile } from "./attachment-classify.js";
import type { storeDurableCopy } from "./attachment-durable-store.js";
import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError,
  formatAttachmentBytes
} from "./attachment-limits.js";
import type {
  AttachmentOrigin,
  AttachmentRecord,
  AttachmentReference
} from "./attachment-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

type DurableCopy = Awaited<ReturnType<typeof storeDurableCopy>>;

/** Count a new copy against the session's stored bytes, removing it when it does not fit. */
export async function reserveSessionBytes(
  storedBytes: Map<string, number>,
  durable: DurableCopy
): Promise<void> {
  if (!storedBytes.has(durable.sourceHash)) {
    const total = [...storedBytes.values()].reduce((sum, bytes) => sum + bytes, durable.bytes);
    if (total > ATTACHMENT_LIMITS.maxSessionStoredBytes) {
      if (!durable.reused)
        await unlink(durable.storedPath).catch((error: unknown) => {
          noteSuppressedError("attachment-admission.admitPathSerialized", error, "best-effort");
          return undefined;
        });
      throw new AttachmentAdmissionError(
        "attachment_session_budget",
        `This chat already stores ${formatAttachmentBytes(total - durable.bytes)} of attachments — the limit is ${formatAttachmentBytes(ATTACHMENT_LIMITS.maxSessionStoredBytes)}.`
      );
    }
    storedBytes.set(durable.sourceHash, durable.bytes);
  }
}

export function newAttachmentRecord(input: {
  sessionId: string;
  sourcePath: string;
  label: string;
  origin: AttachmentOrigin;
  pending: boolean;
  classification: Awaited<ReturnType<typeof classifyAttachmentFile>>;
  durable: DurableCopy;
  reference?: AttachmentReference;
}): AttachmentRecord {
  const { sessionId, sourcePath, label, origin, pending, classification, durable, reference } =
    input;
  return {
    summary: {
      id: `att-${randomUUID()}`,
      kind: classification.kind,
      mediaClass: classification.mediaClass,
      mediaType: classification.mediaType,
      label,
      originalPath: durable.storedPath,
      bytes: durable.bytes,
      sourceHash: durable.sourceHash,
      status: "ready",
      ...(reference ? { reference } : {})
    },
    sessionId,
    origin,
    pending,
    createdFile: !durable.reused,
    ...(origin === "path" ? { clientPath: sourcePath } : {})
  };
}
