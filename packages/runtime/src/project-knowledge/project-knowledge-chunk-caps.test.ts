/**
 * Chunk caps are bounded work and reported: chunking stops at its cap instead
 * of computing everything, and a file the cap cut short says how much it kept.
 */
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { DocumentArtifact, DocumentTable, DocumentUnit } from "../tools/document/types.js";
import { CooperativeSlice, runSteps } from "../utils/cooperative-slice.js";
import { countTokens } from "../utils/tokenizer.js";
import {
  chunkCapLimitation,
  chunkForKind,
  chunkSourceByDefinitionsSteps,
  MAX_CODE_CHUNKS
} from "./project-knowledge-chunking.js";
import {
  CARD_EXTRACT_CHARS,
  chunkDocumentArtifactSteps,
  MAX_DOCUMENT_CHUNKS
} from "./project-knowledge-document-chunks.js";
import {
  CHUNK_TARGET_TOKENS,
  chunkTextSteps,
  MAX_TEXT_CHUNKS
} from "./project-knowledge-text-chunks.js";

const chunkText = (text: string, maxChunks?: number) => runSteps(chunkTextSteps(text, maxChunks));
const chunkDocumentArtifact = (artifact: DocumentArtifact, label: string) =>
  runSteps(chunkDocumentArtifactSteps(artifact, label));
const chunkSourceByDefinitions = (
  source: string,
  definitions: Array<{ lineIndex: number; text: string }>
) => runSteps(chunkSourceByDefinitionsSteps(source, definitions));

const paragraph = (i: number) =>
  `Abschnitt ${i}: Die Wartung der Serverraumtechnik wird jährlich durch die Haustechnik geprüft, ` +
  `dokumentiert und mit der Kostenstelle ${1000 + (i % 40)} abgerechnet. Rückfragen an Frau Beispiel.`;

const prose = (count: number) => Array.from({ length: count }, (_, i) => paragraph(i)).join("\n\n");

describe("chunkText", () => {
  it("is not truncated, and independent of the cap, while the text fits", () => {
    const text = prose(120);
    const bounded = chunkText(text);
    expect(bounded.truncated).toBe(false);
    expect(bounded.coveredShare).toBe(1);
    expect(bounded.chunks.length).toBeGreaterThan(3);
    expect(bounded.chunks.length).toBeLessThan(MAX_TEXT_CHUNKS);
    expect(chunkText(text, 10_000).chunks).toEqual(bounded.chunks);
    for (const chunk of bounded.chunks)
      expect(countTokens(chunk)).toBeLessThanOrEqual(CHUNK_TARGET_TOKENS);
  });

  it("stops at the cap and reports the share the kept chunks reach", () => {
    const text = prose(2_000);
    const all = chunkText(text, 10_000);
    expect(all.chunks.length).toBeGreaterThan(40);

    const capped = chunkText(text, 20);
    expect(capped.chunks).toEqual(all.chunks.slice(0, 20));
    expect(capped.truncated).toBe(true);
    const expected = 20 / all.chunks.length;
    expect(capped.coveredShare).toBeGreaterThan(expected * 0.8);
    expect(capped.coveredShare).toBeLessThan(expected * 1.25);
  });

  it("does not call a text truncated whose chunk count equals the cap", () => {
    const text = prose(300);
    const count = chunkText(text, 10_000).chunks.length;
    const exact = chunkText(text, count);
    expect(exact.chunks).toHaveLength(count);
    expect(exact.truncated).toBe(false);
    expect(chunkText(text, count - 1).truncated).toBe(true);
  });

  it("splits an oversize paragraph and keeps counting its share inside the cap", () => {
    const text = `${prose(30)}\n\n${Array.from({ length: 4_000 }, (_, i) => paragraph(i)).join(" ")}\n\n${prose(30)}`;
    const all = chunkText(text, 10_000);
    const capped = chunkText(text, all.chunks.length - 10);
    expect(capped.chunks).toEqual(all.chunks.slice(0, all.chunks.length - 10));
    expect(capped.truncated).toBe(true);
    expect(capped.coveredShare).toBeGreaterThan(0.9);
    expect(capped.coveredShare).toBeLessThan(1);
  });

  it("returns the cap of chunks from a multi-megabyte single-line blob", () => {
    // ~1.6M tokens in one paragraph: chunking all of it is minutes of CPU.
    const text = JSON.stringify({ attachment: randomBytes(1_800_000).toString("base64") });
    const bounded = chunkText(text);
    expect(bounded.chunks).toHaveLength(MAX_TEXT_CHUNKS);
    expect(bounded.truncated).toBe(true);
    expect(bounded.coveredShare).toBeGreaterThan(0.02);
    expect(bounded.coveredShare).toBeLessThan(0.2);
  });

  it("yields nothing for blank text", () => {
    expect(chunkText("  \n\n ")).toEqual({ chunks: [], truncated: false, coveredShare: 1 });
  });

  it("pauses between paragraphs, so a long text is never one stretch of work", () => {
    const steps = chunkTextSteps(prose(600));
    let pauses = 0;
    while (!steps.next().done) pauses += 1;
    expect(pauses).toBeGreaterThanOrEqual(600);
  });
});

describe("chunkCapLimitation", () => {
  it("names the kept chunks, a rounded estimate of the total and the share", () => {
    expect(chunkCapLimitation(2_000, 0.134, "content")).toBe(
      "Only the first 2,000 of about 14,900 passages were indexed (13 % of the content)."
    );
    expect(chunkCapLimitation(400, 0.068, "text")).toBe(
      "Only the first 400 of about 5,880 passages were indexed (7 % of the text)."
    );
  });

  it("keeps a cut file from reading as complete or empty", () => {
    expect(chunkCapLimitation(400, 0.0004, "text")).toContain("(<1 % of the text)");
    expect(chunkCapLimitation(400, 0.996, "text")).toContain("(99 % of the text)");
    expect(chunkCapLimitation(400, 0, "text")).toBe("Only the first 400 passages were indexed.");
  });
});

function sheet(rowCount: number, title: string): DocumentUnit {
  const headers = ["Datum", "Konto", "Betrag", "Kostenstelle", "Buchungstext"];
  const rows: DocumentTable["rows"] = [{ row: 1, ref: `${title}!A1:E1`, cells: headers }];
  for (let i = 0; i < rowCount; i += 1) {
    const row = i + 2;
    rows.push({
      row,
      ref: `${title}!A${row}:E${row}`,
      cells: [
        `2025-03-${String((i % 28) + 1).padStart(2, "0")}`,
        `${4000 + (i % 90)}`,
        `${(i * 37) % 9000},${String(i % 100).padStart(2, "0")}`,
        `KS-${100 + (i % 25)}`,
        `Wartung Standort ${i % 60} Musterfirma GmbH`
      ]
    });
  }
  const table: DocumentTable = {
    sheet: title,
    range: `A1:E${rowCount + 1}`,
    index: 1,
    columns: ["A", "B", "C", "D", "E"],
    headerRow: 1,
    headers,
    rows
  };
  return {
    kind: "sheet",
    index: 1,
    title,
    text: "",
    ref: `${title}!A1:E${rowCount + 1}`,
    tables: [table]
  };
}

function artifactOf(kind: DocumentArtifact["kind"], units: DocumentUnit[]): DocumentArtifact {
  const text = units.map((unit) => unit.text).join("\n\n");
  return {
    filename: "Beispiel",
    kind,
    units,
    text,
    charCount: text.length,
    truncated: false,
    visionCapable: false,
    extractionOutcome: "complete",
    source: { declaredExtension: "csv", detectedMediaType: "text/csv", sourceBytes: text.length }
  };
}

function percentOf(limitation: string | undefined): number {
  return Number(/\((\d+) % of the/.exec(limitation ?? "")?.[1]);
}

describe("chunkDocumentArtifact", () => {
  it("reports no limitation for a document below its caps", () => {
    const { chunks, limitation } = chunkDocumentArtifact(
      artifactOf("spreadsheet", [sheet(200, "Buchungen")]),
      "Buchungen.csv"
    );
    expect(limitation).toBeUndefined();
    expect(chunks[0]?.kind).toBe("card");
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.length).toBeLessThan(MAX_DOCUMENT_CHUNKS);
  });

  it("keeps the document cap and says how much of a long table it covers", () => {
    const rowCount = 60_000;
    const { chunks, limitation } = chunkDocumentArtifact(
      artifactOf("spreadsheet", [sheet(rowCount, "Buchungen")]),
      "Buchungen.csv"
    );
    expect(chunks).toHaveLength(MAX_DOCUMENT_CHUNKS);
    expect(limitation).toMatch(
      /^Only the first 2,000 of about [\d,]+ passages were indexed \(\d+ % of the content\)\.$/
    );

    // The last kept chunk's row range is the ground truth for the share.
    const lastRow = Number(/:E(\d+)$/.exec(chunks.at(-1)!.ref ?? "")?.[1]);
    expect(Math.abs(percentOf(limitation) - (lastRow / (rowCount + 1)) * 100)).toBeLessThanOrEqual(
      2
    );
    const estimate = Number(/of about ([\d,]+) passages/.exec(limitation!)![1]!.replace(/,/g, ""));
    expect(estimate).toBeGreaterThan(MAX_DOCUMENT_CHUNKS * 2);
  });

  it("caps one long text at its unit cap and reports it", () => {
    const text = prose(40_000);
    const body: DocumentUnit = { kind: "body", index: 1, text };
    const { chunks, limitation } = chunkDocumentArtifact(
      artifactOf("text", [body]),
      "Protokolle.txt"
    );
    expect(chunks).toHaveLength(1 + MAX_TEXT_CHUNKS);
    expect(limitation).toMatch(
      /^Only the first 401 of about [\d,]+ passages were indexed \(\d+ % of the content\)\.$/
    );
    expect(percentOf(limitation)).toBeLessThan(25);
  });

  it("still reads the units after one that hit its text cap", () => {
    const long: DocumentUnit = {
      kind: "section",
      index: 1,
      title: "Anhang A",
      text: prose(20_000)
    };
    const short: DocumentUnit = { kind: "section", index: 2, title: "Anhang B", text: prose(5) };
    const { chunks, limitation } = chunkDocumentArtifact(
      artifactOf("word", [long, short]),
      "Vertrag.docx"
    );
    expect(chunks.some((chunk) => chunk.heading === "Anhang B")).toBe(true);
    expect(limitation).toBeDefined();
  });

  it("drops later sheets once the document cap is spent and counts them as uncovered", () => {
    const { chunks, limitation } = chunkDocumentArtifact(
      artifactOf("spreadsheet", [sheet(60_000, "Buchungen"), sheet(3_000, "Kostenstellen")]),
      "Jahr.xlsx"
    );
    expect(chunks).toHaveLength(MAX_DOCUMENT_CHUNKS);
    expect(chunks.some((chunk) => chunk.heading === "Kostenstellen")).toBe(false);
    // The second sheet's rows are in the denominator: 63,000 rows, not 60,000.
    const lastRow = Number(/:E(\d+)$/.exec(chunks.at(-1)!.ref ?? "")?.[1]);
    expect(Math.abs(percentOf(limitation) - (lastRow / 63_002) * 100)).toBeLessThanOrEqual(2);
  });
});

/** The card's extract line of a document, absent when the card has none. */
function extractOf(units: DocumentUnit[]): string | undefined {
  const { chunks } = chunkDocumentArtifact(artifactOf("text", units), "Notiz.txt");
  return chunks[0]!.text
    .split("\n")
    .find((line) => line.startsWith("Extract: "))
    ?.slice("Extract: ".length);
}

/** The extract as collapsing every unit's prose whole would give it. */
function wholeTextExtract(units: DocumentUnit[]): string | undefined {
  const proseOf = (unit: DocumentUnit) =>
    unit.tables?.length
      ? unit.text
          .split("\n")
          .filter((line) => !line.trim().startsWith("|"))
          .join("\n")
      : unit.text;
  const flat = units
    .map(proseOf)
    .join("\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CARD_EXTRACT_CHARS);
  return flat || undefined;
}

describe("the file card's extract", () => {
  const unit = (text: string, index = 1, tables?: DocumentTable[]): DocumentUnit => ({
    kind: "section",
    index,
    text,
    ...(tables ? { tables } : {})
  });

  it("is the head of the whitespace-collapsed prose, however much whitespace comes first", () => {
    const body = prose(3_000);
    const cases: Record<string, DocumentUnit[]> = {
      "plain prose": [unit(body)],
      "a megabyte of blanks in front": [unit(`${" \n\t".repeat(400_000)}${body}`)],
      "blanks inside the first window": [
        unit(`${" ".repeat(9_000)}Anfang${" ".repeat(9_000)}${body}`)
      ],
      "an empty first unit": [unit("  \n "), unit(body, 2)],
      "short units": [unit("Eins", 1), unit("Zwei  Drei", 2), unit("", 3), unit("Vier", 4)],
      "only blanks": [unit(" \n\t ")],
      "a table's markdown twin around notes": [
        unit(`Notiz vorab\n| a | b |\n|---|---|\n| 1 | 2 |\nNotiz danach ${body}`, 1, [
          sheet(3, "T").tables![0]!
        ])
      ]
    };
    for (const [name, units] of Object.entries(cases)) {
      expect(extractOf(units), name).toBe(wholeTextExtract(units));
    }
  });

  it("lists the first row labels of a long sheet even when thousands of numbered rows come first", () => {
    const long = sheet(9_000, "Konten");
    const table = long.tables![0]!;
    for (const row of table.rows.slice(1)) row.cells[0] = String(row.row);
    table.rows[8_500]!.cells[0] = "Miete";
    table.rows[8_600]!.cells[0] = "Strom";
    const { chunks } = chunkDocumentArtifact(artifactOf("spreadsheet", [long]), "Konten.xlsx");
    expect(chunks[0]!.text).toContain("rows: Miete, Strom");
  });
});

describe("code and prose chunkers report their caps", () => {
  const functions = (count: number) =>
    Array.from(
      { length: count },
      (_, i) => `export function rate${i}(value: number): number {\n  return value * ${i + 2};\n}\n`
    ).join("\n");

  it("cuts symbol chunking at the code cap and names the covered lines", () => {
    const source = functions(MAX_CODE_CHUNKS + 100);
    const lines = source.split("\n");
    const definitions = lines.flatMap((text, lineIndex) =>
      text.startsWith("export function") ? [{ lineIndex, text }] : []
    );
    const { chunks, truncated, coveredShare } = chunkSourceByDefinitions(source, definitions);
    expect(chunks).toHaveLength(MAX_CODE_CHUNKS);
    expect(truncated).toBe(true);
    expect(coveredShare).toBeGreaterThan(0.7);
    expect(coveredShare).toBeLessThan(0.9);

    const below = chunkSourceByDefinitions(functions(5), definitions.slice(0, 5));
    expect(below.truncated).toBe(false);
    expect(below.coveredShare).toBe(1);
  });

  it("carries the code cap into the file's limitation", async () => {
    const dir = await makeTempDir("mokun-cap-");
    const file = path.join(dir, "rates.ts");
    const source = functions(MAX_CODE_CHUNKS + 100);
    await writeFile(file, source, "utf8");
    const { chunks, limitation } = await chunkForKind("code", file, source, new CooperativeSlice());
    expect(chunks).toHaveLength(MAX_CODE_CHUNKS);
    expect(limitation).toMatch(/passages were indexed \(\d+ % of the lines\)\.$/);
  });

  it("carries the prose cap of a file without a parser into its limitation", async () => {
    const { chunks, limitation } = await chunkForKind(
      "code",
      "notes.unknownlang",
      prose(30_000),
      new CooperativeSlice()
    );
    expect(chunks).toHaveLength(MAX_TEXT_CHUNKS);
    expect(limitation).toMatch(
      /^Only the first 400 of about [\d,]+ passages were indexed \(\d+ % of the text\)\.$/
    );

    const small = await chunkForKind("document", "notes.md", prose(4), new CooperativeSlice());
    expect(small.limitation).toBeUndefined();
  });
});
