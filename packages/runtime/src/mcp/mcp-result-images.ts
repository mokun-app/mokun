/**
 * Images in an MCP result: an `image` block, an embedded `resource` with a
 * `blob`, and a `resource_link` / embedded resource that names an http(s) image.
 * Each is written into the chat's images folder (`tools/chat-generated-images.ts`)
 * and attached through the shared vision marker (`tools/tool-result-vision.ts`):
 * the rail shows it, and the injection plane hands it to a model that can look. The model text names path, type and size —
 * never the bytes, which would break the prompt prefix.
 *
 * A URL comes from untrusted tool output: it is fetched through `safeFetch`
 * (public addresses only, every redirect hop re-checked), and only at once,
 * because provider URLs expire.
 */

import { Readable } from "node:stream";

import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError,
  formatAttachmentBytes
} from "../attachments/attachment-limits.js";
import { decodeInlineAttachmentPayload } from "../attachments/attachment-inline.js";
import type { ImageAttachment } from "../image/types.js";
import { writeChatGeneratedImage } from "../tools/chat-generated-images.js";
import { readImageInfo } from "../tools/document/image-size.js";
import { currentHopAdmission, toolCallTimeoutSignal } from "../utils/tool-call-context.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import { safeFetch } from "../tools/web/web-search-ssrf.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, startLearnedDeadline } from "../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type { McpContentBlock } from "../utils/mcp-content-envelope.js";

/**
 * Prior for fetching one image URL before this machine has samples.
 * @provenance prior
 */
const IMAGE_DOWNLOAD_PRIOR_MS = 30_000;

/** Raster types the vision path and the rail read. */
const RASTER_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp"
};

/** What the model reads for each image-bearing block, plus the files to show. */
export interface McpImageOutcome {
  lines: Map<McpContentBlock, string>;
  attachments: ImageAttachment[];
}

export type McpImageDeps = ToolImageDeps;

interface ImageSource {
  mimeType: string;
  data?: string;
  uri?: string;
}

function mimeOf(value: unknown): string {
  return typeof value === "string" ? value.split(";")[0]!.trim().toLowerCase() : "";
}

/** The image-bearing part of a block, or null when the block carries no image. */
function imageSourceOf(block: McpContentBlock): ImageSource | null {
  if (block.type === "image") {
    const data = typeof block.data === "string" ? block.data : "";
    return { mimeType: mimeOf(block.mimeType) || "image/png", data };
  }
  const embedded =
    block.type === "resource" && block.resource && typeof block.resource === "object"
      ? (block.resource as Record<string, unknown>)
      : undefined;
  if (block.type !== "resource" && block.type !== "resource_link") return null;
  const record = embedded ?? block;
  const mimeType = mimeOf(record.mimeType);
  if (!mimeType.startsWith("image/")) return null;
  if (typeof record.blob === "string") return { mimeType, data: record.blob };
  const uri = typeof record.uri === "string" ? record.uri.trim() : "";
  return /^https?:\/\//i.test(uri) && record.text === undefined ? { mimeType, uri } : null;
}

async function downloadImage(uri: string): Promise<Buffer> {
  const learned = startLearnedDeadline({
    key: opClass("fetch", "mcp-image"),
    ...failOpenBounds(IMAGE_DOWNLOAD_PRIOR_MS)
  });
  try {
    const { response } = await safeFetch(
      uri,
      { signal: toolCallTimeoutSignal(learned.deadline.ms) },
      currentHopAdmission()
    );
    if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
    const limit = ATTACHMENT_LIMITS.maxInlineBytes;
    const declared = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > limit) {
      await response.body?.cancel().catch((error: unknown) => {
        noteSuppressedError("mcp-result-images.downloadImage", error, "probe");
      });
      throw new Error(`larger than ${formatAttachmentBytes(limit)}`);
    }
    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of Readable.fromWeb(response.body as never)) {
      const part = Buffer.from(chunk as Uint8Array);
      received += part.length;
      if (received > limit) throw new Error(`larger than ${formatAttachmentBytes(limit)}`);
      chunks.push(part);
    }
    learned.settle("ok");
    return Buffer.concat(chunks);
  } catch (error) {
    learned.settle("error");
    throw error;
  }
}

function describeSaved(
  filePath: string,
  mimeType: string,
  bytes: number,
  size: { width: number; height: number } | null
): string {
  const dims = size ? `, ${size.width}x${size.height} px` : "";
  return `[Image saved: ${mimeType}${dims}, ${formatAttachmentBytes(bytes)}; path: ${filePath}]`;
}

async function bytesOf(source: ImageSource): Promise<Buffer> {
  return source.data !== undefined
    ? decodeInlineAttachmentPayload(source.data)
    : await downloadImage(source.uri!);
}

/** The line for one image source; pushes its vision attachment. */
async function saveImage(
  source: ImageSource,
  deps: McpImageDeps,
  attachments: ImageAttachment[]
): Promise<string> {
  const label = source.uri ? `Image link ${source.uri}` : "Image";
  const isSvg = source.mimeType === "image/svg+xml";
  const extension = isSvg ? "svg" : RASTER_EXTENSIONS[source.mimeType];
  if (!extension) {
    return `[${label} not saved: ${source.mimeType} is not a type Mokun stores as an image.]`;
  }
  let bytes: Buffer;
  try {
    bytes = await bytesOf(source);
  } catch (error) {
    const reason =
      error instanceof AttachmentAdmissionError ? error.message : unknownErrorMessage(error);
    return source.uri
      ? `[Image link: ${source.uri} — the download failed (${reason}); the image was not saved.]`
      : `[${label} not saved: ${reason}]`;
  }
  // The bytes, not the declared type, name the file: a server may label a JPEG as PNG.
  const info = isSvg ? null : readImageInfo(bytes);
  if (!isSvg && !info) {
    return `[${label} not saved: the content is not a ${source.mimeType} image.]`;
  }
  const filePath = await writeChatGeneratedImage(deps.sessionId, bytes, info?.type ?? extension);
  const line = describeSaved(filePath, source.mimeType, bytes.length, info);
  if (isSvg) return `${line} SVG is kept as a file only.`;
  // Attached even for a model that cannot look: the marker is the rail's picture, and the
  // injection plane drops it for text-only serving.
  if (!deps.sessionId || !deps.attachImageFromPath) return line;
  try {
    attachments.push(await deps.attachImageFromPath(deps.sessionId, filePath));
  } catch (error) {
    noteSuppressedError("mcp-result-images.saveImage", error, "best-effort");
  }
  return line;
}

/** Save every image-bearing block of a result; blocks without an image are left to the text formatter. */
export async function saveMcpResultImages(
  content: McpContentBlock[],
  deps: McpImageDeps
): Promise<McpImageOutcome> {
  const outcome: McpImageOutcome = { lines: new Map(), attachments: [] };
  for (const block of content) {
    const source = imageSourceOf(block);
    if (!source) continue;
    if (block.type === "image" && !source.data) {
      outcome.lines.set(block, "[Image block without data: nothing to save.]");
      continue;
    }
    try {
      outcome.lines.set(block, await saveImage(source, deps, outcome.attachments));
    } catch (error) {
      noteSuppressedError("mcp-result-images.save", error, "best-effort");
      outcome.lines.set(block, `[Image not saved: ${unknownErrorMessage(error)}]`);
    }
  }
  return outcome;
}
