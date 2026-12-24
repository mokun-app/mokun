import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { extractDocumentText } from "./document-extractor.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { runWithToolContextBudget } from "../utils/tool-call-context.js";

describe("extractDocumentText spreadsheet routing", () => {
  it("extracts .ods via officeparser without external tools", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.spreadsheet");
    zip.file(
      "content.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
<office:body><office:spreadsheet><table:table table:name="Budget">
<table:table-row><table:table-cell><text:p>item</text:p></table:table-cell><table:table-cell><text:p>cost</text:p></table:table-cell></table:table-row>
<table:table-row><table:table-cell><text:p>lodging</text:p></table:table-cell><table:table-cell><text:p>12000</text:p></table:table-cell></table:table-row>
</table:table></office:spreadsheet></office:body></office:document-content>`
    );
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const dir = makeTempDirSync("mokun-doc-");
    const file = path.join(dir, "budget.ods");
    writeFileSync(file, buffer);

    const result = await extractDocumentText(file);
    expect(result.text).toContain("lodging");
    expect(result.text).toContain("12000");
  });

  it("gives a clear convert-to-xlsx message for unreadable legacy .xls", async () => {
    const dir = makeTempDirSync("mokun-doc-");
    const file = path.join(dir, "legacy.xls");
    writeFileSync(file, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

    await expect(extractDocumentText(file)).rejects.toThrow(/re-save the file as \.xlsx/);
  });

  it("uses the shared delimiter decoder for UTF-16 attachments", async () => {
    const dir = makeTempDirSync("mokun-doc-");
    const file = path.join(dir, "bank.csv");
    const body = Buffer.from("account;amount\nchecking;42\n", "utf16le");
    writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), body]));

    const result = await extractDocumentText(file);
    expect(result.text).toContain("account;amount");
    expect(result.text).toContain("checking;42");
  });

  it("rejects extension-spoofed containers before a decoder runs", async () => {
    const dir = makeTempDirSync("mokun-doc-");
    const file = path.join(dir, "not-really.pdf");
    writeFileSync(file, "plain text with a misleading extension", "utf8");

    await expect(extractDocumentText(file)).rejects.toThrow(/does not match its \.pdf file type/);
  });
});

describe("extractDocumentText context cap scaling", () => {
  const extract = (budget: number | undefined) => {
    const dir = makeTempDirSync("mokun-doc-");
    const file = path.join(dir, "notes.txt");
    writeFileSync(file, "alpha beta gamma delta ".repeat(8_000), "utf8");
    return runWithToolContextBudget(budget, () => extractDocumentText(file));
  };

  it("caps at 25k tokens on the default window and scales with the live one", async () => {
    expect((await extract(undefined)).text).toContain("showing the first 25000 tokens");
    expect((await extract(32_768)).text).toContain("showing the first 12500 tokens");
    expect((await extract(262_144)).truncated).toBe(false);
  });
});
