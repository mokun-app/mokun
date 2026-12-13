/**
 * Cowork folder fixture corpus.
 *
 * Generated, small, deterministic — this module IS the committed generator:
 * tests build the folder into a temp dir instead of committing binaries.
 * Every file exercises a known F2/F3 defect class; `expect` values in the
 * tests below the corpus are the acceptance facts ("find the 2025 license
 * costs" → Lizenzen.xlsx · Kosten!C5 = 13,800.00 €).
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { readImageInfo } from "../image-size.js";
import { buildMinimalPdf, type PdfPageSpec } from "./minimal-pdf.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

export interface CoworkCorpus {
  root: string;
  files: Record<"xlsx" | "csv" | "pdf" | "pptx" | "docx" | "mixedPdf" | "buildNote", string>;
  /** The mixed text+scan PDF could be built (needs gs + sips). */
  hasScan: boolean;
}

// Structural views of the ExcelJS / pptxgenjs surface this fixture drives
// (the repo's ExcelJS shim types are read-oriented; no `any`).
interface FixtureSheet {
  mergeCells(range: string): void;
  getCell(ref: string): { value: unknown; numFmt: string };
  getRow(row: number): { values: unknown[]; hidden: boolean };
  getColumn(col: number): { hidden: boolean };
}
interface FixtureWorkbook {
  addWorksheet(name: string, options?: { state: string }): FixtureSheet;
  xlsx: { writeFile(file: string): Promise<void> };
}
interface FixtureSlide {
  addText(text: string, options: Record<string, unknown>): void;
  addNotes(text: string): void;
  addTable(rows: Array<Array<{ text: string }>>, options: Record<string, unknown>): void;
  addChart(type: string, data: unknown[], options: Record<string, unknown>): void;
}
interface FixtureDeck {
  ChartType: { bar: string };
  addSlide(): FixtureSlide;
  write(options: { outputType: "nodebuffer" }): Promise<unknown>;
}

async function writeXlsx(file: string): Promise<void> {
  const ExcelJS = ((await import("@excel.js/exceljs")) as { default?: unknown }).default as {
    Workbook: new () => FixtureWorkbook;
  };
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Kosten");
  sheet.mergeCells("A1:E1");
  sheet.getCell("A1").value = "Kostenübersicht 2024–2025";
  // Row 2 intentionally empty; header on row 3.
  sheet.getRow(3).values = ["Posten", "2024", "2025", "Anteil", "Stand"];
  sheet.getRow(4).values = ["Hardware", 8000, 7200];
  sheet.getCell("A5").value = {
    richText: [{ text: "Lizenz" }, { font: { bold: true }, text: "kosten" }]
  };
  sheet.getCell("B5").value = 12500;
  sheet.getCell("C5").value = 13800;
  for (const ref of ["B4", "C4", "B5", "C5"]) sheet.getCell(ref).numFmt = '#,##0.00 "€"';
  sheet.getCell("D5").value = 0.19;
  sheet.getCell("D5").numFmt = "0%";
  sheet.getCell("E5").value = new Date(Date.UTC(2025, 2, 31));
  sheet.getCell("E5").numFmt = "dd.mm.yyyy";
  sheet.getCell("A6").value = "Quote";
  sheet.getCell("B6").value = { error: "#DIV/0!" };
  sheet.getRow(6).hidden = true;
  sheet.getCell("A7").value = "Summe";
  sheet.getCell("B7").value = { formula: "B4+B5", result: 20500 };
  sheet.getCell("C7").value = { formula: "C4+C5" };
  sheet.getCell("A8").value = { text: "Portal", hyperlink: "https://example.com/lizenzen" };
  sheet.getColumn(6).hidden = true;
  sheet.getCell("F3").value = "intern";
  const hidden = workbook.addWorksheet("Intern", { state: "hidden" });
  hidden.getRow(1).values = ["Notiz", "Rabatt"];
  hidden.getRow(2).values = ["Rahmenvertrag", 0.05];
  const plan = workbook.addWorksheet("Plan 2026");
  plan.getRow(1).values = ["Monat", "Budget"];
  for (let m = 1; m <= 12; m++)
    plan.getRow(m + 1).values = [`2026-${String(m).padStart(2, "0")}`, 1000 * m];
  await workbook.xlsx.writeFile(file);
}

/** Windows-1252 CSV, `;` separator, decimal comma — a German bank-style export. */
async function writeCsv(file: string): Promise<void> {
  const text = [
    "Datum;Empfänger;Betrag",
    "02.01.2025;Softwarehaus GmbH;1.234,50",
    "15.01.2025;Bürobedarf AG;89,90",
    '20.01.2025;"Müller; Söhne";-12,00'
  ].join("\r\n");
  await writeFile(file, encodeCp1252(text));
}

function encodeCp1252(text: string): Buffer {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    bytes.push(code === 0x20ac ? 0x80 : code <= 0xff ? code : 0x3f);
  }
  return Buffer.from(bytes);
}

/** Two-column prose page with a table, then a short second page. */
async function writeTextPdf(file: string): Promise<void> {
  const left = [
    "Der Jahresbericht fasst die",
    "Ausgaben fuer Software und",
    "Hardware zusammen. Die Kosten",
    "fuer Lizenzen stiegen deutlich",
    "gegenueber dem Vorjahr an und",
    "werden im Budget beruecksichtigt."
  ];
  const right = [
    "The annual report also covers",
    "maintenance agreements with the",
    "main vendors. Renewal dates are",
    "tracked by the procurement team",
    "and reviewed every quarter to",
    "avoid unplanned license costs."
  ];
  const texts = [
    { x: 72, y: 740, size: 16, text: "Jahresbericht 2025" },
    ...left.map((text, i) => ({ x: 72, y: 700 - i * 14, text })),
    ...right.map((text, i) => ({ x: 330, y: 700 - i * 14, text })),
    { x: 72, y: 560, size: 12, text: "Kostenstellen" },
    { x: 72, y: 530, text: "Posten" },
    { x: 250, y: 530, text: "2024" },
    { x: 400, y: 530, text: "2025" },
    { x: 72, y: 514, text: "Lizenzen" },
    { x: 250, y: 514, text: "12.500" },
    { x: 400, y: 514, text: "13.800" },
    { x: 72, y: 498, text: "Wartung" },
    { x: 250, y: 498, text: "4.100" },
    { x: 400, y: 498, text: "4.350" }
  ];
  await writeFile(
    file,
    buildMinimalPdf([
      { texts },
      { texts: [{ x: 72, y: 740, text: "Anhang: Vertragsliste siehe Vertrag.docx" }] }
    ])
  );
}

/**
 * One page of text as a scanned image (pdf.js in Chromium renders it, sharp
 * makes a JPEG): only OCR can read it. Null when this machine cannot render.
 */
export async function scannedPage(
  texts: NonNullable<PdfPageSpec["texts"]>,
  scratch: string
): Promise<{ jpeg: { bytes: Buffer; width: number; height: number } } | null> {
  await mkdir(scratch, { recursive: true });
  const source = path.join(
    scratch,
    `scan-source-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`
  );
  await writeFile(source, buildMinimalPdf([{ texts }]));
  const { rasterizePdfInBrowser } = await import("../../browser-verify/render-export.js");
  const rendered = await rasterizePdfInBrowser(await readFile(source), [1], { dpi: 150 }).catch(
    (error: unknown) => {
      noteSuppressedError("cowork-corpus.scannedPage", error, "probe");
      return null;
    }
  );
  if (!rendered?.[0]) return null;
  const { default: sharp } = await import("sharp");
  const bytes = await sharp(rendered[0].png).jpeg({ quality: 90 }).toBuffer();
  const info = readImageInfo(bytes);
  if (info?.type !== "jpg") return null;
  return { jpeg: { bytes, width: info.width, height: info.height } };
}

/** Page 1 text layer, page 2 a scanned image of German text (rendered by pdf.js in Chromium, JPEG via sharp). */
async function writeMixedPdf(file: string, scratch: string): Promise<boolean> {
  const cover = { texts: [{ x: 72, y: 740, size: 14, text: "Deckblatt: Rechnungen 2025" }] };
  const scan = await scannedPage(
    [
      { x: 60, y: 700, size: 22, text: "Rechnung Nr. 4711" },
      { x: 60, y: 650, size: 18, text: "Wartungsvertrag Server" },
      { x: 60, y: 610, size: 18, text: "Gesamtbetrag 2.450 EUR" }
    ],
    scratch
  );
  await writeFile(file, buildMinimalPdf(scan ? [cover, scan] : [cover]));
  return scan !== null;
}

async function writePptx(file: string): Promise<void> {
  const PptxGenJS = ((await import("pptxgenjs")) as { default?: unknown })
    .default as new () => FixtureDeck;
  const pptx = new PptxGenJS();
  const s1 = pptx.addSlide();
  s1.addText("Budgetplanung 2026", { x: 0.5, y: 0.3, w: 9, h: 1, fontSize: 28 });
  s1.addText("Lizenzkosten steigen um 10 %", { x: 0.5, y: 1.5, w: 9, h: 1 });
  s1.addNotes("Sprechernotiz: Verhandlung mit Anbieter im Q2.");
  const s2 = pptx.addSlide();
  s2.addTable(
    [
      [{ text: "Posten" }, { text: "2025" }, { text: "2026" }],
      [{ text: "Lizenzen" }, { text: "13.800" }, { text: "15.180" }],
      [{ text: "Hardware" }, { text: "7.200" }, { text: "6.900" }]
    ],
    { x: 0.5, y: 1, w: 9 }
  );
  const s3 = pptx.addSlide();
  s3.addChart(
    pptx.ChartType.bar,
    [
      { name: "2025", labels: ["Lizenzen", "Hardware"], values: [13800, 7200] },
      { name: "2026", labels: ["Lizenzen", "Hardware"], values: [15180, 6900] }
    ],
    { x: 0.5, y: 0.5, w: 8, h: 4, showTitle: true, title: "Kosten je Jahr" }
  );
  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  await writeFile(file, buffer);
}

async function writeDocx(file: string): Promise<void> {
  const docx = await import("docx");
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    HeadingLevel,
    Table,
    TableRow,
    TableCell,
    Header,
    Footer,
    FootnoteReferenceRun,
    CommentRangeStart,
    CommentRangeEnd,
    CommentReference
  } = docx;
  const cell = (text: string, columnSpan?: number) =>
    new TableCell({ children: [new Paragraph(text)], ...(columnSpan ? { columnSpan } : {}) });
  const document = new Document({
    comments: {
      children: [
        {
          id: 0,
          author: "Einkauf",
          date: new Date(Date.UTC(2025, 0, 2)),
          children: [new Paragraph("Preis prüfen")]
        }
      ]
    },
    footnotes: { 1: { children: [new Paragraph("Netto, zzgl. MwSt.")] } },
    sections: [
      {
        headers: {
          default: new Header({ children: [new Paragraph("Rahmenvertrag – vertraulich")] })
        },
        footers: { default: new Footer({ children: [new Paragraph("Seite 1")] }) },
        children: [
          new Paragraph({ text: "Rahmenvertrag Software", heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            children: [
              new CommentRangeStart(0),
              new TextRun("Die jährlichen Lizenzkosten betragen 13.800 €"),
              new CommentRangeEnd(0),
              new TextRun({ children: [new CommentReference(0)] }),
              new FootnoteReferenceRun(1),
              new TextRun(".")
            ]
          }),
          new Paragraph({ text: "Leistungen", heading: HeadingLevel.HEADING_1 }),
          new Table({
            rows: [
              new TableRow({ children: [cell("Leistung"), cell("Preis")] }),
              new TableRow({ children: [cell("Support"), cell("2.400 €")] }),
              new TableRow({ children: [cell("Updates inklusive", 2)] })
            ]
          }),
          new Paragraph({ text: "Laufzeit", heading: HeadingLevel.HEADING_2 }),
          new Paragraph("Der Vertrag läuft bis 31.12.2027.")
        ]
      }
    ]
  });
  await writeFile(file, await Packer.toBuffer(document));
}

/** Build the corpus into `root` (created if missing). */
export async function generateCoworkCorpus(
  root: string,
  options: { fillers?: number } = {}
): Promise<CoworkCorpus> {
  await mkdir(path.join(root, "build"), { recursive: true });
  await mkdir(path.join(root, ".scratch"), { recursive: true });
  const files = {
    xlsx: path.join(root, "Lizenzen.xlsx"),
    csv: path.join(root, "Buchungen.csv"),
    pdf: path.join(root, "Bericht.pdf"),
    mixedPdf: path.join(root, "Rechnungen.pdf"),
    pptx: path.join(root, "Deck.pptx"),
    docx: path.join(root, "Vertrag.docx"),
    buildNote: path.join(root, "build", "Protokoll.md")
  };
  await writeXlsx(files.xlsx);
  await writeCsv(files.csv);
  await writeTextPdf(files.pdf);
  const hasScan = await writeMixedPdf(files.mixedPdf, path.join(root, ".scratch"));
  await writePptx(files.pptx);
  await writeDocx(files.docx);
  await writeFile(
    files.buildNote,
    "# Build-Protokoll\n\nLizenzkosten-Freigabe am 12.02.2025 erteilt.\n"
  );
  const fillers = options.fillers ?? 0;
  if (fillers > 0) {
    await mkdir(path.join(root, "archiv"), { recursive: true });
    for (let i = 1; i <= fillers; i++) {
      await writeFile(
        path.join(root, "archiv", `notiz-${String(i).padStart(3, "0")}.txt`),
        `Notiz ${i}: Routinevorgang ohne Kostenbezug.\n`
      );
    }
  }
  return { root, files, hasScan };
}
