/**
 * Formats beyond the base cowork corpus (separate so the
 * corpus's own file counts stay stable): email (.eml with an attachment,
 * Outlook .msg), a photo with EXIF, a PDF form, a password-protected PDF, and
 * — where this machine can build them — an Apple Numbers file (bundled
 * numbers-parser) and a spoken recording (macOS `say`). Generated, never
 * committed; the tests snapshot or assert their extractions.
 */

import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { resolveBundledPython } from "../../run-analysis-python.js";
import { jpegWithExif } from "./minimal-jpeg.js";
import { buildMinimalMsg } from "./minimal-msg.js";
import { buildMinimalPdf } from "./minimal-pdf.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

const execFileAsync = promisify(execFile);

/**
 * Deadline of the one python call that writes the Numbers fixture; it only bounds a hung
 * interpreter.
 * @provenance cap
 */
const NUMBERS_FIXTURE_TIMEOUT_MS = 60_000;

export interface CoworkFormatFiles {
  root: string;
  files: Record<"eml" | "msg" | "photo" | "form" | "locked", string>;
  /** Built only with the bundled Python (numbers-parser). */
  numbers: string | null;
  /** Built only on macOS (`say` + `afconvert`). */
  recording: string | null;
}

const EML = [
  "From: =?UTF-8?Q?J=C3=BCrgen_M=C3=BCller?= <juergen@example.de>",
  "To: einkauf@example.de",
  "Subject: =?UTF-8?B?QW5nZWJvdCBXYXJ0dW5nc3ZlcnRyYWcgMjAyNg==?=",
  "Date: Tue, 03 Mar 2026 09:15:00 +0100",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Guten Tag,=0Aanbei das Angebot f=C3=BCr den Wartungsvertrag: 2.450 EUR netto pro Jahr.",
  "--b1",
  'Content-Type: text/csv; name="Positionen.csv"',
  'Content-Disposition: attachment; filename="Positionen.csv"',
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("Position;Betrag\nServerwartung;1.800,00\nRufbereitschaft;650,00\n", "utf8").toString(
    "base64"
  ),
  "--b1--",
  ""
].join("\r\n");

const NUMBERS_SCRIPT = [
  "import sys",
  "from numbers_parser import Document",
  "doc = Document(num_header_rows=1, num_header_cols=0, num_rows=4, num_cols=2)",
  "doc.sheets[0].name = 'Kalkulation'",
  "t = doc.sheets[0].tables[0]",
  "t.name = 'Posten'",
  "for r, row in enumerate([['Posten', 'Betrag'], ['Server', 2450], ['Lizenzen', 13800], ['Summe', 16250]]):",
  "    for c, v in enumerate(row): t.write(r, c, v)",
  "doc.save(sys.argv[1])"
].join("\n");

async function writeNumbers(file: string): Promise<boolean> {
  const python = resolveBundledPython();
  if (!python) return false;
  try {
    await execFileAsync(python.pythonBin, ["-c", NUMBERS_SCRIPT, file], {
      timeout: NUMBERS_FIXTURE_TIMEOUT_MS
    });
    return true;
  } catch (error) {
    console.warn(`[cowork-formats] numbers fixture skipped: ${unknownErrorMessage(error)}`);
    return false;
  }
}

async function writeRecording(file: string): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  const aiff = `${file}.aiff`;
  try {
    await execFileAsync("/usr/bin/say", [
      "-v",
      "Anna",
      "-o",
      aiff,
      "Besprechung vom dritten März. Der Wartungsvertrag kostet zweitausendvierhundertfünfzig Euro im Jahr."
    ]);
    await execFileAsync("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", aiff, file]);
    return true;
  } catch (error) {
    console.warn(`[cowork-formats] recording fixture skipped: ${unknownErrorMessage(error)}`);
    return false;
  } finally {
    await rm(aiff, { force: true });
  }
}

export async function generateCoworkFormatFiles(root: string): Promise<CoworkFormatFiles> {
  await mkdir(root, { recursive: true });
  const files = {
    eml: path.join(root, "Angebot.eml"),
    msg: path.join(root, "Rückfrage.msg"),
    photo: path.join(root, "Beleg.jpg"),
    form: path.join(root, "Antrag.pdf"),
    locked: path.join(root, "Gehaltsliste.pdf")
  };
  await writeFile(files.eml, EML);
  await writeFile(
    files.msg,
    buildMinimalMsg({
      subject: "Rückfrage zur Rechnung 4711",
      body: "Hallo, ist die Rechnung 4711 über 2.450 EUR schon bezahlt?",
      senderName: "Petra Schmidt",
      senderEmail: "petra@example.de",
      recipients: [{ name: "Buchhaltung", email: "buchhaltung@example.de" }]
    })
  );
  await writeFile(files.photo, jpegWithExif("2026:03:03 14:22:05"));
  await writeFile(
    files.form,
    buildMinimalPdf([
      {
        texts: [{ x: 72, y: 740, size: 14, text: "Antrag auf Homeoffice" }],
        fields: [
          { name: "Name", kind: "text", rect: [72, 680, 300, 700], value: "Petra Schmidt" },
          { name: "Vollzeit", kind: "checkbox", rect: [72, 640, 86, 654], checked: true }
        ]
      }
    ])
  );
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const locked = await PDFDocument.load(
    buildMinimalPdf([{ texts: [{ x: 72, y: 740, text: "Gehaltsliste 2026" }] }])
  );
  locked.encrypt({ userPassword: "geheim", ownerPassword: "geheim" } as Parameters<
    typeof locked.encrypt
  >[0]);
  await writeFile(files.locked, await locked.save());
  const numbers = path.join(root, "Kalkulation.numbers");
  const recording = path.join(root, "Besprechung.m4a");
  return {
    root,
    files,
    numbers: (await writeNumbers(numbers)) ? numbers : null,
    recording: (await writeRecording(recording)) ? recording : null
  };
}
