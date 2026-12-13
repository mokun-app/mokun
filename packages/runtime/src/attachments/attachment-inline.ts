/**
 * Inline (base64) attachment payloads — the one decoder for remote clients
 * (iOS companion) and webview clients without a shared filesystem path.
 *
 * The payload is decoded into a private temp directory, handed to `admit`
 * (which makes the durable copy), and the temp directory is removed only
 * after admission settled — `return await` inside the try is load-bearing:
 * without it `finally` deletes the file before the queued admission reads it.
 */

import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError,
  formatAttachmentBytes
} from "./attachment-limits.js";
import { makeHostStagingDir } from "../platform/host-staging.js";

const DATA_URL_PREFIX = /^data:[^;,]*(?:;[^,]*)?,/;

export function decodeInlineAttachmentPayload(data: string): Buffer {
  const raw = data.replace(DATA_URL_PREFIX, "").replace(/\s+/g, "");
  // Reject before allocating: base64 decodes to ~3/4 of its length.
  if (Math.floor((raw.length * 3) / 4) > ATTACHMENT_LIMITS.maxInlineBytes + 3) {
    throw new AttachmentAdmissionError(
      "attachment_inline_too_large",
      `Inline attachments are limited to ${formatAttachmentBytes(ATTACHMENT_LIMITS.maxInlineBytes)}.`
    );
  }
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length === 0) {
    throw new AttachmentAdmissionError("attachment_empty", "The attachment payload is empty.");
  }
  if (bytes.length > ATTACHMENT_LIMITS.maxInlineBytes) {
    throw new AttachmentAdmissionError(
      "attachment_inline_too_large",
      `The attachment is ${formatAttachmentBytes(bytes.length)} — inline attachments are limited to ${formatAttachmentBytes(ATTACHMENT_LIMITS.maxInlineBytes)}.`
    );
  }
  return bytes;
}

export async function withDecodedInlinePayload<T>(
  data: string,
  safeFilename: string,
  admit: (tempPath: string) => Promise<T>
): Promise<T> {
  const bytes = decodeInlineAttachmentPayload(data);
  const directory = await makeHostStagingDir("mokun-inline-");
  try {
    const tempPath = path.join(directory, safeFilename);
    await writeFile(tempPath, bytes, { mode: 0o600 });
    return await admit(tempPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
