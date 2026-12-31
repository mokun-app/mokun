import { createRequire } from "node:module";
import type { Stats } from "node:fs";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { imageSize as ImageSize } from "image-size";

import type { ImageAttachment, ImageValidationIssue } from "./types.js";
import { execFileLearned } from "../platform/learned-exec.js";
import { failOpenBounds } from "../utils/deadline.js";
import { loadOnce } from "../utils/load-once.js";
import { opClass, type LearnedDeadlineSpec } from "../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

const requireOwn = createRequire(import.meta.url);
const imageSize = loadOnce(() => requireOwn("image-size") as { imageSize: typeof ImageSize });

/** Both `sips` runs fall back to the original image on a miss; the prior is each former fixed deadline. */
function sipsDeadline(operation: string, priorMs: number): LearnedDeadlineSpec {
  return { key: opClass("image", operation), ...failOpenBounds(priorMs) };
}
const SIPS_CONVERT_DEADLINE = sipsDeadline("sips-convert", 30_000);
const SIPS_RESIZE_DEADLINE = sipsDeadline("sips-resize", 20_000);

/** Formats vision providers accept natively (no convert). */
const NATIVE_MIME_BY_EXTENSION = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
} as const;

type NativeExt = keyof typeof NATIVE_MIME_BY_EXTENSION;

/**
 * Phone/camera/legacy formats — convert via macOS `sips` to a vision-native
 * type before ingest. HEIC is the main gap (iPhone default); BMP/GIF/TIFF
 * round out attach coverage.
 */
const CONVERTIBLE_TO_JPEG = new Set([".heic", ".heif", ".avif"]);
const CONVERTIBLE_TO_PNG = new Set([".bmp", ".gif", ".tif", ".tiff"]);

export const ATTACHABLE_IMAGE_EXTENSIONS = new Set([
  ...Object.keys(NATIVE_MIME_BY_EXTENSION),
  ...CONVERTIBLE_TO_JPEG,
  ...CONVERTIBLE_TO_PNG
]);
export const MAX_IMAGE_SOURCE_BYTES = 64 * 1024 * 1024; // @provenance cap

/**
 * Long-edge cap applied at ingestion. Local vision models never need 20MP
 * photos: llama.cpp encodes the image mtmd chunk during a completely silent
 * prefill, and a full-resolution camera photo takes minutes there — longer
 * than the 120s provider stall timeout, so the request aborts and the model
 * answers blind. 3000px is also the longest edge Anthropic accepts once a
 * request holds many images; it keeps screenshot text legible while cutting a
 * 16MB/5400px photo to well under 1MB and a few thousand image tokens.
 * @provenance external
 */
const VISION_MAX_LONG_EDGE = 3000;

export interface ImageIngestionOptions {
  tempRootDir: string;
}

export class ImageIngestionService {
  constructor(private readonly options: ImageIngestionOptions) {}

  async ingestFromPath(
    sessionId: string,
    sourcePath: string
  ): Promise<{
    attachment?: ImageAttachment;
    issues: ImageValidationIssue[];
  }> {
    const issues: ImageValidationIssue[] = [];

    let sourceStats;
    try {
      sourceStats = await stat(sourcePath);
    } catch {
      issues.push(fileNotFoundIssue(sourcePath));
      return { issues };
    }
    const sourceExt = path.extname(sourcePath).toLowerCase();
    const problem = imageSourceProblem(sourceStats, sourceExt);
    if (problem) {
      issues.push(problem);
      return { issues };
    }

    const imageId = randomUUID();
    const sessionDir = path.join(this.options.tempRootDir, sessionId);
    await mkdir(sessionDir, { recursive: true });

    let workingPath = path.join(sessionDir, `${imageId}${sourceExt}`);
    let extension: NativeExt = ".png";
    let mimeType: (typeof NATIVE_MIME_BY_EXTENSION)[NativeExt] = "image/png";

    try {
      if (sourceExt in NATIVE_MIME_BY_EXTENSION) {
        extension = sourceExt as NativeExt;
        mimeType = NATIVE_MIME_BY_EXTENSION[extension];
        await copyFile(sourcePath, workingPath);
      } else {
        const converted = await this.convertToVisionNative(
          sourcePath,
          sessionDir,
          imageId,
          sourceExt
        );
        if (!converted) {
          await rm(workingPath, { force: true }).catch((error: unknown) => {
            noteSuppressedError("image-ingestion-service.ingestFromPath", error, "best-effort");
          });
          issues.push(conversionFailedIssue(sourceExt));
          return { issues };
        }
        workingPath = converted.path;
        extension = converted.extension;
        mimeType = converted.mimeType;
      }
    } catch (err) {
      issues.push(preparationFailedIssue(err));
      return { issues };
    }

    const inspected = await inspectWorkingImage(workingPath, mimeType, sourceStats.size);
    if ("issue" in inspected) {
      issues.push(inspected.issue);
      return { issues };
    }

    const final = await this.fitToVisionSize(workingPath, inspected.width, inspected.height);

    const attachment = attachmentFor({
      id: imageId,
      sessionId,
      sourcePath,
      tempPath: workingPath,
      mimeType,
      extension,
      size: final
    });

    return { attachment, issues };
  }

  private async fitToVisionSize(
    workingPath: string,
    width: number,
    height: number
  ): Promise<{ width: number; height: number; sizeBytes: number }> {
    const originalSizeBytes = (await stat(workingPath)).size;
    const downscaled = await this.maybeDownscale(workingPath, width, height);
    return downscaled ?? { width, height, sizeBytes: originalSizeBytes };
  }

  /**
   * Convert HEIC/BMP/GIF/TIFF → JPEG/PNG so llama.cpp / OpenAI-compatible
   * vision payloads only see formats they understand.
   */
  private async convertToVisionNative(
    sourcePath: string,
    sessionDir: string,
    imageId: string,
    sourceExt: string
  ): Promise<{
    path: string;
    extension: NativeExt;
    mimeType: (typeof NATIVE_MIME_BY_EXTENSION)[NativeExt];
  } | null> {
    if (process.platform !== "darwin") return null;

    const toJpeg = CONVERTIBLE_TO_JPEG.has(sourceExt);
    const extension: NativeExt = toJpeg ? ".jpg" : ".png";
    const mimeType = NATIVE_MIME_BY_EXTENSION[extension];
    const format = toJpeg ? "jpeg" : "png";
    const outPath = path.join(sessionDir, `${imageId}${extension}`);

    // Copy first so sips never mutates the user's original (esp. Photos library).
    const staging = path.join(sessionDir, `${imageId}.src${sourceExt}`);
    try {
      await copyFile(sourcePath, staging);
      await execFileLearned(
        "sips",
        ["-s", "format", format, staging, "--out", outPath],
        {},
        SIPS_CONVERT_DEADLINE
      );
      await stat(outPath);
      return { path: outPath, extension, mimeType };
    } catch {
      await rm(outPath, { force: true }).catch((error: unknown) => {
        noteSuppressedError(
          "image-ingestion-service.convertToVisionNative-2",
          error,
          "best-effort"
        );
      });
      return null;
    } finally {
      await rm(staging, { force: true }).catch((error: unknown) => {
        noteSuppressedError("image-ingestion-service.convertToVisionNative", error, "best-effort");
      });
    }
  }

  /**
   * Downscale the ingested copy in place when it exceeds VISION_MAX_LONG_EDGE.
   * macOS-only (sips ships with the OS); on other platforms or on any failure
   * the original copy is kept — this is a best-effort optimization, never a
   * gate. The workspace uploads/ copy is taken from the ORIGINAL file, so no
   * quality is lost for the user.
   */
  private async maybeDownscale(
    tempPath: string,
    width: number,
    height: number
  ): Promise<{ width: number; height: number; sizeBytes: number } | null> {
    if (process.platform !== "darwin") return null;
    if (Math.max(width, height) <= VISION_MAX_LONG_EDGE) return null;
    try {
      await execFileLearned(
        "sips",
        ["--resampleHeightWidthMax", String(VISION_MAX_LONG_EDGE), tempPath],
        {},
        SIPS_RESIZE_DEADLINE
      );
      const resizedBuffer = await readFile(tempPath);
      const resized = imageSize().imageSize(resizedBuffer);
      const resizedStats = await stat(tempPath);
      if (resized.width && resized.height) {
        return { width: resized.width, height: resized.height, sizeBytes: resizedStats.size };
      }
    } catch (error) {
      // keep the original copy
      noteSuppressedError("image-ingestion-service.maybeDownscale", error);
    }
    return null;
  }

  async cleanupSession(sessionId: string): Promise<void> {
    await rm(path.join(this.options.tempRootDir, sessionId), {
      recursive: true,
      force: true
    });
  }
}

function attachmentFor(input: {
  id: string;
  sessionId: string;
  sourcePath: string;
  tempPath: string;
  mimeType: ImageAttachment["mimeType"];
  extension: NativeExt;
  size: { width: number; height: number; sizeBytes: number };
}): ImageAttachment {
  const { id, sessionId, sourcePath, tempPath, mimeType, extension, size } = input;
  return {
    id,
    sessionId,
    // Keep the user's original path for UI/resume; vision bytes live in tempPath.
    originalPath: sourcePath,
    sourcePath,
    tempPath,
    mimeType,
    extension,
    sizeBytes: size.sizeBytes,
    width: size.width,
    height: size.height,
    createdAt: Date.now()
  };
}

function fileNotFoundIssue(sourcePath: string): ImageValidationIssue {
  return { code: "file_not_found", message: `Image file not found: ${sourcePath}` };
}

function preparationFailedIssue(error: unknown): ImageValidationIssue {
  return {
    code: "unsupported_format",
    message: `Failed to prepare image: ${unknownErrorMessage(error)}`,
    remediation: "Try re-attaching via the attach button"
  };
}

function conversionFailedIssue(sourceExt: string): ImageValidationIssue {
  return {
    code: "unsupported_format",
    message: `Could not convert ${sourceExt} for vision (macOS sips failed)`,
    remediation: "Re-export as PNG or JPEG, or open in Preview and export"
  };
}

/** Why a stat'ed source cannot be ingested at all, or null. */
function imageSourceProblem(sourceStats: Stats, sourceExt: string): ImageValidationIssue | null {
  if (!sourceStats.isFile()) {
    return { code: "unsupported_format", message: "Image source is not a regular file." };
  }
  if (sourceStats.size > MAX_IMAGE_SOURCE_BYTES) {
    return {
      code: "budget_size_exceeded",
      message: `Image source exceeds the ${MAX_IMAGE_SOURCE_BYTES}-byte ingestion limit.`,
      remediation: "Resize or compress the image before attaching it."
    };
  }
  if (!ATTACHABLE_IMAGE_EXTENSIONS.has(sourceExt)) {
    return {
      code: "unsupported_format",
      message: `Unsupported extension: ${sourceExt || "(none)"}`,
      remediation: "Use PNG, JPG/JPEG, WEBP, HEIC/HEIF, AVIF, BMP, GIF, or TIFF"
    };
  }
  return null;
}

/** The working copy's dimensions; a copy whose bytes are not that image is removed and named. */
async function inspectWorkingImage(
  workingPath: string,
  mimeType: ImageAttachment["mimeType"],
  sourceSize: number
): Promise<{ width: number; height: number } | { issue: ImageValidationIssue }> {
  const imageBuffer = await readFile(workingPath);
  if (!imageBytesMatchMime(imageBuffer, mimeType)) {
    await rm(workingPath, { force: true }).catch((error: unknown) => {
      noteSuppressedError("image-ingestion-service.ingestFromPath-2", error, "best-effort");
    });
    return {
      issue: {
        code: "unsupported_format",
        message: `Image bytes do not match the declared ${mimeType} format.`,
        remediation: "Re-export the image as PNG or JPEG and attach it again."
      }
    };
  }
  let dimensions: { width?: number | undefined; height?: number | undefined };
  try {
    dimensions = imageSize().imageSize(imageBuffer);
  } catch {
    dimensions = {};
  }
  if (!dimensions.width || !dimensions.height) {
    await rm(workingPath, { force: true }).catch((error: unknown) => {
      noteSuppressedError("image-ingestion-service.ingestFromPath-3", error, "best-effort");
    });
    return {
      issue: {
        code: "unsupported_format",
        message: `Not a readable image (${sourceSize} bytes) — the file may be a placeholder from an incomplete drag or copy`,
        remediation: "Try re-attaching via the attach button"
      }
    };
  }
  return { width: dimensions.width, height: dimensions.height };
}

function imageBytesMatchMime(bytes: Buffer, mimeType: ImageAttachment["mimeType"]): boolean {
  if (mimeType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  if (mimeType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  );
}
