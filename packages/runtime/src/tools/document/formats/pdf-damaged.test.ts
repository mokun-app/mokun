import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { buildMinimalPdf } from "../fixtures/minimal-pdf.js";
import { readPdfUnits } from "./pdf.js";

const line = (y: number, text: string) => ({ x: 72, y, size: 14, text });
const pages = [1, 2, 3].map((n) => ({
  texts: [
    line(700, `Harbour lantern budget, page ${n}`),
    line(670, "Approved by the invented committee.")
  ]
}));

async function write(name: string, bytes: Buffer): Promise<string> {
  const file = path.join(await makeTempDir("pdf-damaged-"), name);
  await writeFile(file, bytes);
  return file;
}

describe("readPdfUnits on damaged files", () => {
  it("keeps the readable pages and reports the damaged one as unread", async () => {
    const good = buildMinimalPdf(pages);
    const text = good.toString("latin1");
    const start = text.indexOf("/Type /Page ", text.indexOf("/Type /Page ") + 1);
    const objStart = text.lastIndexOf(" obj", start);
    const objEnd = text.indexOf("endobj", start) + "endobj".length;
    const broken = Buffer.from(text, "latin1");
    broken.fill(0x20, text.lastIndexOf("\n", objStart) + 1, objEnd);

    const result = await readPdfUnits(await write("one-bad-page.pdf", broken), { ocr: false });

    expect(result.units[0]?.text).toContain("Harbour lantern budget, page 1");
    expect(result.unreadPages.length).toBeGreaterThan(0);
  });

  it("returns no units for a file that is not a PDF at all", async () => {
    const result = await readPdfUnits(await write("not.pdf", Buffer.from("plain text, no pdf")), {
      ocr: false
    });
    expect(result.units).toEqual([]);
    expect(result.pageCount).toBe(0);
  });

  it("recovers text after a missing xref table", async () => {
    const good = buildMinimalPdf(pages).toString("latin1");
    const cut = Buffer.from(good.slice(0, good.lastIndexOf("xref")), "latin1");
    const result = await readPdfUnits(await write("no-xref.pdf", cut), { ocr: false });
    expect(result.units.map((u) => u.text).join("\n")).toContain("page 3");
  });
});
