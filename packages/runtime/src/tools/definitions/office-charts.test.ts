/**
 * Office deliverables with charts and pictures (Chat-Cowork-Folder-Parity
 * Phase 7): one chart spec — `from` a folder ref or inline — becomes a PNG in
 * docx/xlsx; pictures keep their real type and aspect ratio; problems are
 * reported, never silently dropped.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { buildMinimalPdf } from "../document/fixtures/minimal-pdf.js";
import { readImageInfo } from "../document/image-size.js";
import { handleDocumentTool } from "./handlers/document-tool-handlers.js";
import { handleSpreadsheetTool } from "./handlers/spreadsheet-tool-handlers.js";

function chromiumAvailable(): boolean {
  try {
    const require = (
      globalThis.process.getBuiltinModule?.("node:module") as typeof import("node:module")
    ).createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
const hasChromium = chromiumAvailable();

function zipEntries(file: string): string[] {
  return execFileSync("unzip", ["-Z1", file], { encoding: "utf8" }).split("\n").filter(Boolean);
}

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-office-charts-"));
}, 60_000);
afterAll(async () => {
  await disposeAllWarmBrowsers();
});

describe("docx pictures", () => {
  it("keeps a JPEG's type and aspect ratio and reports a missing picture", async () => {
    // A 300×150 JPEG out of the minimal-pdf helper's test image is overkill; build a tiny JPEG header instead.
    const jpeg = Buffer.from(
      "ffd8ffe000104a46494600010100000100010000ffc0001108009601" + "2c03012200021101031101ffd9",
      "hex"
    );
    expect(readImageInfo(jpeg)).toEqual({ type: "jpg", width: 300, height: 150 });
    await writeFile(path.join(corpus.root, "logo.jpg"), jpeg);
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        corpus.root,
        {
          title: "Bilder",
          path: "bilder.docx",
          blocks: [
            { type: "image", image: { src: "logo.jpg" } },
            { type: "image", image: { src: "fehlt.png" } }
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string; path: string };
    expect(result.success).toBe(true);
    expect(result.warning).toContain("image not found");
    const docx = path.resolve(corpus.root, result.path);
    expect(zipEntries(docx).some((entry) => /^word\/media\/.+\.jpg$/.test(entry))).toBe(true);
    const xml = execFileSync("unzip", ["-p", docx, "word/document.xml"], { encoding: "utf8" });
    const extent = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(xml);
    expect(extent).not.toBeNull();
    expect(Number(extent![1]) / Number(extent![2])).toBeCloseTo(2, 2);
  });
});

describe.skipIf(!hasChromium)("charts in docx and xlsx (Chromium raster)", () => {
  it("charts a folder table from its ref into Word with a source caption", async () => {
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        corpus.root,
        {
          title: "Kostenbericht",
          path: "kosten.docx",
          blocks: [
            { type: "heading", text: "Kosten" },
            {
              type: "chart",
              chart: { type: "bar", title: "Kosten je Jahr", from: "Lizenzen.xlsx#Kosten!A3:C5" }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string; path: string };
    expect(result.success).toBe(true);
    expect(result.warning ?? "").not.toContain("chart");
    const docx = path.resolve(corpus.root, result.path);
    expect(zipEntries(docx).some((entry) => /^word\/media\/.+\.png$/.test(entry))).toBe(true);
    const xml = execFileSync("unzip", ["-p", docx, "word/document.xml"], { encoding: "utf8" });
    expect(xml).toContain("Lizenzen.xlsx · Kosten!A3:C5");
    expect(xml).not.toContain("Source:");
  }, 60_000);

  it("places a chart picture beside the sheet data", async () => {
    const result = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        corpus.root,
        {
          title: "Plan",
          path: "plan.xlsx",
          sheets: [
            {
              name: "Plan",
              columns: ["Monat", "Budget"],
              rows: [
                ["Jan", 1000],
                ["Feb", 2000],
                ["Mär", 3000]
              ],
              chart: {
                type: "line",
                title: "Budget",
                categories: ["Jan", "Feb", "Mär"],
                series: [{ name: "Budget", values: [1000, 2000, 3000] }]
              }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string; path: string };
    expect(result.success).toBe(true);
    const entries = zipEntries(path.resolve(corpus.root, result.path));
    expect(entries.some((entry) => /^xl\/media\/.+\.png$/.test(entry))).toBe(true);
    expect(entries.some((entry) => /^xl\/drawings\/drawing1\.xml$/.test(entry))).toBe(true);
  }, 60_000);

  it("reports an unchartable ref instead of guessing", async () => {
    const pdf = path.join(corpus.root, "leer.pdf");
    await writeFile(
      pdf,
      buildMinimalPdf([{ texts: [{ x: 72, y: 700, text: "Kein Tabelleninhalt" }] }])
    );
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        corpus.root,
        {
          title: "X",
          path: "x.docx",
          blocks: [
            { type: "paragraph", text: "a" },
            { type: "chart", chart: { from: "leer.pdf#p=1" } }
          ]
        },
        {}
      ))!
    ) as { success: boolean; warning?: string };
    expect(result.success).toBe(true);
    expect(result.warning).toContain("no table found");
  }, 60_000);

  it("prints the same document spec to PDF (Chromium), re-readable by the document plane", async () => {
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        corpus.root,
        {
          title: "Kostenbericht",
          format: "pdf",
          path: "bericht",
          pageNumber: true,
          blocks: [
            { type: "heading", text: "Kostenbericht 2025" },
            {
              type: "paragraph",
              runs: [
                { text: "Lizenzen: " },
                { text: "13.800 €", bold: true, footnote: "Lizenzen.xlsx · Kosten!C5" }
              ]
            },
            {
              type: "table",
              table: {
                columns: ["Posten", "2025"],
                rows: [
                  ["Lizenzen", 13800],
                  ["Hardware", 7200]
                ]
              }
            },
            {
              type: "chart",
              chart: {
                type: "pie",
                title: "Anteile",
                data: [
                  { label: "Lizenzen", value: 13800 },
                  { label: "Hardware", value: 7200 }
                ]
              }
            }
          ]
        },
        {}
      ))!
    ) as { success: boolean; format: string; path: string; warning?: string };
    expect(result).toMatchObject({ success: true, format: "pdf" });
    expect(result.path).toMatch(/bericht\.pdf$/);
    const file = path.resolve(corpus.root, result.path);
    const { readFile } = await import("node:fs/promises");
    expect((await readFile(file)).subarray(0, 4).toString("latin1")).toBe("%PDF");
    const { extractDocumentArtifact } = await import("../document/extract-artifact.js");
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("pdf");
    expect(artifact.text).toContain("Kostenbericht 2025");
    expect(artifact.text).toContain("Lizenzen.xlsx · Kosten!C5");
    expect(artifact.text).toMatch(/13800/);
  }, 60_000);

  it("writes a PDF copy of an HTML artifact next to it", async () => {
    const { handleArtifactTool } = await import("./handlers/artifact-tool-handlers.js");
    const result = JSON.parse(
      (await handleArtifactTool("create_artifact", corpus.root, {
        path: "artifacts/kosten/kosten.html",
        pdf: true,
        content:
          '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kosten</title></head><body><main><h1>Kosten je Jahr</h1><p>Lizenzen 2025: 13800 EUR</p></main></body></html>'
      }))!
    ) as { success: boolean; pdf?: string; writtenPaths: string[] };
    expect(result.success).toBe(true);
    expect(result.pdf).toBe("artifacts/kosten/kosten.pdf");
    expect(result.writtenPaths).toContain("artifacts/kosten/kosten.pdf");
    const { extractDocumentArtifact } = await import("../document/extract-artifact.js");
    const artifact = await extractDocumentArtifact(
      path.join(corpus.root, "artifacts/kosten/kosten.pdf")
    );
    expect(artifact.text).toContain("Kosten je Jahr");
  }, 60_000);
});
