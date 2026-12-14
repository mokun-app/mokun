import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { openZip, ZipLimitError } from "./zip-read.js";

const text = (value: string) => new TextEncoder().encode(value);

function stored(entries: Record<string, string>): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, body]) => [name, [text(body), { level: 0 }]])
    )
  );
}

/** Byte offsets of every central-directory row. */
function centralRows(zip: Uint8Array): number[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const rows: number[] = [];
  for (let i = 0; i + 4 <= zip.length; i += 1) {
    if (view.getUint32(i, true) === 0x02014b50) rows.push(i);
  }
  return rows;
}

describe("openZip", () => {
  it("reads stored and deflated entries", async () => {
    const zip = zipSync({
      "word/document.xml": text("<w:document>hello</w:document>".repeat(40)),
      "media/raw.bin": [text("raw bytes"), { level: 0 }]
    });
    const parts = await openZip(zip, () => true);
    expect(parts.names).toEqual(["word/document.xml", "media/raw.bin"]);
    expect(parts.text("media/raw.bin")).toBe("raw bytes");
    expect(parts.text("word/document.xml")).toContain("hello");
  });

  it("rejects a stored entry whose directory sizes disagree", async () => {
    const zip = stored({ "a.txt": "x".repeat(200) });
    const [row] = centralRows(zip);
    new DataView(zip.buffer, zip.byteOffset).setUint32(row! + 24, 200 * 1024 * 1024, true);
    await expect(openZip(zip, () => true)).rejects.toThrow(ZipLimitError);
  });

  it("rejects directory rows that share one local entry", async () => {
    const zip = stored({
      "a.txt": "a".repeat(4000),
      "b.txt": "b".repeat(4000),
      "c.txt": "c".repeat(4000)
    });
    const rows = centralRows(zip);
    const view = new DataView(zip.buffer, zip.byteOffset);
    const firstOffset = view.getUint32(rows[0]! + 42, true);
    for (const row of rows.slice(1)) view.setUint32(row + 42, firstOffset, true);
    await expect(openZip(zip, () => true)).rejects.toThrow(/overlap/);
  });

  it("rejects an entry over the per-entry cap before inflating it", async () => {
    const zip = zipSync({ "a.txt": text("x".repeat(100)) });
    const [row] = centralRows(zip);
    new DataView(zip.buffer, zip.byteOffset).setUint32(row! + 24, 70 * 1024 * 1024, true);
    await expect(openZip(zip, () => true)).rejects.toThrow(/a\.txt expands beyond the size limit/);
  });

  it("rejects an entry whose compressed bytes run past the end of the file", async () => {
    const zip = stored({ "a.txt": "x".repeat(100) });
    const [row] = centralRows(zip);
    const view = new DataView(zip.buffer, zip.byteOffset);
    view.setUint32(row! + 20, 70 * 1024 * 1024, true);
    view.setUint32(row! + 24, 70 * 1024 * 1024, true);
    await expect(openZip(zip, () => true)).rejects.toThrow(/past the end of the file/);
  });
});
