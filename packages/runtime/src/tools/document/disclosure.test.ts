import { describe, expect, it } from "vitest";

import {
  buildDocumentOutline,
  discloseDocumentArtifact,
  discloseTabularHead,
  joinDocumentUnits,
  resolveDisclosureBudgets
} from "./disclosure.js";
import { tableToMarkdown } from "./table-render.js";
import type { DocumentArtifact, DocumentTable, DocumentUnit } from "./types.js";
import { countTokens } from "../../utils/tokenizer.js";

function makeArtifact(overrides?: Partial<DocumentArtifact>): DocumentArtifact {
  const units = overrides?.units ?? [
    { kind: "slide" as const, index: 1, title: "Agenda", text: "Welcome to the deck." },
    {
      kind: "slide" as const,
      index: 2,
      title: "Revenue",
      text: "Q1 revenue grew 12% year over year with strong enterprise demand."
    },
    {
      kind: "slide" as const,
      index: 3,
      title: "Roadmap",
      text: "Ship vision document plane, then spreadsheet query tools."
    }
  ];
  const text = joinDocumentUnits(units);
  return {
    filename: "pitch.pptx",
    kind: "presentation",
    units,
    text,
    charCount: text.length,
    truncated: false,
    visionCapable: true,
    extractionOutcome: "complete",
    source: {
      declaredExtension: ".pdf",
      detectedMediaType: "application/pdf",
      sourceBytes: 1
    },
    ...overrides
  };
}

describe("document disclosure", () => {
  it("inlines short documents fully", () => {
    const artifact = makeArtifact();
    const result = discloseDocumentArtifact(artifact);
    expect(result.disclosed).toBe(false);
    expect(result.text).toContain("[Slide 1");
    expect(result.text).toContain("[Slide 3");
  });

  it("never inlines tabular data — outline + shape preview only", () => {
    // 332 KB bank-CSV class: even a "small" spreadsheet body is analysis input.
    const rows = Array.from(
      { length: 200 },
      (_, i) => `2026-0${(i % 9) + 1}-0${(i % 8) + 1};VISA ALDI;${(i * 1.19).toFixed(2)};EUR`
    ).join("\n");
    const units = [{ kind: "sheet" as const, index: 1, title: "kontoumsaetze.csv", text: rows }];
    const artifact = makeArtifact({
      filename: "kontoumsaetze.csv",
      kind: "spreadsheet",
      units,
      text: joinDocumentUnits(units)
    });
    const result = discloseDocumentArtifact(artifact);
    expect(result.disclosed).toBe(true);
    // Shape, not rows: the outline stays, the row dump does not. How to
    // analyze it is the attachment manifest's job, not the data block's.
    expect(result.text).toContain("kind: spreadsheet");
    expect(result.text).not.toContain("run_analysis");
    expect(result.text).not.toContain("VISA");
    expect(result.text.length).toBeLessThan(3_000);
  });

  it("treats root-array JSON record datasets as tabular (outline, not inline)", () => {
    const records = Array.from({ length: 500 }, (_, i) =>
      JSON.stringify({ id: i, item: `widget-${i}`, price: i * 2 })
    ).join(",\n");
    const units = [
      { kind: "body" as const, index: 1, title: "export.json", text: `[\n${records}\n]` }
    ];
    const artifact = makeArtifact({
      filename: "export.json",
      kind: "text",
      units,
      text: joinDocumentUnits(units)
    });
    const result = discloseDocumentArtifact(artifact);
    expect(result.disclosed).toBe(true);
    expect(result.text).toContain("export.json");
    expect(result.text).not.toContain("widget-450");
  });

  it("keeps root-object JSON (configs) and scalar arrays fully inlined", () => {
    const configUnits = [
      {
        kind: "body" as const,
        index: 1,
        title: "config.json",
        text: '{\n  "name": "mokun",\n  "version": "1.0.0",\n  "tags": ["a", "b"]\n}'
      }
    ];
    const config = makeArtifact({
      filename: "config.json",
      kind: "text",
      units: configUnits,
      text: joinDocumentUnits(configUnits)
    });
    const configResult = discloseDocumentArtifact(config);
    expect(configResult.disclosed).toBe(false);
    expect(configResult.text).toContain('"name": "mokun"');

    const scalarUnits = [
      { kind: "body" as const, index: 1, title: "ids.json", text: "[1, 2, 3, 4, 5]" }
    ];
    const scalar = makeArtifact({
      filename: "ids.json",
      kind: "text",
      units: scalarUnits,
      text: joinDocumentUnits(scalarUnits)
    });
    expect(discloseDocumentArtifact(scalar).disclosed).toBe(false);
  });

  it("discloses long documents as outline + as many leading units as fit", () => {
    const longBody = "x".repeat(resolveDisclosureBudgets().inlineThreshold * 5);
    const units = [
      { kind: "page" as const, index: 1, title: "Intro", text: longBody },
      { kind: "page" as const, index: 2, title: "Body", text: longBody },
      { kind: "page" as const, index: 3, title: "Appendix", text: longBody },
      { kind: "page" as const, index: 4, title: "More", text: longBody },
      { kind: "page" as const, index: 5, title: "End", text: longBody }
    ];
    const artifact = makeArtifact({
      filename: "report.pdf",
      kind: "pdf",
      units,
      text: joinDocumentUnits(units),
      visionCapable: true
    });
    const result = discloseDocumentArtifact(artifact);
    expect(result.disclosed).toBe(true);
    expect(result.text).toContain("kind: pdf");
    expect(result.text).toContain("- page 1: Intro");
    // Not every unit fits; tool affordances live in the manifest, never
    // inside the untrusted data block.
    expect(result.disclosedUnitCount!).toBeLessThan(units.length);
    expect(result.text).not.toContain("workspace_read");
  });

  it("fills a larger budget with more leading units (window-scaled)", () => {
    const body = "y".repeat(2_000);
    const units = Array.from({ length: 30 }, (_, index) => ({
      kind: "page" as const,
      index: index + 1,
      title: `P${index + 1}`,
      text: body
    }));
    const artifact = makeArtifact({
      filename: "long.pdf",
      kind: "pdf",
      units,
      text: joinDocumentUnits(units)
    });
    const small = discloseDocumentArtifact(artifact, {
      tokenBudget: 3_000,
      inlineThreshold: 3_000
    });
    const large = discloseDocumentArtifact(artifact, {
      tokenBudget: 12_000,
      inlineThreshold: 3_000
    });
    expect(small.disclosedUnitCount!).toBeGreaterThan(0);
    expect(large.disclosedUnitCount!).toBeGreaterThan(small.disclosedUnitCount!);
    expect(large.disclosedUnitCount!).toBeLessThan(30);
  });

  it("builds an outline with vision hint", () => {
    const outline = buildDocumentOutline(makeArtifact());
    expect(outline).toContain("vision: available");
    expect(outline).toContain("slide 2: Revenue");
  });
});

describe("discloseTabularHead", () => {
  function sheetArtifact(rowCount: number): DocumentArtifact {
    const rows = [
      { row: 1, ref: "Daten!A1:C1", cells: ["id", "item", "amount"] },
      ...Array.from({ length: rowCount }, (_, i) => ({
        row: i + 2,
        ref: `Daten!A${i + 2}:C${i + 2}`,
        cells: [String(i + 1), `item-${i + 1}`, String((i + 1) * 7)]
      }))
    ];
    const table: DocumentTable = {
      sheet: "Daten",
      range: `A1:C${rowCount + 1}`,
      index: 1,
      columns: ["A", "B", "C"],
      rows,
      headerRow: 1,
      headers: ["id", "item", "amount"]
    };
    const units: DocumentUnit[] = [
      {
        kind: "sheet",
        index: 1,
        title: "Daten",
        ref: `Daten!A1:C${rowCount + 1}`,
        text: tableToMarkdown(table),
        tables: [table]
      }
    ];
    return makeArtifact({
      filename: "daten.xlsx",
      kind: "spreadsheet",
      units,
      text: joinDocumentUnits(units)
    });
  }

  it("shows the outline, the addressed header and the first rows of a sheet too large to disclose whole", () => {
    const head = discloseTabularHead(sheetArtifact(2_000), 1_500);
    expect(head).toContain("- sheet 1: Daten");
    expect(head).toContain("[Sheet 1: Daten · #Daten!A1:C2001]");
    expect(head).toContain("| Row | A | B | C |");
    expect(head).toContain("| 1 | id | item | amount |");
    expect(head).toContain("| 2 | 1 | item-1 | 7 |");
    expect(head).toMatch(/\(\d+ more non-empty row\(s\)\)/);
    expect(countTokens(head)).toBeLessThanOrEqual(1_500);
  });

  it("shrinks the head to the budget and keeps the outline when no row fits", () => {
    const artifact = sheetArtifact(2_000);
    const outlineOnly = discloseTabularHead(
      artifact,
      countTokens(buildDocumentOutline(artifact)) + 5
    );
    expect(outlineOnly).toBe(buildDocumentOutline(artifact));
  });
});

describe("resolveDisclosureBudgets", () => {
  it("uses the same fractions of the core default window when no budget is known", () => {
    expect(resolveDisclosureBudgets()).toEqual(resolveDisclosureBudgets(65_536));
    expect(resolveDisclosureBudgets(Number.NaN)).toEqual(resolveDisclosureBudgets(65_536));
    expect(resolveDisclosureBudgets(65_536)).toEqual({
      inlineThreshold: 3_932,
      budget: 7_864,
      tabularInlineLimit: 1_500
    });
  });

  it("scales with the live window", () => {
    expect(resolveDisclosureBudgets(131_072).budget).toBe(15_728);
    expect(resolveDisclosureBudgets(131_072).inlineThreshold).toBe(7_864);
    expect(resolveDisclosureBudgets(131_072).tabularInlineLimit).toBe(3_000);
  });

  it("lets a tabular attachment show more of its leading sheets on a larger window", () => {
    const units = [1, 2, 3].map((index) => ({
      kind: "sheet" as const,
      index,
      title: `sheet-${index}`,
      text: Array.from({ length: 150 }, (_, row) => `row ${row} value ${row * index}`).join("\n")
    }));
    const artifact = makeArtifact({
      filename: "ledger.xlsx",
      kind: "spreadsheet",
      units,
      text: joinDocumentUnits(units)
    });
    const shown = (window?: number) => {
      const budgets = resolveDisclosureBudgets(window);
      return (
        discloseDocumentArtifact(artifact, {
          tokenBudget: budgets.budget,
          tabularInlineLimit: budgets.tabularInlineLimit
        }).disclosedUnitCount ?? 0
      );
    };
    expect(shown()).toBe(shown(65_536));
    expect(shown(131_072)).toBeGreaterThan(shown(65_536));
  });
});
