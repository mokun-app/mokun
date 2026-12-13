import { describe, expect, it } from "vitest";

import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES,
  activeArchiveParts,
  assertArchiveInventoryWithinLimits,
  assertArchiveShapeForExtension,
  describeOoxmlOverOle,
  detectDocumentMediaType
} from "./source-admission.js";

describe("document source admission", () => {
  it("detects common opaque formats from bytes instead of trusting extensions", () => {
    expect(detectDocumentMediaType(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe("application/zip");
    expect(detectDocumentMediaType(Buffer.from("SQLite format 3\0", "binary"))).toBe(
      "application/vnd.sqlite3"
    );
    expect(detectDocumentMediaType(Buffer.from("plain text", "utf8"))).toBe("text/plain");
  });
  it("fails closed for entry-count, single-entry, and total expansion bombs", () => {
    expect(() =>
      assertArchiveInventoryWithinLimits({
        entries: MAX_DOCUMENT_ARCHIVE_ENTRIES + 1,
        expandedBytes: 1,
        largestEntryBytes: 1,
        entryNames: []
      })
    ).toThrow(/too many entries/);
    expect(() =>
      assertArchiveInventoryWithinLimits({
        entries: 1,
        expandedBytes: MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES + 1,
        largestEntryBytes: MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES + 1,
        entryNames: []
      })
    ).toThrow(/oversized expanded entry/);
    expect(() =>
      assertArchiveInventoryWithinLimits({
        entries: 5,
        expandedBytes: MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES + 1,
        largestEntryBytes: 1,
        entryNames: []
      })
    ).toThrow(/safe byte budget/);
  });

  it("rejects traversal and nested archives", () => {
    const base = { entries: 1, expandedBytes: 1, largestEntryBytes: 1 };
    expect(() =>
      assertArchiveInventoryWithinLimits({ ...base, entryNames: ["../escape.xml"] })
    ).toThrow(/unsafe entry path/);
    expect(() =>
      assertArchiveInventoryWithinLimits({ ...base, entryNames: ["payload.zip"] })
    ).toThrow(/nested archive/);
  });

  it("excludes active package parts instead of rejecting the document", () => {
    const inventory = {
      entries: 4,
      expandedBytes: 4,
      largestEntryBytes: 1,
      entryNames: [
        "ppt/slides/slide1.xml",
        "ppt/embeddings/oleObject1.bin",
        "ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx",
        "ppt/vbaProject.bin"
      ]
    };
    expect(() => assertArchiveInventoryWithinLimits(inventory)).not.toThrow();
    expect(activeArchiveParts(inventory)).toEqual([
      "ppt/embeddings/oleObject1.bin",
      "ppt/vbaProject.bin"
    ]);
  });

  it("names encryption and legacy binaries behind an OOXML extension", () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const encrypted = Buffer.concat([
      ole,
      Buffer.alloc(64),
      Buffer.from("EncryptedPackage", "utf16le")
    ]);
    expect(describeOoxmlOverOle(".pptx", encrypted)).toMatch(
      /encrypted \(password or sensitivity-label/
    );
    expect(describeOoxmlOverOle(".pptx", Buffer.concat([ole, Buffer.alloc(64)]))).toMatch(
      /older binary Office file \(\.ppt\)/
    );
    expect(describeOoxmlOverOle(".pdf", encrypted)).toBeNull();
    expect(describeOoxmlOverOle(".docx", Buffer.from("PK\x03\x04"))).toBeNull();
  });

  it("requires the canonical members for each claimed ZIP document kind", () => {
    const inventory = {
      entries: 2,
      expandedBytes: 2,
      largestEntryBytes: 1,
      entryNames: ["[Content_Types].xml", "word/document.xml"]
    };
    expect(() => assertArchiveShapeForExtension(".docx", inventory)).not.toThrow();
    expect(() => assertArchiveShapeForExtension(".xlsx", inventory)).toThrow(/\.xlsx container/);
  });
});
