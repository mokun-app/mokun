import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAnalysis } from "./run-analysis.js";
import { pythonEngineAvailable } from "./run-analysis-python.js";
import { extractDocumentText, looksLikeBinaryContent } from "../document-extractor.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const dirs: string[] = [];
function file(name: string, content: string | Buffer = ""): string {
  const dir = makeTempDirSync("mokun-analysis-content-");
  dirs.push(dir);
  const target = path.join(dir, name);
  writeFileSync(target, content);
  return target;
}
afterEach(() => {
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

it("preserves multilingual unknown text instead of classifying non-ASCII as binary", async () => {
  const content = "日本語の文章 Ελληνικό κείμενο العربية ÄÖÜ";
  expect(looksLikeBinaryContent(content)).toBe(false);
  expect(await extractDocumentText(file("source.unknown", content))).toMatchObject({
    text: content
  });
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/missing/python");
  expect(await runAnalysis({ filePath: file("source.unknown", content) })).toMatchObject({
    success: true,
    result: { textPreview: content }
  });
});

it("rejects binary input instead of treating byte garbage as successful analysis", async () => {
  expect(
    await runAnalysis({ filePath: file("source.bin", Buffer.from([1, 2, 0, 255, 3, 4])) })
  ).toMatchObject({ success: false, error: expect.stringContaining("binary or unsupported") });
});

it("keeps the document context cap while giving analysis the complete extraction", async () => {
  const source = "complete text paragraph\n".repeat(30_000) + "FINAL_MARKER";
  const target = file("source.txt", source);
  expect(await extractDocumentText(target)).toMatchObject({ truncated: true });
  expect(await extractDocumentText(target, { purpose: "analysis" })).toMatchObject({
    text: source,
    truncated: false
  });
});

describe.skipIf(!pythonEngineAvailable())("general content in the Python sandbox", () => {
  it.each([
    ["prose.md", "# Notes\nFirst paragraph.\nLast paragraph."],
    ["config.yaml", "name: sample\nitems:\n  - alpha\n  - beta"],
    ["code.py", "def example():\n    return 42\n"],
    ["empty.txt", ""]
  ])("preserves %s without inventing a table", async (name, content) => {
    expect(
      await runAnalysis({
        filePath: file(name, content),
        code: 'result = {"text": file_text, "is_table": df is not None}'
      })
    ).toMatchObject({ success: true, result: { text: content, is_table: false } });
  });

  it.each(
    [
      { config: { enabled: true }, items: [1, "text", null] },
      [1, "text", null],
      "a JSON string",
      42,
      null,
      false
    ].map((value) => ({ value }))
  )("exposes JSON values without assuming rows: $value", async ({ value }) => {
    expect(
      await runAnalysis({ filePath: file("data.json", JSON.stringify(value)), code: "data" })
    ).toMatchObject({ success: true, result: value });
  });

  it("keeps large text on the input channel instead of replacing it with a native CSV read", async () => {
    const content = "x".repeat(33 * 1024 * 1024) + "FINAL_MARKER";
    expect(
      await runAnalysis({
        filePath: file("large.txt", content),
        code: 'result = {"size": len(file_text), "end": file_text[-12:]}'
      })
    ).toMatchObject({ success: true, result: { size: content.length, end: "FINAL_MARKER" } });
  });

  it.skipIf(process.platform !== "darwin")(
    "extracts Word text through the existing document decoder",
    async () => {
      const { Document, Packer, Paragraph } = await import("docx");
      const body = await Packer.toBuffer(
        new Document({
          sections: [
            { children: [new Paragraph("First paragraph"), new Paragraph("Last paragraph")] }
          ]
        })
      );
      const result = await runAnalysis({
        filePath: file("source.docx", body),
        code: 'result = {"first": "First paragraph" in file_text, "last": "Last paragraph" in file_text, "is_table": df is not None}'
      });
      expect(result).toMatchObject({
        success: true,
        result: { first: true, last: true, is_table: false }
      });
    }
  );

  it("extracts PowerPoint slide content through the shared document decoder", async () => {
    const PptxGenJS = await import("pptxgenjs").then((m) => m.default ?? m);
    const deck = new (PptxGenJS as any)();
    deck.addSlide().addText("First slide", { x: 1, y: 1, w: 4, h: 1 });
    deck.addSlide().addText("Last slide", { x: 1, y: 1, w: 4, h: 1 });
    const target = file("source.pptx");
    await deck.writeFile({ fileName: target });
    expect(
      await runAnalysis({
        filePath: target,
        code: 'result = ["First slide" in file_text, "Last slide" in file_text]'
      })
    ).toMatchObject({ success: true, result: [true, true] });
  });

  it("extracts PDF text instead of analyzing PDF source bytes", async () => {
    const content = "BT /F1 12 Tf 72 720 Td (A document about astronomy) Tj ET";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(Buffer.byteLength(pdf));
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xref = Buffer.byteLength(pdf);
    pdf +=
      `xref\n0 6\n0000000000 65535 f \n` +
      offsets
        .slice(1)
        .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
        .join("");
    pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    expect(
      await runAnalysis({
        filePath: file("source.pdf", pdf),
        code: 'result = {"text": "astronomy" in file_text, "raw_pdf": "%PDF" in file_text}'
      })
    ).toMatchObject({ success: true, result: { text: true, raw_pdf: false } });
  });

  it("preserves every worksheet rather than silently analyzing just the first", async () => {
    const ExcelJS = (await import("@excel.js/exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("North").addRows([
      ["kind", "count"],
      ["Alpha", 2]
    ]);
    workbook.addWorksheet("South").addRows([
      ["kind", "count"],
      ["Omega", 7]
    ]);
    const target = file("workbook.xlsx");
    await workbook.xlsx.writeFile(target);
    expect(
      await runAnalysis({
        filePath: target,
        code: 'result = {"first": "Alpha" in file_text, "last": "Omega" in file_text, "is_table": df is not None}'
      })
    ).toMatchObject({ success: true, result: { first: true, last: true, is_table: false } });
  });
});
