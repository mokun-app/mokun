import { writeFile } from "node:fs/promises";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { listZipArchive, readZipArchiveTextEntry } from "./archive-read.js";
import { assertDocumentSourceAdmissible } from "./source-admission.js";
import { inventoryZip, readZipEntryBytes } from "./zip-archive.js";

const DOCX_PARTS = {
  "[Content_Types].xml": strToU8("<Types/>"),
  "word/document.xml": strToU8("<w:document>Hello brief</w:document>".repeat(20))
};

async function writeZip(name: string, zip: Uint8Array): Promise<string> {
  const file = path.join(await makeTempDir("mokun-zip-archive-"), name);
  await writeFile(file, zip);
  return file;
}

/** Overwrite the uncompressed size a directory row claims (the local header is untouched). */
function claimSize(zip: Uint8Array, size: number): Uint8Array {
  const copy = new Uint8Array(zip);
  const view = new DataView(copy.buffer);
  for (let i = 0; i + 4 <= copy.length; i += 1) {
    if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true);
  }
  return copy;
}

describe("in-process ZIP archive reader", () => {
  it("admits and lists a normal docx without any external tool", async () => {
    const file = await writeZip("brief.docx", zipSync(DOCX_PARTS));
    await expect(assertDocumentSourceAdmissible(file)).resolves.toMatchObject({
      detectedMediaType: "application/zip"
    });
    const listing = JSON.parse(await listZipArchive(file)) as { totalEntries: number };
    expect(listing.totalEntries).toBe(2);
    await expect(readZipArchiveTextEntry(file, "word/document.xml")).resolves.toContain(
      "Hello brief"
    );
  });

  it("refuses a docx whose parts do not match its container", async () => {
    const file = await writeZip("wrong.docx", zipSync({ "other.xml": strToU8("<a/>") }));
    await expect(assertDocumentSourceAdmissible(file)).rejects.toThrow(/does not match/);
  });

  it("refuses traversal paths and nested archives", async () => {
    const traversal = await writeZip(
      "a.docx",
      zipSync({ ...DOCX_PARTS, "../escape.xml": strToU8("x") })
    );
    await expect(assertDocumentSourceAdmissible(traversal)).rejects.toThrow(/unsafe entry path/);
    const nested = await writeZip("b.docx", zipSync({ ...DOCX_PARTS, "inner.zip": strToU8("x") }));
    await expect(assertDocumentSourceAdmissible(nested)).rejects.toThrow(/nested archive/);
  });

  it("refuses an entry whose directory claims an oversized expansion before inflating", async () => {
    const zip = claimSize(zipSync(DOCX_PARTS), 100 * 1024 * 1024);
    const file = await writeZip("bomb.docx", zip);
    await expect(assertDocumentSourceAdmissible(file)).rejects.toThrow(/oversized expanded entry/);
  });

  it("stops inflating an entry whose real size exceeds its declared size", () => {
    const real = strToU8("a".repeat(5 * 1024 * 1024));
    const zip = zipSync({ "word/document.xml": real });
    const lying = claimSize(zip, 1024);
    // The local header and data are intact; only the directory understates the size.
    const inventory = inventoryZip(lying);
    expect(() => readZipEntryBytes(lying, inventory.directory[0]!, 4096)).toThrow(/declared size/);
  });

  it("refuses to read an entry past the caller's byte limit", () => {
    const zip = zipSync({ "big.txt": strToU8("b".repeat(10_000)) });
    const inventory = inventoryZip(zip);
    expect(() => readZipEntryBytes(zip, inventory.directory[0]!, 100)).toThrow(/size limit/);
  });

  it("refuses a text read of an archive entry that is blocked or binary", async () => {
    const file = await writeZip(
      "pack.zip",
      zipSync({ "a.txt": strToU8("hi"), "bin.dat": new Uint8Array([0, 1, 2, 0, 0, 9]) })
    );
    await expect(readZipArchiveTextEntry(file, "a.txt")).resolves.toContain("hi");
    await expect(readZipArchiveTextEntry(file, "bin.dat")).rejects.toThrow(/binary/);
    await expect(readZipArchiveTextEntry(file, "missing.txt")).rejects.toThrow(/not found/);
  });

  it("flags unix symlink entries", () => {
    const zip = zipSync({ "link.txt": [strToU8("target"), { os: 3, attrs: 0o120777 << 16 }] });
    expect(inventoryZip(zip).directory[0]!.symlink).toBe(true);
  });
});
