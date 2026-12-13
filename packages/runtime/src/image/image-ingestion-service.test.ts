import { readdir, truncate, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ATTACHABLE_IMAGE_EXTENSIONS, ImageIngestionService } from "./image-ingestion-service.js";
import { makeTempDir } from "@mokun/core/test-support";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO0L1gAAAABJRU5ErkJggg==";

describe("ImageIngestionService", () => {
  it("lists convertible camera/legacy formats as attachable", () => {
    expect(ATTACHABLE_IMAGE_EXTENSIONS.has(".heic")).toBe(true);
    expect(ATTACHABLE_IMAGE_EXTENSIONS.has(".bmp")).toBe(true);
    expect(ATTACHABLE_IMAGE_EXTENSIONS.has(".gif")).toBe(true);
    expect(ATTACHABLE_IMAGE_EXTENSIONS.has(".tiff")).toBe(true);
  });

  it("ingests supported file and copies into temp session directory", async () => {
    const tempDir = await makeTempDir("mokun-image-ingest-");
    const sourcePath = path.join(tempDir, "source.png");
    await writeFile(sourcePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));

    const service = new ImageIngestionService({
      tempRootDir: path.join(tempDir, ".mokun", "tmp", "images")
    });

    const result = await service.ingestFromPath("session-1", sourcePath);
    expect(result.issues).toHaveLength(0);
    expect(result.attachment?.mimeType).toBe("image/png");
    expect(result.attachment?.width).toBe(1);
    expect(result.attachment?.height).toBe(1);
  });

  it("rejects truly unsupported extension", async () => {
    const tempDir = await makeTempDir("mokun-image-ingest-");
    const sourcePath = path.join(tempDir, "source.ico");
    await writeFile(sourcePath, "ico", "utf8");

    const service = new ImageIngestionService({
      tempRootDir: path.join(tempDir, ".mokun", "tmp", "images")
    });

    const result = await service.ingestFromPath("session-1", sourcePath);
    expect(result.attachment).toBeUndefined();
    expect(result.issues[0]?.code).toBe("unsupported_format");
  });

  it("rejects an image extension whose bytes do not match the declared format", async () => {
    const tempDir = await makeTempDir("mokun-image-ingest-");
    const sourcePath = path.join(tempDir, "not-really.png");
    await writeFile(sourcePath, "this is text", "utf8");

    const service = new ImageIngestionService({
      tempRootDir: path.join(tempDir, ".mokun", "tmp", "images")
    });

    const result = await service.ingestFromPath("session-mismatch", sourcePath);
    expect(result.attachment).toBeUndefined();
    expect(result.issues[0]?.code).toBe("unsupported_format");
    expect(result.issues[0]?.message).toContain("bytes do not match");
  });

  it("rejects an oversized source before copying or decoding it", async () => {
    const tempDir = await makeTempDir("mokun-image-ingest-");
    const sourcePath = path.join(tempDir, "oversized.png");
    await writeFile(sourcePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));
    await truncate(sourcePath, 64 * 1024 * 1024 + 1);

    const imageRoot = path.join(tempDir, ".mokun", "tmp", "images");
    const service = new ImageIngestionService({ tempRootDir: imageRoot });

    const result = await service.ingestFromPath("session-large", sourcePath);
    expect(result.attachment).toBeUndefined();
    expect(result.issues[0]?.code).toBe("budget_size_exceeded");
  });

  it("converts BMP to PNG via sips on macOS", async () => {
    if (process.platform !== "darwin") return;

    // Minimal 1×1 24-bit BMP (blue pixel) — avoid sips writing BMP (flaky).
    const bmp = Buffer.from([
      0x42, 0x4d, 0x3a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x00, 0x00, 0x00, 0x28,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x18, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x13, 0x0b, 0x00, 0x00, 0x13, 0x0b, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00
    ]);
    const tempDir = await makeTempDir("mokun-image-ingest-");
    const bmpPath = path.join(tempDir, "source.bmp");
    await writeFile(bmpPath, bmp);

    const service = new ImageIngestionService({
      tempRootDir: path.join(tempDir, ".mokun", "tmp", "images")
    });
    const bounds = { floorMs: 30_000, ceilingMs: 90_000, priorMs: 30_000 };
    const before = resolveDeadline(opClass("image", "sips-convert"), bounds).samples;
    const result = await service.ingestFromPath("session-bmp", bmpPath);
    expect(resolveDeadline(opClass("image", "sips-convert"), bounds).samples).toBe(before + 1);
    expect(result.issues).toHaveLength(0);
    expect(result.attachment?.mimeType).toBe("image/png");
    expect(result.attachment?.extension).toBe(".png");
    expect(result.attachment?.width).toBeGreaterThan(0);
  });

  it("leaves no staging copy behind when a conversion fails", async () => {
    if (process.platform !== "darwin") return;

    const tempDir = await makeTempDir("mokun-image-ingest-");
    const brokenPath = path.join(tempDir, "broken.bmp");
    await writeFile(brokenPath, "not a bitmap", "utf8");
    const imageRoot = path.join(tempDir, ".mokun", "tmp", "images");
    const service = new ImageIngestionService({ tempRootDir: imageRoot });

    const result = await service.ingestFromPath("session-broken", brokenPath);

    expect(result.attachment).toBeUndefined();
    expect(await readdir(path.join(imageRoot, "session-broken"))).toEqual([]);
  });
});
