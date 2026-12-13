import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { buildMultimodalPayload } from "./image-payload-builder.js";
import type { ImageAttachment } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO0L1gAAAABJRU5ErkJggg==";

function attachment(id: string, imagePath: string): ImageAttachment {
  return {
    id,
    sessionId: "s1",
    originalPath: imagePath,
    tempPath: imagePath,
    mimeType: "image/png",
    extension: ".png",
    sizeBytes: 128,
    width: 1,
    height: 1,
    createdAt: Date.now()
  };
}

describe("buildMultimodalPayload", () => {
  it("builds OpenAI-compatible text+image payload", async () => {
    const tempDir = await makeTempDir("mokun-image-payload-");
    const imagePath = path.join(tempDir, "a.png");
    await writeFile(imagePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));

    const result = await buildMultimodalPayload({
      text: "what is in this image?",
      attachments: [attachment("img-1", imagePath)],
      policy: {
        maxImageSizeBytes: 5 * 1024 * 1024,
        maxLongEdgePixels: 2048
      }
    });

    expect(result.issues).toHaveLength(0);
    expect(result.payload?.content.length).toBe(2);
    expect(result.payload?.content[1]?.type).toBe("image_url");
    expect(result.payload?.includedAttachmentIds).toEqual(["img-1"]);
  });

  it("blocks sensitive path when policy does not allow it", async () => {
    const result = await buildMultimodalPayload({
      text: "describe",
      attachments: [
        {
          id: "img-2",
          sessionId: "s1",
          originalPath: "/Users/test/.ssh/screenshot.png",
          tempPath: "/tmp/screenshot.png",
          mimeType: "image/png",
          extension: ".png",
          sizeBytes: 1024,
          width: 100,
          height: 100,
          createdAt: Date.now()
        }
      ],
      policy: {
        maxImageSizeBytes: 5 * 1024 * 1024,
        maxLongEdgePixels: 2048
      }
    });

    expect(result.payload).toBeUndefined();
    expect(result.issues.some((issue) => issue.code === "sensitive_path")).toBe(true);
  });

  it("keeps valid images when another attachment cannot be read", async () => {
    const tempDir = await makeTempDir("mokun-image-payload-");
    const validPath = path.join(tempDir, "valid.png");
    await writeFile(validPath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));

    const result = await buildMultimodalPayload({
      text: "compare",
      attachments: [
        attachment("valid", validPath),
        attachment("missing", path.join(tempDir, "missing.png"))
      ],
      policy: {
        maxImageSizeBytes: 5 * 1024 * 1024,
        maxLongEdgePixels: 2048
      }
    });

    expect(result.payload?.includedAttachmentIds).toEqual(["valid"]);
    expect(result.payload?.content).toHaveLength(2);
    expect(result.issues.map((issue) => issue.code)).toContain("file_not_found");
  });

  it("includes every image, however many are attached", async () => {
    const tempDir = await makeTempDir("mokun-image-payload-");
    const firstPath = path.join(tempDir, "first.png");
    const secondPath = path.join(tempDir, "second.png");
    await Promise.all(
      [firstPath, secondPath].map((filePath) =>
        writeFile(filePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"))
      )
    );

    const result = await buildMultimodalPayload({
      text: "describe",
      attachments: [attachment("first", firstPath), attachment("second", secondPath)],
      policy: {
        maxImageSizeBytes: 5 * 1024 * 1024,
        maxLongEdgePixels: 2048
      }
    });

    expect(result.payload?.includedAttachmentIds).toEqual(["first", "second"]);
    expect(result.issues).toEqual([]);
  });

  it("checks the original source path after an image was copied to durable storage", async () => {
    const tempDir = await makeTempDir("mokun-image-payload-");
    const durablePath = path.join(tempDir, "screenshot.png");
    await writeFile(durablePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));

    const result = await buildMultimodalPayload({
      text: "describe",
      attachments: [
        {
          ...attachment("copied", durablePath),
          sourcePath: "/Users/test/.ssh/screenshot.png"
        }
      ]
    });

    expect(result.payload).toBeUndefined();
    expect(result.issues.map((issue) => issue.code)).toContain("sensitive_path");
  });
});
