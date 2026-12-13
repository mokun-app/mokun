import { rm, stat, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { ImageIngestionService } from "../image/image-ingestion-service.js";
import type { ImageAttachment } from "../image/types.js";
import { ImagePasteManager } from "./image-paste-manager.js";
import { clipboardImageWriters } from "./clipboard-image-writers.js";
import { unknownErrorMessage, noteSuppressedError } from "./unknown-error.js";

/** A scratch file that outlives its attachment is clutter, not a failure for the caller. */
function discardTempFile(file: string): Promise<void> {
  return rm(file, { force: true }).catch((error: unknown) => {
    noteSuppressedError("media-service.discardTempFile", error, "best-effort");
  });
}

/**
 * Pixel lanes. User attachments are admitted (and bounded) by the
 * AttachmentRegistry, which releases them after the run. Tool-attached images
 * (workspace_read vision, browser screenshots, document page previews) are only
 * resolved within the run that produced them, so their lane is a capped LRU:
 * a long verify loop can never exhaust the user's attachment budget.
 */
export type MediaLane = "user" | "tool";
export const MAX_TOOL_LANE_IMAGES_PER_SESSION = 48; // @provenance cap

export class MediaService {
  private imageIngestion: ImageIngestionService;
  private imagePasteManager: ImagePasteManager;
  private attachmentIndex = new Map<string, ImageAttachment>();
  /** Tool-lane ids per session in admission order (oldest first). */
  private toolLaneOrder = new Map<string, string[]>();
  private admissionQueue: Promise<void> = Promise.resolve();
  private sessionGenerations = new Map<string, number>();
  private tempRootDir: string;

  constructor(configDir: string, workspaceRoot: string) {
    this.tempRootDir = path.join(configDir, "image-attachments");
    // Ensure the temp directory exists
    if (!existsSync(this.tempRootDir)) {
      mkdir(this.tempRootDir, { recursive: true }).catch((error: unknown) => {
        noteSuppressedError("media-service.constructor", error, "best-effort");
      });
    }
    this.imageIngestion = new ImageIngestionService({
      tempRootDir: this.tempRootDir
    });
    this.imagePasteManager = new ImagePasteManager(workspaceRoot);
  }

  async attachImageFromPath(
    sessionId: string,
    sourcePath: string,
    lane: MediaLane = "tool"
  ): Promise<ImageAttachment> {
    const generation = this.sessionGenerations.get(sessionId) ?? 0;
    const operation = this.admissionQueue.then(() =>
      this.attachImageFromPathSerialized(sessionId, sourcePath, generation, lane)
    );
    this.admissionQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  private async attachImageFromPathSerialized(
    sessionId: string,
    sourcePath: string,
    generation: number,
    lane: MediaLane
  ): Promise<ImageAttachment> {
    if (generation !== (this.sessionGenerations.get(sessionId) ?? 0)) {
      throw new Error("Attachment session changed before the image could be admitted.");
    }
    const ingested = await this.imageIngestion.ingestFromPath(sessionId, sourcePath);
    if (!ingested.attachment) {
      const reason = ingested.issues[0]?.message ?? "Image ingestion failed";
      throw new Error(reason);
    }
    if (generation !== (this.sessionGenerations.get(sessionId) ?? 0)) {
      await discardTempFile(ingested.attachment.tempPath);
      throw new Error("Attachment session changed while the image was being processed.");
    }
    this.attachmentIndex.set(ingested.attachment.id, ingested.attachment);
    if (lane === "tool") await this.admitToToolLane(sessionId, ingested.attachment.id);
    return ingested.attachment;
  }

  private async admitToToolLane(sessionId: string, id: string): Promise<void> {
    const order = this.toolLaneOrder.get(sessionId) ?? [];
    order.push(id);
    this.toolLaneOrder.set(sessionId, order);
    while (order.length > MAX_TOOL_LANE_IMAGES_PER_SESSION) {
      const evicted = order.shift();
      if (evicted) await this.detachImageById(evicted);
    }
  }

  /** Reads the clipboard image through the platform commands; undefined when none holds one. */
  private async attachPlatformClipboardImage(
    sessionId: string
  ): Promise<ImageAttachment | undefined> {
    const tmpImagePath = path.join(os.tmpdir(), `mokun-clip-${randomUUID()}.png`);
    try {
      for (const writer of clipboardImageWriters(process.platform)) {
        try {
          if (!(await writer.write(tmpImagePath))) continue;
          const pngStat = await stat(tmpImagePath);
          if (pngStat.isFile() && pngStat.size > 0) {
            return await this.attachImageFromPath(sessionId, tmpImagePath);
          }
        } catch (error) {
          if (writer.isFatal?.(error)) {
            throw new Error(`Failed to read image from clipboard: ${unknownErrorMessage(error)}`);
          }
          noteSuppressedError(writer.site, error, "probe");
        }
      }
      return undefined;
    } finally {
      await discardTempFile(tmpImagePath);
    }
  }

  async attachImageFromClipboard(sessionId: string): Promise<ImageAttachment> {
    const platformAttachment = await this.attachPlatformClipboardImage(sessionId);
    const imageReadSuccess = platformAttachment !== undefined;

    const clipboardModule = await import("clipboardy");
    const clipboardText = (await clipboardModule.default.read()).trim();
    if (!clipboardText && !imageReadSuccess) {
      throw new Error(`No image found in clipboard.`);
    }

    if (clipboardText) {
      let sourcePath = clipboardText.replace(/\\(.)/g, "$1");
      if (
        (sourcePath.startsWith("'") && sourcePath.endsWith("'")) ||
        (sourcePath.startsWith('"') && sourcePath.endsWith('"'))
      ) {
        sourcePath = sourcePath.slice(1, -1);
      }

      if (clipboardText.startsWith("data:image/")) {
        const match = clipboardText.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
        if (match && match[2]) {
          const mimeType = match[1] ?? "image/png";
          const base64Data = match[2];
          const pasted = this.imagePasteManager.handlePaste(base64Data, mimeType);
          if (pasted.success && pasted.attachment) {
            sourcePath = pasted.attachment.filePath;
          }
        }
      } else {
        const filePasted = await this.imagePasteManager.handleFilePaste(sourcePath);
        if (filePasted.success && filePasted.attachment) {
          sourcePath = filePasted.attachment.filePath;
        }
      }

      try {
        const fstat = await stat(sourcePath);
        if (fstat.isFile()) {
          return this.attachImageFromPath(sessionId, sourcePath);
        }
      } catch (error) {
        noteSuppressedError("media-service.attachImageFromClipboard#4", error, "probe");
      }
    }

    if (platformAttachment) {
      return platformAttachment;
    }

    if (imageReadSuccess) {
      throw new Error("Image clipboard read succeeded but attachment registration failed.");
    }

    throw new Error("No image found in clipboard or invalid path.");
  }

  async detachImageById(id: string): Promise<void> {
    const attachment = this.attachmentIndex.get(id);
    this.attachmentIndex.delete(id);
    if (!attachment) return;
    const order = this.toolLaneOrder.get(attachment.sessionId);
    const index = order?.indexOf(id) ?? -1;
    if (order && index >= 0) order.splice(index, 1);
    await discardTempFile(attachment.tempPath);
  }

  /**
   * Resolve a list of attachment IDs back to full ImageAttachment objects.
   * Used by the IPC server to pass pending attachments to the agent when
   * the user sends a message.
   */
  resolveAttachments(ids: string[]): ImageAttachment[] {
    return ids
      .map((id) => this.attachmentIndex.get(id))
      .filter((a): a is ImageAttachment => a !== undefined);
  }

  async cleanupSession(sessionId: string): Promise<void> {
    this.sessionGenerations.set(sessionId, (this.sessionGenerations.get(sessionId) ?? 0) + 1);
    const operation = this.admissionQueue.then(async () => {
      for (const [id, attachment] of this.attachmentIndex) {
        if (attachment.sessionId !== sessionId) continue;
        this.attachmentIndex.delete(id);
      }
      this.toolLaneOrder.delete(sessionId);
      await this.imageIngestion.cleanupSession(sessionId);
    });
    this.admissionQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }
}
