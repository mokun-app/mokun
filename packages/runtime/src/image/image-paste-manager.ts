/**
 * Image clipboard integration — paste detection.
 */

import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** An image attachment created from clipboard paste. */
export interface ClipboardImageAttachment {
  id: string;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: number;
}

/** Result of a clipboard paste operation. */
export interface PasteResult {
  success: boolean;
  attachment?: ClipboardImageAttachment;
  error?: string;
}

// ---------------------------------------------------------------------------
// ImagePasteManager — handles clipboard image detection and storage
// ---------------------------------------------------------------------------

export class ImagePasteManager {
  private readonly workspaceRoot: string | undefined;
  private resolvedTempDir: string | undefined;
  private readonly maxAttachments = 10; // Max images per session

  constructor(workspaceRoot?: string) {
    this.workspaceRoot = workspaceRoot;
  }

  /** Opened on first use: a refused `.mokun` fails the paste, never the constructor. */
  private get tempDir(): string {
    if (this.resolvedTempDir) return this.resolvedTempDir;
    if (this.workspaceRoot) {
      this.resolvedTempDir = openHarnessOwnedDirSync(this.workspaceRoot, ".mokun/temp-images");
    } else {
      const dir = path.join(os.tmpdir(), "mokun-temp-images");
      mkdirSync(dir, { recursive: true });
      this.resolvedTempDir = dir;
    }
    return this.resolvedTempDir;
  }

  /**
   * Handle a base64-encoded image paste.
   */
  handlePaste(base64Data: string, mimeType?: string): PasteResult {
    try {
      const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, "");
      if (!cleanBase64 || cleanBase64.length < 100) {
        return { success: false, error: "Invalid or empty image data" };
      }

      const ext = this.extensionFromMimeType(mimeType ?? "image/png");
      const fileName = `paste-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      const filePath = path.join(this.tempDir, fileName);

      writeFileSync(filePath, cleanBase64, "base64");
      const stats = statSync(filePath);
      this.enforceMaxAttachments();

      const attachment: ClipboardImageAttachment = {
        id: `img_${randomUUID()}`,
        filePath,
        fileName,
        sizeBytes: stats.size,
        mimeType: mimeType ?? "image/png",
        createdAt: Date.now()
      };

      return { success: true, attachment };
    } catch (error) {
      const msg = unknownErrorMessage(error, "Unknown paste error");
      return { success: false, error: `Paste failed: ${msg}` };
    }
  }

  /**
   * Handle a file path paste (from drag-and-drop or file picker).
   */
  async handleFilePaste(sourcePath: string): Promise<PasteResult> {
    try {
      const { existsSync } = await import("node:fs");
      const { stat, copyFile } = await import("node:fs/promises");

      if (!existsSync(sourcePath)) {
        return { success: false, error: `File not found: ${sourcePath}` };
      }

      const stats = await stat(sourcePath);
      if (!stats.isFile()) {
        return { success: false, error: "Selected item is not a file" };
      }

      const maxSize = 20 * 1024 * 1024;
      if (stats.size > maxSize) {
        return {
          success: false,
          error: `File too large (${(stats.size / 1024 / 1024).toFixed(1)}MB, max 20MB)`
        };
      }

      const ext = path.extname(sourcePath).toLowerCase();
      const mimeType = this.mimeTypeFromExtension(ext);
      if (!mimeType) {
        return { success: false, error: `Unsupported image format: ${ext}` };
      }

      const fileName = `drop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      const destPath = path.join(this.tempDir, fileName);
      await copyFile(sourcePath, destPath);
      this.enforceMaxAttachments();

      const attachment: ClipboardImageAttachment = {
        id: `img_${randomUUID()}`,
        filePath: destPath,
        fileName,
        sizeBytes: stats.size,
        mimeType,
        createdAt: Date.now()
      };

      return { success: true, attachment };
    } catch (error) {
      const msg = unknownErrorMessage(error, "Unknown file paste error");
      return { success: false, error: `File paste failed: ${msg}` };
    }
  }

  /**
   * Enforce the per-session attachment cap by deleting the oldest temp images
   * once the directory exceeds `maxAttachments`. Keeps the temp dir bounded
   * without requiring an external cleanup caller. Best-effort and synchronous.
   */
  private enforceMaxAttachments(): void {
    try {
      const files = readdirSync(this.tempDir)
        .map((name) => {
          const full = path.join(this.tempDir, name);
          try {
            const stats = statSync(full);
            return stats.isFile() ? { full, mtime: stats.mtimeMs } : null;
          } catch (error) {
            noteSuppressedError("image-paste-manager.enforceMaxAttachments", error, "probe");
            return null;
          }
        })
        .filter((f): f is { full: string; mtime: number } => f !== null);
      if (files.length <= this.maxAttachments) return;
      files.sort((a, b) => b.mtime - a.mtime); // newest first
      for (const { full } of files.slice(this.maxAttachments)) {
        try {
          unlinkSync(full);
        } catch (error) {
          noteSuppressedError("image-paste-manager.enforceMaxAttachments#1", error);
        }
      }
    } catch (error) {
      noteSuppressedError("image-paste-manager.enforceMaxAttachments#2", error);
    }
  }

  /**
   * Clean up old attachments (older than TTL).
   */
  async cleanup(ttlMs: number): Promise<number> {
    try {
      const { readdir, stat, unlink } = await import("node:fs/promises");
      let deletedCount = 0;

      const entries = await readdir(this.tempDir);
      for (const entry of entries) {
        const filePath = path.join(this.tempDir, entry);
        const stats = await stat(filePath);
        if (stats.isFile() && Date.now() - stats.mtimeMs > ttlMs) {
          await unlink(filePath);
          deletedCount++;
        }
      }

      return deletedCount;
    } catch (error) {
      noteSuppressedError("image-paste-manager.cleanup", error, "best-effort");
      return 0;
    }
  }

  /**
   * Get all current attachments.
   */
  async getAttachments(): Promise<ClipboardImageAttachment[]> {
    try {
      const { readdir, stat } = await import("node:fs/promises");
      const entries = await readdir(this.tempDir);
      const attachments: ClipboardImageAttachment[] = [];

      for (const entry of entries) {
        const filePath = path.join(this.tempDir, entry);
        const stats = await stat(filePath);
        if (stats.isFile()) {
          attachments.push({
            id: `img_${stats.mtimeMs}`,
            filePath,
            fileName: entry,
            sizeBytes: stats.size,
            mimeType: this.mimeTypeFromExtension(path.extname(entry)) ?? "application/octet-stream",
            createdAt: stats.mtimeMs
          });
        }
      }

      return attachments.sort((a, b) => b.createdAt - a.createdAt);
    } catch (error) {
      noteSuppressedError("image-paste-manager.getAttachments", error, "probe");
      return [];
    }
  }

  /**
   * Remove an attachment by ID.
   */
  async removeAttachment(id: string): Promise<boolean> {
    try {
      const { unlink, readdir } = await import("node:fs/promises");
      const entries = await readdir(this.tempDir);
      for (const entry of entries) {
        if (entry.includes(id.split("_")[1] ?? "")) {
          await unlink(path.join(this.tempDir, entry));
          return true;
        }
      }
      return false;
    } catch (error) {
      noteSuppressedError("image-paste-manager.removeAttachment", error, "best-effort");
      return false;
    }
  }

  private extensionFromMimeType(mimeType: string): string {
    const map: Record<string, string> = {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/jpg": ".jpg",
      "image/webp": ".webp",
      "image/gif": ".gif",
      "image/bmp": ".bmp"
    };
    return map[mimeType] ?? ".png";
  }

  private mimeTypeFromExtension(ext: string): string | undefined {
    const map: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".bmp": "image/bmp"
    };
    return map[ext.toLowerCase()];
  }
}
