import { describe, expect, it } from "vitest";

import { classifyAttachmentBytes } from "./attachment-classify.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

function ftyp(brand: string): Buffer {
  return Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from(`ftyp${brand}`, "ascii")]);
}

describe("classifyAttachmentBytes", () => {
  it.each([
    [PNG, "a.png", "image", "image"],
    [PNG, "a.pdf", "image", "image"],
    [ftyp("heic"), "IMG_1.HEIC", "image", "image"],
    [ftyp("avif"), "x.avif", "image", "image"],
    [ftyp("isom"), "clip.mp4", "document", "video"],
    [ftyp("M4A "), "memo.m4a", "document", "audio"],
    [ZIP, "deck.pptx", "document", "document"],
    [ZIP, "sheet.xlsx", "document", "tabular"],
    [ZIP, "bundle.zip", "document", "archive"],
    [Buffer.from("%PDF-1.7"), "scan.pdf", "document", "document"],
    [Buffer.from("a,b\n1,2\n"), "data.csv", "document", "tabular"],
    [Buffer.from("SQLite format 3\0"), "app.db", "document", "binary"]
  ])("%s named %s → %s/%s", (bytes, name, kind, mediaClass) => {
    const result = classifyAttachmentBytes(bytes, name);
    expect(result.kind).toBe(kind);
    expect(result.mediaClass).toBe(mediaClass);
  });

  it("corrects the stored extension when content contradicts the name", () => {
    expect(classifyAttachmentBytes(PNG, "a.pdf")).toMatchObject({
      canonicalExtension: ".png",
      extensionMismatch: true
    });
    expect(classifyAttachmentBytes(Buffer.from("%PDF-1.4"), "scan.txt")).toMatchObject({
      canonicalExtension: ".pdf",
      extensionMismatch: true
    });
    expect(classifyAttachmentBytes(PNG, "b.png").extensionMismatch).toBe(false);
  });
});
