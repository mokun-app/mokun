import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";
import ExcelJS from "@excel.js/exceljs";

import { buildDocx, buildXlsx, normalizeHexColor } from "./document-writer.js";
import { makeTempDir } from "@mokun/core/test-support";

async function unzipEntry(buffer: Buffer, entry: string): Promise<string> {
  const dir = await makeTempDir("mokun-docwriter-");
  const file = path.join(dir, "doc.zip");
  await writeFile(file, buffer);
  return execFileSync("unzip", ["-p", file, entry], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024
  });
}

describe("normalizeHexColor", () => {
  it("accepts #-prefixed and bare hex, rejects garbage", () => {
    expect(normalizeHexColor("#1a3c6e", "000000")).toBe("1A3C6E");
    expect(normalizeHexColor("EEF2F7", "000000")).toBe("EEF2F7");
    expect(normalizeHexColor("red", "ABCDEF")).toBe("ABCDEF");
    expect(normalizeHexColor(42, "ABCDEF")).toBe("ABCDEF");
  });
});

describe("buildDocx", () => {
  it("renders a real Word table with header fill, zebra rows, and content", async () => {
    const buffer = await buildDocx({
      title: "Preisliste",
      theme: { headerFill: "#1A3C6E", headerColor: "#FFFFFF", zebraFill: "#EEF2F7" },
      blocks: [
        { heading: "Übersicht", level: 1 },
        { paragraph: "Alle Preise inkl. MwSt." },
        {
          table: {
            columns: ["Produkt", "Preis"],
            rows: [
              ["Alpha", "19 €"],
              ["Beta", "29 €"],
              ["Gamma", "39 €"]
            ]
          }
        }
      ]
    });

    const xml = await unzipEntry(buffer, "word/document.xml");
    await unzipEntry(buffer, "word/footnotes.xml");
    // A REAL Word table — this is exactly what textutil could not produce.
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain('w:fill="1A3C6E"');
    expect(xml).toContain('w:fill="EEF2F7"');
    expect(xml).toContain("Preisliste");
    expect(xml).toContain("Produkt");
    expect(xml).toContain("Gamma");
    expect(xml).toContain("Alle Preise inkl. MwSt.");
    // Readers that take the grid literally (QuickLook on iOS) need real widths, not the library's 100 DXA.
    expect(xml).not.toContain('<w:gridCol w:w="100"/>');
    expect(xml).toMatch(/<w:tcW w:type="dxa" w:w="\d{3,}"\/>/);
  });

  it("renders bullets and multiple heading levels", async () => {
    const buffer = await buildDocx({
      blocks: [{ heading: "H2", level: 2 }, { bullets: ["erstens", "zweitens"] }]
    });
    const xml = await unzipEntry(buffer, "word/document.xml");
    expect(xml).toContain("erstens");
    expect(xml).toContain("zweitens");
    expect(xml).toContain("Heading2");
  });

  it("places inline footnote markers after their run and honors a localized TOC title", async () => {
    const buffer = await buildDocx({
      blocks: [
        {
          runs: [{ text: "Behauptung", footnote: "Quelle A" }, { text: " mit Fortsetzung." }]
        },
        { toc: { depth: 2, title: "Inhaltsverzeichnis" } },
        { heading: "Einleitung", level: 1 }
      ]
    });
    const xml = await unzipEntry(buffer, "word/document.xml");
    const footnotesXml = await unzipEntry(buffer, "word/footnotes.xml");
    const claimEnd = xml.indexOf("Behauptung");
    const marker = xml.indexOf("w:footnoteReference", claimEnd);
    const continuation = xml.indexOf("mit Fortsetzung", claimEnd);
    expect(claimEnd).toBeGreaterThanOrEqual(0);
    expect(marker).toBeGreaterThan(claimEnd);
    expect(marker).toBeLessThan(continuation);
    expect(footnotesXml).toContain("Quelle A");
    expect(xml).toContain('<w:alias w:val="Inhaltsverzeichnis"/>');
    // "Table of Contents" may appear only as Word's fixed gallery id, never as visible text.
    expect(xml.replace('<w:docPartGallery w:val="Table of Contents"/>', "")).not.toContain(
      "Table of Contents"
    );
  });

  it("ships a finished TOC and never asks Word to update fields on open", async () => {
    const buffer = await buildDocx({
      title: "Hausarbeit",
      pageNumber: true,
      blocks: [
        { toc: { depth: 2, title: "Inhaltsverzeichnis" } },
        { pageBreak: true },
        { heading: "Einleitung", level: 1 },
        { paragraph: "Text der Einleitung.", footnote: "Quelle A" },
        { pageBreak: true },
        { heading: "Analyse", level: 1 },
        { heading: "Detail", level: 3 }
      ]
    });
    const xml = await unzipEntry(buffer, "word/document.xml");
    const settings = await unzipEntry(buffer, "word/settings.xml");
    // Either flag raises Word's "fields that may refer to other files" prompt.
    expect(settings).not.toContain("updateFields");
    expect(xml).not.toContain('w:dirty="true"');
    const toc = xml.slice(xml.indexOf("<w:sdt>"), xml.indexOf("</w:sdt>"));
    expect(toc).toContain('w:anchor="h-einleitung"');
    expect(toc).toMatch(/Einleitung<\/w:t>.*<w:tab\/>.*<w:t[^>]*>2<\/w:t>/s);
    expect(toc).toMatch(/Analyse<\/w:t>.*<w:tab\/>.*<w:t[^>]*>3<\/w:t>/s);
    expect(toc).not.toContain("Detail");
    expect(xml).toContain('w:name="h-einleitung"');
    // The TOC title is visible text, not only the content control's alias.
    expect(xml.slice(0, xml.indexOf("<w:sdt>"))).toContain(">Inhaltsverzeichnis</w:t>");
  });
});

describe("buildXlsx", () => {
  it("renders styled sheets that read back with fills and frozen header", async () => {
    const buffer = await buildXlsx({
      theme: { headerFill: "1A3C6E", headerColor: "FFFFFF", zebraFill: "EEF2F7" },
      sheets: [
        {
          name: "Preise",
          columns: ["Produkt", "Preis"],
          rows: [
            ["Alpha", 19],
            ["Beta", 29]
          ]
        }
      ]
    });

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const sheet = workbook.getWorksheet("Preise");
    expect(sheet).toBeTruthy();
    expect(sheet!.getCell("A1").value).toBe("Produkt");
    expect(sheet!.getCell("B3").value).toBe(29);
    const headerFill = sheet!.getCell("A1").fill as { fgColor?: { argb?: string } };
    expect(headerFill?.fgColor?.argb).toBe("FF1A3C6E");
    const view = sheet!.views?.[0] as { ySplit?: number } | undefined;
    expect(view?.ySplit).toBe(1);
  });

  it("builds on a template workbook: its theme and named styles stay, its sheets and names go", async () => {
    const template = new ExcelJS.Workbook();
    const sample = template.addWorksheet("Vorlage");
    sample.getCell("A1").value = "Musterzeile";
    (
      template as unknown as { definedNames: { add(range: string, name: string): void } }
    ).definedNames.add("Vorlage!$A$1", "Musterbereich");
    const { OoxmlPackage } = await import("./office-edit/ooxml-package.js");
    const pkg = await OoxmlPackage.open(Buffer.from(await template.xlsx.writeBuffer()));
    const theme = pkg.text("xl/theme/theme1.xml")!;
    pkg.setText(
      "xl/theme/theme1.xml",
      theme.replace(/<a:theme ([^>]*)name="[^"]*"/, '<a:theme $1name="Mokun Corporate"')
    );

    const buffer = await buildXlsx(
      { sheets: [{ name: "Preise", columns: ["Produkt", "Preis"], rows: [["Alpha", 19]] }] },
      { template: pkg.toBuffer() }
    );
    const out = await OoxmlPackage.open(buffer);
    expect(out.text("xl/theme/theme1.xml")).toContain('name="Mokun Corporate"');
    expect(out.text("xl/workbook.xml")).not.toContain("Musterbereich");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Preise"]);
    expect(workbook.getWorksheet("Preise")!.getCell("A2").value).toBe("Alpha");
  });
});
