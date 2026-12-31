/**
 * Sends each chat image to Anthropic once. A request body carries the whole
 * history, so an inline image goes over the wire again with every call; as a
 * file it is a short reference. The files sit in the user's own Anthropic
 * workspace, expire on their own and are deleted with the chat.
 *
 * An image keeps the form it was first sent in: a reference swapped for inline
 * bytes, or the reverse, could change the cached prompt.
 */

import { createHash } from "node:crypto";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import type { AnthropicContentImage, AnthropicRequest } from "./anthropic-content-wire.js";
import { AnthropicImageStore, releaseStoredChatImages } from "./anthropic-image-store.js";
import { getProviderDiagnostics } from "./openai-error-mapping.js";

/** Base64 chars from which an upload pays for its own round trip. @provenance design */
const MIN_UPLOAD_CHARS = 100_000;

/** The backstop for a chat deleted while its key is gone; the API allows 1 hour to 90 days. @provenance design */
const EXPIRES_IN_SECONDS = 30 * 24 * 60 * 60;

/** A file this close to its end is not used any more: a run must not lose it halfway. @provenance design */
const EXPIRY_MARGIN_MS = 60 * 60_000;

/** Uploads at the same time, for a chat that brings many images at once. @provenance design */
const PARALLEL_UPLOADS = 4;

export interface MultipartBody {
  contentType: string;
  body: Buffer;
}

/** One call to the Files API, made with the gateway's own address, key and retry. */
export type FilesRequest = (
  method: "POST" | "DELETE",
  path: string,
  form?: MultipartBody,
  signal?: AbortSignal
) => Promise<Record<string, unknown>>;

/** Who sends the request. Only a chat's own turn uploads; everything else reuses what is there. */
export interface ImageSender {
  sessionId?: string | undefined;
  mayUpload: boolean;
}

const liveByAccount = new Map<string, AnthropicImageFiles>();

export class AnthropicImageFiles {
  private readonly store: AnthropicImageStore;
  private readonly inline = new Set<string>();
  private swept = false;

  constructor(
    apiKey: string,
    private readonly send: FilesRequest
  ) {
    const account = createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
    this.store = new AnthropicImageStore(account);
    liveByAccount.set(account, this);
  }

  /** Replaces the inline images of `body` by file references, uploading new ones. Never throws. */
  async reference(
    body: AnthropicRequest,
    sender: ImageSender,
    signal?: AbortSignal
  ): Promise<void> {
    if (!this.swept) {
      this.swept = true;
      void this.deleteReleased();
    }
    const images = inlineImages(body);
    for (let i = 0; i < images.length; i += PARALLEL_UPLOADS) {
      await Promise.all(
        images
          .slice(i, i + PARALLEL_UPLOADS)
          .map((image) => this.referenceOne(image, sender, signal))
      );
    }
  }

  private async referenceOne(
    image: InlineImage,
    sender: ImageSender,
    signal: AbortSignal | undefined
  ): Promise<void> {
    const hash = createHash("sha256").update(image.source.data).digest("hex");
    if (this.inline.has(hash)) return;
    try {
      const known = this.store.find(hash, sender.sessionId);
      const usable = known && known.expiresAt - Date.now() > EXPIRY_MARGIN_MS ? known : undefined;
      const mayUpload = sender.mayUpload && sender.sessionId !== undefined;
      const stored =
        usable ?? (mayUpload ? { hash, ...(await this.upload(image.source, signal)) } : undefined);
      if (!stored) return;
      if (sender.sessionId && sender.mayUpload) this.store.hold(sender.sessionId, stored);
      image.block.source = { type: "file", file_id: stored.fileId };
    } catch (error) {
      if (signal?.aborted) return;
      this.inline.add(hash);
      logRuntimeEvent("provider", `anthropic image stays inline: ${unknownErrorMessage(error)}`);
    }
  }

  private async upload(
    source: InlineSource,
    signal: AbortSignal | undefined
  ): Promise<{ fileId: string; expiresAt: number }> {
    const reply = await this.send("POST", "/v1/files", imageForm(source), signal);
    if (typeof reply.id !== "string") throw new Error("The upload answered without a file id");
    const stated = typeof reply.expires_at === "string" ? Date.parse(reply.expires_at) : Number.NaN;
    return {
      fileId: reply.id,
      expiresAt: Number.isFinite(stated) ? stated : Date.now() + EXPIRES_IN_SECONDS * 1000
    };
  }

  /** True when Anthropic refused the request over a file that is gone: send it again. */
  forgetMissing(error: unknown, body: AnthropicRequest): boolean {
    const status = getProviderDiagnostics(error)?.status;
    if (status !== 400 && status !== 404) return false;
    const text = unknownErrorMessage(error);
    const missing = referencedFiles(body).filter((fileId) => text.includes(fileId));
    for (const fileId of missing) this.store.forget(fileId);
    return missing.length > 0;
  }

  async deleteReleased(): Promise<void> {
    try {
      for (const { fileId, expiresAt } of this.store.orphans()) {
        if (expiresAt > Date.now()) await this.removeFile(fileId);
        this.store.settle(fileId);
      }
    } catch (error) {
      noteSuppressedError("anthropic-image-files.deleteReleased", error, "best-effort");
    }
  }

  private async removeFile(fileId: string): Promise<void> {
    try {
      await this.send("DELETE", `/v1/files/${encodeURIComponent(fileId)}`);
    } catch (error) {
      if (getProviderDiagnostics(error)?.status !== 404) throw error;
    }
  }
}

/** The chat was deleted: so are its images at Anthropic, now or when that account is next used. */
export function deleteChatImagesAtAnthropic(sessionId: string): void {
  if (!releaseStoredChatImages(sessionId)) return;
  for (const files of liveByAccount.values()) void files.deleteReleased();
}

type InlineSource = Extract<AnthropicContentImage["source"], { type: "base64" }>;

interface InlineImage {
  block: AnthropicContentImage;
  source: InlineSource;
}

function imageBlocks(body: AnthropicRequest): AnthropicContentImage[] {
  return body.messages.flatMap(({ content }) =>
    Array.isArray(content) ? content.filter((block) => block.type === "image") : []
  );
}

function inlineImages(body: AnthropicRequest): InlineImage[] {
  return imageBlocks(body).flatMap((block) =>
    block.source.type === "base64" && block.source.data.length >= MIN_UPLOAD_CHARS
      ? [{ block, source: block.source }]
      : []
  );
}

function referencedFiles(body: AnthropicRequest): string[] {
  return imageBlocks(body).flatMap(({ source }) =>
    source.type === "file" ? [source.file_id] : []
  );
}

/** `multipart/form-data` of one image. The name says nothing about the user's file. */
function imageForm(source: InlineSource): MultipartBody {
  const bytes = Buffer.from(source.data, "base64");
  const boundary = `mokun-${createHash("sha256").update(bytes).digest("hex")}`;
  const extension = source.media_type.split("/")[1] ?? "png";
  const head =
    `--${boundary}\r\nContent-Disposition: form-data; name="expires_in_seconds"\r\n\r\n` +
    `${EXPIRES_IN_SECONDS}\r\n--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="image.${extension}"\r\n` +
    `Content-Type: ${source.media_type}\r\n\r\n`;
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)])
  };
}
