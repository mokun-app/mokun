import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "./extract-artifact.js";
import { jpegWithExif } from "./fixtures/minimal-jpeg.js";
import { imageHeader, jpegTakenAt } from "./image-meta.js";

describe("image facts for the folder index", () => {
  it("reads the EXIF date taken and the pixel size from the bytes", () => {
    const jpeg = jpegWithExif("2025:07:14 18:22:05");
    expect(jpegTakenAt(jpeg)).toBe("2025-07-14T18:22");
    expect(imageHeader(jpeg)).toBe("[image · 300×150 · taken 2025-07-14 18:22]");
    expect(jpegTakenAt(Buffer.from("not a jpeg"))).toBeNull();
  });

  it("keeps a picture without readable text as a findable unit", async () => {
    const dir = await makeTempDir("mokun-image-meta-");
    const file = path.join(dir, "Urlaub.jpg");
    await writeFile(file, jpegWithExif("2025:07:14 18:22:05"));
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("image");
    expect(artifact.units).toHaveLength(1);
    expect(artifact.units[0]!.text).toMatch(/^\[image · 300×150 · taken 2025-07-14 18:22\]\n\(/);
    expect(artifact.units[0]!.text).toContain("include_vision");
  }, 60_000);
});
