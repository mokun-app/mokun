import { describe, expect, it } from "vitest";

import type { DocumentArtifact, DocumentUnit } from "./types.js";
import { readDocumentWindow } from "./read-window.js";
import { parseDocumentRef, type RefAnchor } from "../../utils/document-ref.js";
import { runWithToolContextBudget } from "../../utils/tool-call-context.js";

function unit(index: number, text: string): DocumentUnit {
  return { kind: "section", index, text, ref: `section=${index}` };
}

function artifact(units: DocumentUnit[]): DocumentArtifact {
  return {
    filename: "memo.docx",
    kind: "word",
    units,
    text: units.map((u) => u.text).join("\n"),
    charCount: units.length,
    truncated: false,
    visionCapable: false,
    extractionOutcome: "complete",
    source: { declaredExtension: "docx", detectedMediaType: "x", sourceBytes: 1 }
  };
}

describe("readDocumentWindow budget", () => {
  const japanese = "契約書の確認".repeat(20);

  it("fits as many Latin units as before", () => {
    const units = [unit(1, "a".repeat(100)), unit(2, "b".repeat(100)), unit(3, "c".repeat(100))];
    const text = readDocumentWindow(artifact(units), { file: "memo.docx", maxChars: 400 });
    expect(text).toContain("a".repeat(100));
    expect(text).toContain("c".repeat(100));
    expect(text).not.toContain("[more:");
  });

  it("stops a Japanese window at the same token cost, not the same character count", () => {
    const units = [unit(1, japanese), unit(2, `${japanese}終`)];
    const text = readDocumentWindow(artifact(units), { file: "memo.docx", maxChars: 500 });
    expect(text).toContain(japanese);
    expect(text).not.toContain("終");
    expect(text).toContain("section=2");
  });

  it("cuts an oversize unit on a grapheme boundary within the budget", () => {
    const family = "👨‍👩‍👧";
    const text = readDocumentWindow(artifact([unit(1, family.repeat(200))]), {
      file: "memo.docx",
      maxChars: 101
    });
    const shown = text.slice(text.indexOf(family), text.indexOf("\n[… unit cut"));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.split(family).join("")).toBe("");
    expect(shown.length / family.length).toBeLessThanOrEqual(20);
  });
});

/** Read by following every continuation ref until a window has none. */
function followChain(doc: DocumentArtifact, maxChars: number): string {
  let anchor: RefAnchor | null = null;
  let seen = "";
  for (let reads = 0; reads < 30; reads++) {
    const text = readDocumentWindow(doc, { file: "memo.docx", anchor, maxChars });
    seen += text;
    const next = /\[more: workspace_read \{"ref":"([^"]+)"\}\]/.exec(text)?.[1];
    if (!next) return seen;
    anchor = parseDocumentRef(next).anchor;
  }
  return seen;
}

describe("readDocumentWindow continuation chain", () => {
  const marks = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf"];

  it("reaches every page of a long document", () => {
    const pages = marks.map((mark, i): DocumentUnit => {
      return { kind: "page", index: i + 1, ref: `p=${i + 1}`, text: `${mark} ${"x".repeat(90)}` };
    });
    const seen = followChain(artifact(pages), 260);
    for (const mark of marks) expect(seen).toContain(mark);
  });

  it("goes on from one sheet to the next", () => {
    const sheets = marks.slice(0, 3).map((mark, i): DocumentUnit => {
      const name = `Blatt${i + 1}`;
      const rows = [1, 2, 3].map((row) => ({
        row,
        ref: `${name}!A${row}`,
        cells: [`${mark}-${row} ${"y".repeat(60)}`]
      }));
      return {
        kind: "sheet",
        index: i + 1,
        title: name,
        ref: `${name}!A1:A3`,
        text: rows.map((r) => r.cells[0]).join("\n"),
        tables: [{ index: i + 1, sheet: name, range: "A1:A3", columns: ["A"], rows }]
      };
    });
    const seen = followChain(artifact(sheets), 200);
    for (const mark of marks.slice(0, 3)) expect(seen).toContain(`${mark}-3`);
  });
});

describe("readDocumentWindow sheet continuation refs", () => {
  function sheet(name: string, quoted: string): DocumentUnit {
    const rows = [1, 2, 3, 4].map((row) => ({
      row,
      ref: `${quoted}!A${row}`,
      cells: [`row-${row} ${"y".repeat(60)}`]
    }));
    return {
      kind: "sheet",
      index: 1,
      title: name,
      ref: quoted ? `${quoted}!A1:A4` : "A1:A4",
      text: rows.map((r) => r.cells[0]).join("\n"),
      tables: [{ index: 1, ...(name ? { sheet: name } : {}), range: "A1:A4", columns: ["A"], rows }]
    };
  }

  /** Follows each announced ref the way a model does: parse the JSON call, parse the ref. */
  function follow(doc: DocumentArtifact): string {
    let anchor: RefAnchor = { kind: "range", range: "A1:A4" };
    if (doc.units[0]!.title) anchor = { ...anchor, sheet: doc.units[0]!.title };
    let seen = "";
    for (let reads = 0; reads < 10; reads++) {
      const text = readDocumentWindow(doc, { file: "plan #2.xlsx", anchor, maxChars: 100 });
      seen += text;
      const call = /\[more: workspace_read (\{.*\})\]/.exec(text)?.[1];
      if (!call) return seen;
      const next = parseDocumentRef((JSON.parse(call) as { ref: string }).ref);
      expect(next.file).toBe("plan #2.xlsx");
      anchor = next.anchor!;
    }
    return seen;
  }

  it.each([
    "Item #",
    "#2 Plan",
    'Say "hi" 100%',
    "Bob's list",
    "Alert!",
    "bilan à côté",
    "売上 #1"
  ])("reaches every row of the sheet %s", (name) => {
    const seen = follow(artifact([sheet(name, `'${name.replace(/'/g, "''")}'`)]));
    expect(seen).not.toContain("Error:");
    expect(seen).toContain("row-4");
  });

  it("continues a single-table file that names no sheet", () => {
    const seen = follow(artifact([sheet("", "")]));
    expect(seen).not.toContain("Error:");
    expect(seen).toContain("row-4");
  });
});

describe("readDocumentWindow window scaling", () => {
  const rows = Array.from({ length: 1_200 }, (_, i) => `row-${i + 1}`).join("\n");
  const shownLines = (budget: number | undefined) =>
    runWithToolContextBudget(budget, () =>
      readDocumentWindow(artifact([unit(1, rows)]), { file: "memo.docx", offset: 1 })
    )
      .split("\n")
      .filter((line) => /^row-\d+$/.test(line)).length;

  it("windows 400 lines at the default window and scales with the live one", () => {
    expect(shownLines(undefined)).toBe(400);
    expect(shownLines(131_072)).toBe(800);
    expect(shownLines(32_768)).toBe(200);
  });
});
