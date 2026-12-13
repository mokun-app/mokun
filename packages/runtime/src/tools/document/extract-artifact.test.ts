import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { extractDocumentArtifact, kindForExt } from "./extract-artifact.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("extractDocumentArtifact", () => {
  it("extracts pptx slides as separate units with titles", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`
    );
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><a:t>Agenda</a:t><a:t>Welcome team</a:t></p:sld>`
    );
    zip.file(
      "ppt/slides/slide2.xml",
      `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><a:t>Metrics</a:t><a:t>ARR up 20%</a:t></p:sld>`
    );
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const dir = makeTempDirSync("mokun-pptx-");
    const file = path.join(dir, "deck.pptx");
    writeFileSync(file, buffer);

    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("presentation");
    expect(artifact.visionCapable).toBe(true);
    expect(artifact.units.length).toBeGreaterThanOrEqual(2);
    expect(artifact.text).toContain("[Slide 1");
    expect(artifact.text).toContain("Agenda");
    expect(artifact.text).toContain("[Slide 2");
    expect(artifact.text).toContain("ARR up 20%");
  });

  it("names an untitled slide by its clearly largest text, not a repeated kicker line", async () => {
    const { handlePresentationTool } =
      await import("../definitions/handlers/presentation-tool-handlers.js");
    const root = makeTempDirSync("mokun-pptx-titles-");
    const created = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Strategie 2027",
          path: "presentations/strategie.pptx",
          slides: [
            { layout: "title", title: "Strategie 2027", subtitle: "Vorstandsrunde" },
            { layout: "bullets", title: "Markt", bullets: [{ text: "Wachstum 8 %" }] },
            { layout: "bullets", title: "Anhang", bullets: [{ text: "Quellen und Rohdaten" }] }
          ]
        },
        { workspaceRoot: root }
      ))!
    ) as { path: string };
    // Mokun's renderer writes text boxes, no title placeholders, and a small
    // kicker line ("STRATEGIE 2027") on every content slide.
    const artifact = await extractDocumentArtifact(path.join(root, created.path));
    expect(artifact.units.map((unit) => unit.title)).toEqual(["Strategie 2027", "Markt", "Anhang"]);
    expect(artifact.text).toContain("[Slide 3: Anhang");
  });

  it("extracts xlsx sheets as units", async () => {
    const ExcelJS = (await import("@excel.js/exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Budget");
    sheet.addRow(["item", "cost"]);
    sheet.addRow(["lodging", 12000]);
    const dir = makeTempDirSync("mokun-xlsx-");
    const file = path.join(dir, "budget.xlsx");
    await workbook.xlsx.writeFile(file);

    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("spreadsheet");
    expect(artifact.visionCapable).toBe(true); // paged by the Office renderer chain
    expect(artifact.units[0]?.kind).toBe("sheet");
    expect(artifact.units[0]?.title).toBe("Budget");
    expect(artifact.text).toContain("lodging");
  });
});

describe("kindForExt source text", () => {
  it.each([
    "css",
    "scss",
    "sass",
    "less",
    "ts",
    "mts",
    "cts",
    "cxx",
    "hh",
    "hxx",
    "kts",
    "svg",
    "env"
  ])("reads .%s as text", (ext) => {
    expect(kindForExt(ext).kind).toBe("text");
  });

  it("still reports an unlisted extension as unknown", () => {
    expect(kindForExt("xyz").kind).toBe("unknown");
  });
});
