import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "./document/extract-artifact.js";
import { handleArtifactTool } from "./definitions/handlers/artifact-tool-handlers.js";
import { handleDocumentTool } from "./definitions/handlers/document-tool-handlers.js";
import { handlePresentationTool } from "./definitions/handlers/presentation-tool-handlers.js";
import { handleSpreadsheetTool } from "./definitions/handlers/spreadsheet-tool-handlers.js";
import {
  docxSpecNoteUnits,
  docxXmlNoteUnits,
  scanTypedNoteMarkers,
  typedNoteMarkers,
  typedNoteMarkerSummary
} from "./office-qa-typed-notes.js";
import { evaluateSimpleFormula } from "./xlsx-formula-eval.js";
import path from "node:path";

async function validate(root: string, file: string) {
  return JSON.parse((await handleArtifactTool("validate_artifact", root, { path: file }))!) as {
    success: boolean;
    valid: boolean;
    office: {
      inventory: Record<string, number>;
      expected?: Record<string, number>;
      findings: Array<{ code: string; severity: string }>;
    };
  };
}

describe("simple formula results", () => {
  const grid: Record<string, number> = { "2:2": 1000, "3:2": 2000, "4:2": 3000, "2:3": 0.19 };
  const lookup = (row: number, col: number) => grid[`${row}:${col}`];
  it("computes arithmetic, ranges and the common functions", () => {
    expect(evaluateSimpleFormula("SUM(B2:B4)", lookup)).toBe(6000);
    expect(evaluateSimpleFormula("=AVERAGE(B2:B4)*C2", lookup)).toBe(380);
    expect(evaluateSimpleFormula("ROUND(B3/3, 2)", lookup)).toBe(666.67);
    expect(evaluateSimpleFormula("MAX(B2:B4)-MIN(B2:B4)", lookup)).toBe(2000);
    // Excel binds unary minus tighter than ^: -(3000)^2 = +9e6.
    expect(evaluateSimpleFormula("-(B2+B3)^2/1e6", lookup)).toBe(9);
  });
  it("refuses what it cannot compute instead of guessing", () => {
    expect(evaluateSimpleFormula("Sheet2!A1*2", lookup)).toBeUndefined();
    expect(evaluateSimpleFormula("VLOOKUP(1, A1:B4, 2)", lookup)).toBeUndefined();
    expect(evaluateSimpleFormula("B2/0", lookup)).toBeUndefined();
    expect(evaluateSimpleFormula('IF(B2>1,"a","b")', lookup)).toBeUndefined();
  });
});

describe("validate_artifact Office QA", () => {
  it("caches simple formula results in written workbooks and flags the rest", async () => {
    const root = await makeTempDir("mokun-office-qa-");
    const created = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          title: "Budget",
          path: "artifacts/budget/budget.xlsx",
          sheets: [
            {
              name: "Plan",
              columns: ["Monat", "Budget"],
              rows: [
                ["Jan", 1000],
                ["Feb", 2000],
                ["Summe", { formula: "SUM(B2:B3)" }],
                ["Extern", { formula: "Other!A1*2" }]
              ]
            }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const artifact = await extractDocumentArtifact(path.join(root, created.path));
    expect(artifact.text).toMatch(/Summe \| 3,?000/);
    const report = await validate(root, created.path);
    expect(report.office.inventory.uncachedFormulas).toBe(1);
    expect(report.office.findings.map((f) => f.code)).toEqual(["uncached-formulas"]);
    expect(report.valid).toBe(true);
  });

  it("reports a picture that did not land as a missing spec item", async () => {
    const root = await makeTempDir("mokun-office-qa-");
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Bild",
          path: "artifacts/bild/bild.docx",
          blocks: [
            { type: "paragraph", text: "Text" },
            { type: "image", image: { src: "fehlt.png" } }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const report = await validate(root, created.path);
    expect(report.valid).toBe(false);
    expect(report.office.expected).toMatchObject({ pictures: 1 });
    expect(report.office.findings[0]).toMatchObject({
      code: "missing-pictures",
      severity: "error"
    });
  });

  it("matches a deck's slides and native charts against its spec", async () => {
    const root = await makeTempDir("mokun-office-qa-");
    const created = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Deck",
          path: "artifacts/deck/deck.pptx",
          slides: [
            { layout: "title", title: "Kosten" },
            {
              title: "Je Jahr",
              chart: {
                type: "line",
                categories: ["2024", "2025"],
                series: [{ name: "Kosten", values: [20500, 21000] }]
              }
            }
          ]
        },
        { workspaceRoot: root }
      ))!
    ) as { path: string };
    const report = await validate(root, created.path);
    expect(report.office.inventory).toMatchObject({ slides: 2, charts: 1 });
    expect(report.office.expected).toMatchObject({ slides: 2, charts: 1 });
    expect(report.valid).toBe(true);
    // On macOS the report pages the deck through Quick Look + Chromium: a real
    // render, which outgrows the 30 s default under full-suite load.
  }, 120_000);
});

describe("docx table fidelity (Phase 7)", () => {
  it("keeps number formats, rich cells, widths and merges", async () => {
    const { tableMergePlan } = await import("./document-table-merge.js");
    const plan = tableMergePlan({
      columns: ["A", "B", "C"],
      rows: [
        ["x", 1, 2],
        ["y", 3, 4]
      ],
      mergeCells: [
        { startRow: 1, startCol: 1, endRow: 1, endCol: 2 },
        { startRow: 1, startCol: 0, endRow: 2, endCol: 0 },
        { startRow: 1, startCol: 2, endRow: 2, endCol: 2 }
      ]
    });
    expect(plan.span.get("1:1")).toEqual({ columnSpan: 2, rowSpan: 1 });
    expect(plan.span.get("1:0")).toEqual({ columnSpan: 1, rowSpan: 2 });
    expect(plan.span.has("1:2")).toBe(false); // overlaps the first merge → ignored
    expect([...plan.covered].sort()).toEqual(["1:2", "2:0"]);

    const root = await makeTempDir("mokun-docx-table-");
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Tabelle",
          path: "artifacts/t/t.docx",
          blocks: [
            {
              type: "table",
              table: {
                columns: ["Posten", "2024", "2025"],
                widths: [2, 1, 1],
                rows: [
                  [
                    "Lizenzen",
                    { value: 12500, numFmt: '#,##0.00 "€"' },
                    { value: 13800, numFmt: '#,##0.00 "€"', bold: true, fill: "FFF3C4" }
                  ],
                  [{ value: "Summe (vorläufig)", align: "center" }, "", ""]
                ],
                mergeCells: [{ startRow: 2, startCol: 0, endRow: 2, endCol: 2 }]
              }
            }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const { execFileSync } = await import("node:child_process");
    const xml = execFileSync("unzip", ["-p", path.join(root, created.path), "word/document.xml"], {
      encoding: "utf8"
    });
    expect(xml).toContain("13,800.00 €");
    expect(xml).toContain('<w:gridSpan w:val="3"/>');
    expect(xml).toMatch(/<w:shd [^>]*w:fill="FFF3C4"/);
    expect(xml).toContain("<w:b/>");
    const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));
    expect(grid).toEqual([4500, 2250, 2250]);
  });
});

describe("typed note markers (document text imitating Word footnotes)", () => {
  const units = (texts: Array<string | [string, number]>) =>
    texts.map((entry, index) =>
      typeof entry === "string"
        ? { index, text: entry, footnotes: 0 }
        : { index, text: entry[0], footnotes: entry[1] }
    );

  it("counts [n], superscript and [^n] markers in paragraphs without a Word footnote", () => {
    const scan = scanTypedNoteMarkers(
      units([
        "Das Album erschien 2022.[1] Es folgte eine Tour [2].",
        "Riant liest es als Southern Gothic.¹ Pitchfork sprach von »smoldering Americana«,²",
        "Die Figur stirbt.[^3]",
        "Ohne Marker."
      ])
    );
    expect(scan).toMatchObject({
      markers: 5,
      at: [0, 1, 2],
      samples: ["[1]", "¹", "[^3]"],
      noteLines: [],
      footnotes: 0
    });
  });

  it("does not count years, [0], ranges, [sic], units and exponents", () => {
    const scan = scanTypedNoteMarkers(
      units([
        "Faulkner, Absalom, Absalom! [1936], Neuausgabe 2005 [2024].",
        "Er schrieb [sic] und zitierte [1–3] sowie [1, 2]; das Intervall [0, 1] und arr[0].",
        "Die Halle hat 120 m² und 40 cm³, x² + y² = 1, 10⁶ Hörer, 3 s⁻¹."
      ])
    );
    expect(scan.markers).toBe(0);
  });

  it("reads a marker behind an invisible word joiner and after a word as a marker", () => {
    expect(typedNoteMarkers("verortet.\u2060¹ Danach in The FADER³ – und")).toEqual(["¹", "³"]);
  });

  it("treats a paragraph that starts with a marker as a typed notes-list line", () => {
    const scan = scanTypedNoteMarkers(
      units(["Text.[1]", "[1] Pitchfork, 2022.", "¹ Maicki, The FADER.", "[^2]: Riant, 2024."])
    );
    expect(scan).toMatchObject({ markers: 1, at: [0], noteLines: [1, 2, 3], caretLines: [3] });
  });

  it('reports a "[^n]: …" notes list without any running-text marker; a numbered bibliography stays quiet', () => {
    // Live eval 2026-10-06: 27 "[^54]: …" lines, 0 running-text markers, 45 real footnotes, QA passed.
    const caret = scanTypedNoteMarkers(
      units([
        ["Text.", 45],
        "Ergänzende Fußnoten (54–67)",
        "[^54]: Zur Struktur vgl. Buckley.",
        "⁠[^55]: Vgl. Frith."
      ])
    );
    expect(caret).toMatchObject({ markers: 0, noteLines: [2, 3], caretLines: [2, 3] });
    expect(typedNoteMarkerSummary(caret)).toBe(
      "Typed notes list: 2 paragraph(s) start with \"[^n]\" — the read view's notation for a Word footnote, typed as plain text; the document's 45 Word footnote(s) sit elsewhere. Word neither numbers nor links typed notes."
    );
    expect(typedNoteMarkerSummary(caret, { inventory: true })).toContain(
      "2 paragraph(s) (inventory 2, 3) start with"
    );

    const bibliography = scanTypedNoteMarkers(
      units([
        "Literatur",
        "[1] Smith, J. (2020). Title.",
        "[2] Doe, A. (2021).",
        "¹ Maicki, The FADER."
      ])
    );
    expect(bibliography).toMatchObject({ markers: 0, noteLines: [1, 2, 3], caretLines: [] });
    expect(typedNoteMarkerSummary(bibliography)).toBeUndefined();
  });

  it("does not report a paragraph that carries its own Word footnote, or a document without markers", () => {
    expect(
      scanTypedNoteMarkers(
        units([
          ["Belegt.[1]", 1],
          ["Auch belegt.", 1]
        ])
      ).markers
    ).toBe(0);
    const clean = scanTypedNoteMarkers(units([["Belegt.", 1], "Ohne Beleg."]));
    expect(clean).toMatchObject({ markers: 0, footnotes: 1 });
    expect(typedNoteMarkerSummary(clean)).toBeUndefined();
  });

  it("says where the real footnotes sit when the typed markers point elsewhere", () => {
    // Live eval: 20 {type:"footnote"} blocks under a notes heading, body with typed "¹".
    const scan = scanTypedNoteMarkers(units(["Satz.¹", "Satz.² Weiter.³", ["Fußnoten", 20]]));
    expect(scan).toMatchObject({ markers: 3, at: [0, 1], footnotes: 20, footnoteAt: [2] });
    const summary = typedNoteMarkerSummary(scan, { inventory: true })!;
    expect(summary).toContain(
      '3 like "¹" in 2 paragraph(s) without a Word footnote (inventory 0, 1)'
    );
    expect(summary).toContain("20 Word footnote(s) sit elsewhere (inventory 2)");
  });

  it("builds spec units per paragraph / list item and file units per paragraph", () => {
    expect(
      docxSpecNoteUnits([
        { heading: "Einleitung", level: 1 },
        { paragraph: "Satz.[1]" },
        { runs: [{ text: "Inline " }, { text: "belegt", footnote: "Quelle." }] },
        { bullets: ["[1] Pitchfork", "[2] Paste"] },
        { heading: "Fußnoten", footnotes: ["A", "B"] }
      ])
    ).toEqual([
      { index: 1, text: "Satz.[1]", footnotes: 0 },
      { index: 2, text: "Inline belegt", footnotes: 1 },
      { index: 3, text: "[1] Pitchfork", footnotes: 0 },
      { index: 3, text: "[2] Paste", footnotes: 0 },
      { index: 4, text: "", footnotes: 2 }
    ]);
    const xml =
      '<w:body><w:p><w:r><w:t>Satz.</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t xml:space="preserve">Typed.[2]</w:t></w:r></w:p></w:body>';
    expect(docxXmlNoteUnits(xml)).toEqual([
      { text: "Satz.", footnotes: 1 },
      { text: "Typed.[2]", footnotes: 0 }
    ]);
  });

  it("validate_artifact reports typed markers as a warning and counts real footnotes", async () => {
    const root = await makeTempDir("mokun-office-qa-");
    const typed = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Typed",
          path: "artifacts/n/typed.docx",
          blocks: [
            { type: "paragraph", text: "Das Album erschien 2022.¹" },
            { type: "paragraph", text: "¹ Wikipedia, Preacher's Daughter." }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const typedReport = await validate(root, typed.path);
    expect(typedReport.valid).toBe(true);
    expect(typedReport.office.inventory.footnotes).toBe(0);
    expect(typedReport.office.findings.find((f) => f.code === "typed-note-markers")).toMatchObject({
      severity: "warning"
    });

    const real = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Real",
          path: "artifacts/n/real.docx",
          blocks: [
            {
              type: "paragraph",
              text: "Das Album erschien 2022.",
              footnote: "Wikipedia, Preacher's Daughter."
            }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const realReport = await validate(root, real.path);
    expect(realReport.office.inventory.footnotes).toBe(1);
    expect(realReport.office.findings.map((f) => f.code)).not.toContain("typed-note-markers");

    const caretList = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Caret",
          path: "artifacts/n/caret.docx",
          blocks: [
            { type: "paragraph", text: "Das Album erschien 2022.", footnote: "Wikipedia." },
            { type: "paragraph", text: "[^54]: Zur Struktur vgl. Buckley, S. 23." }
          ]
        },
        {}
      ))!
    ) as { path: string; warning?: string };
    expect(caretList.warning).toContain(
      'Typed notes list: 1 paragraph(s) (inventory 1) start with "[^n]"'
    );
    expect(caretList.warning).toContain("put each on the paragraph it supports");
    const caretReport = await validate(root, caretList.path);
    expect(caretReport.office.findings.find((f) => f.code === "typed-note-markers")).toMatchObject({
      severity: "warning"
    });
  });
});
