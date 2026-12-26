/**
 * The ONE document reader: every format
 * becomes a DocumentArtifact of addressed units (`ref`), with tabular
 * sidecars for sheets and recognised tables. `extractDocumentText` in
 * document-extractor.ts is only a projection of this artifact.
 *
 * Nothing is cut here: the artifact holds the whole document (bounded only by
 * the per-format safety limits, which mark units `partial`). Context budgets,
 * windows (`ref` / offset) and disclosure are the readers' job.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { decodeDelimitedBytes } from "../../utils/run-analysis-delimited-text.js";
import { looksBinary } from "../workspace-read/utils.js";
import { cachedDocumentArtifact, type ArtifactVariant } from "./artifact-cache.js";
import { joinDocumentUnits } from "./disclosure.js";
import { readDelimitedText, readDelimitedUnits } from "./formats/delimited.js";
import { readDocxUnits } from "./formats/docx.js";
import {
  OCR_IMAGE_EXTENSIONS,
  readEpubChapters,
  readImageText,
  readLegacySpreadsheetText,
  readOfficeParserText,
  readWordLikeText,
  TEXTUTIL_EXTENSIONS
} from "./formats/legacy.js";
import { readPdfUnits } from "./formats/pdf.js";
import { readPptxUnits } from "./formats/pptx.js";
import { readXlsxUnits } from "./formats/xlsx.js";
import {
  DIRECT_TEXT_DOCUMENT_EXTENSIONS,
  DocumentSourceAdmissionError,
  assertDocumentSourceAdmissible
} from "./source-admission.js";
import type { DocumentArtifact, DocumentKind, DocumentSourceFacts, DocumentUnit } from "./types.js";
import { EMAIL_EXTENSIONS, readEmailUnits } from "./formats/email.js";
import { imageHeader } from "./image-meta.js";
import {
  exportIworkFile,
  IWORK_EXTENSIONS,
  MEDIA_EXTENSIONS,
  transcriptLanguageNote,
  transcribeMedia,
  type TranscriptResult
} from "./platform-services.js";
import { formatRefAnchor } from "../../utils/document-ref.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/** Mails nested in mail attachments expand this deep (bounded recursion). */
const MAX_MAIL_NESTING = 2;
const mailDepth = new AsyncLocalStorage<number>();

function firstLineTitle(text: string, max = 80): string | undefined {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#|\s-]+/, "").trim())
    .find((l) => l.length > 0);
  if (!line) return undefined;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** Whether a string looks like raw binary content rather than readable text. */
export function looksLikeBinaryContent(text: string): boolean {
  const sample = text.slice(0, 500);
  if (sample.includes("endobj") && sample.includes("obj<<")) return true;
  if (sample.includes("/Type/") && sample.includes("/Pages")) return true;
  return looksBinary(sample);
}

export function kindForExt(ext: string): { kind: DocumentKind; visionCapable: boolean } {
  if (ext === "pdf") return { kind: "pdf", visionCapable: true };
  if (ext === "pptx" || ext === "ppt" || ext === "odp")
    return { kind: "presentation", visionCapable: true };
  // Workbooks page through the Office renderer chain (office-render.ts); delimited text has no layout.
  if (ext === "xlsx" || ext === "xlsm" || ext === "xls" || ext === "ods")
    return { kind: "spreadsheet", visionCapable: true };
  if (ext === "csv" || ext === "tsv") return { kind: "spreadsheet", visionCapable: false };
  // Layout view via the Office renderer chain (page-render.ts); text stays the source of truth.
  if (["doc", "docx", "rtf", "rtfd", "odt", "wordml"].includes(ext))
    return { kind: "word", visionCapable: true };
  if (ext === "epub") return { kind: "epub", visionCapable: false };
  if ((EMAIL_EXTENSIONS as readonly string[]).includes(ext))
    return { kind: "email", visionCapable: false };
  if ((MEDIA_EXTENSIONS as readonly string[]).includes(ext))
    return { kind: "media", visionCapable: false };
  if (ext === "numbers") return { kind: "spreadsheet", visionCapable: false };
  if (ext === "pages") return { kind: "word", visionCapable: false };
  if (ext === "key") return { kind: "presentation", visionCapable: false };
  if (OCR_IMAGE_EXTENSIONS.has(ext)) return { kind: "image", visionCapable: false };
  if (DIRECT_TEXT_DOCUMENT_EXTENSIONS.has(ext)) return { kind: "text", visionCapable: false };
  return { kind: "unknown", visionCapable: false };
}

/** Transcript sections of about two minutes, each addressed `t=hh:mm:ss`. */
const TRANSCRIPT_SECTION_SECONDS = 120; // @provenance design

function transcriptUnits(transcript: TranscriptResult): DocumentUnit[] {
  const units: DocumentUnit[] = [];
  let current: { start: number; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const ref = formatRefAnchor({ kind: "time", seconds: current.start });
    units.push({
      kind: "section",
      index: units.length + 1,
      title: ref.slice(2),
      ref,
      text: current.lines.join("\n")
    });
    current = null;
  };
  for (const segment of transcript.segments) {
    if (!segment.text.trim()) continue;
    if (current && segment.start - current.start >= TRANSCRIPT_SECTION_SECONDS) flush();
    current ??= { start: Math.floor(segment.start), lines: [] };
    current.lines.push(
      `[${formatRefAnchor({ kind: "time", seconds: segment.start }).slice(2)}] ${segment.text.trim()}`
    );
  }
  flush();
  if (units.length === 0) {
    units.push({
      kind: "section",
      index: 1,
      title: "00:00:00",
      ref: "t=00:00:00",
      text: "(no speech recognized)"
    });
  }
  const head = [
    `[transcript · ${transcript.locale} · ${Math.round(transcript.duration)} s]`,
    transcriptLanguageNote(transcript)
  ].filter(Boolean);
  units[0] = { ...units[0]!, text: `${head.join("\n")}\n${units[0]!.text}` };
  return units;
}

function bodyUnit(kind: DocumentUnit["kind"], text: string, fallbackTitle: string): DocumentUnit {
  return { kind, index: 1, title: firstLineTitle(text) ?? fallbackTitle, text: text.trim() };
}

function finalizeArtifact(
  filename: string,
  kind: DocumentKind,
  units: DocumentUnit[],
  visionCapable: boolean,
  source: DocumentSourceFacts,
  limitation?: { code: string; message: string }
): DocumentArtifact {
  const text = joinDocumentUnits(units);
  const partial = units.some((unit) => unit.partial) || Boolean(limitation);
  return {
    filename,
    kind,
    units,
    text,
    charCount: text.length,
    truncated: false,
    visionCapable,
    extractionOutcome: partial ? "partial" : "complete",
    source,
    ...(limitation ? { limitation } : {})
  };
}

type Limitation = { code: string; message: string };

/** Excluded package parts are named, never silently dropped. */
function excludedPartsLimitation(source: DocumentSourceFacts): Limitation | undefined {
  const parts = source.excludedParts ?? [];
  if (parts.length === 0) return undefined;
  const shown = parts
    .slice(0, 3)
    .map((part) => path.basename(part))
    .join(", ");
  const more = parts.length > 3 ? ` and ${parts.length - 3} more` : "";
  return {
    code: "active_parts_excluded",
    message: `${parts.length} embedded object or macro part${parts.length === 1 ? " was" : "s were"} not opened (${shown}${more}); the document's own text was read.`
  };
}

function mergeLimitations(
  a: Limitation | undefined,
  b: Limitation | undefined
): Limitation | undefined {
  if (!a || !b) return a ?? b;
  return { code: a.code, message: `${a.message} ${b.message}` };
}

function unavailableArtifact(
  filename: string,
  source: DocumentSourceFacts,
  error: unknown
): DocumentArtifact {
  const message = unknownErrorMessage(error);
  const isProtected = error instanceof DocumentSourceAdmissionError && error.code === "protected";
  // Admission succeeded, so the bytes are real: an image-only (scanned) PDF
  // still rasterizes for vision even when no text could be read. Encrypted
  // Office content cannot be rendered either.
  const ext = path.extname(filename).slice(1).toLowerCase();
  const visionCapable =
    !isProtected && (ext === "pdf" || ext === "pptx" || ext === "ppt" || ext === "odp");
  return {
    filename,
    kind: "unknown",
    units: [],
    text: "",
    charCount: 0,
    truncated: false,
    visionCapable,
    extractionOutcome: "unavailable",
    source,
    error: message,
    limitation: {
      code: isProtected
        ? "document_protected"
        : source.detectedMediaType === "application/zip"
          ? "archive_requires_entry_selection"
          : "attachment_extraction_unavailable",
      message
    }
  };
}

/** The native reader failed; readUnits falls back to the generic text extractor. */
function warnNativeReadFailed(format: string, filename: string, error: unknown): void {
  console.warn(
    `[document] native ${format} read failed for ${filename}: ${unknownErrorMessage(error)}`
  );
}

interface ReadUnitsResult {
  units: DocumentUnit[];
  limitation?: { code: string; message: string };
}

async function readPdfArtifact(
  filePath: string,
  filename: string,
  variant: ArtifactVariant
): Promise<ReadUnitsResult> {
  const pdf = await readPdfUnits(filePath, { ocr: variant === "full" });
  if (pdf.units.length === 0) {
    throw new Error(
      `Could not extract text from "${filename}" — the PDF may be encrypted, damaged or image-only and no OCR engine could read it.`
    );
  }
  return {
    units: pdf.units,
    ...(pdf.unreadPages.length
      ? {
          limitation: {
            code: "pdf_pages_unread",
            message:
              variant === "full"
                ? `${pdf.unreadPages.length} page(s) have no text layer and could not be OCR'd (${pdf.unreadPages.slice(0, 8).join(", ")}${pdf.unreadPages.length > 8 ? ", …" : ""}); render them for vision if needed.`
                : `${pdf.unreadPages.length} scanned page(s) not searched yet (text layers only).`
          }
        }
      : {})
  };
}

/**
 * iWork: .numbers through the bundled numbers-parser (no app, no prompt), else export through the
 * installed app; then the normal Office reader (refs follow the converted workbook / document).
 */
async function readIworkArtifact(
  filePath: string,
  ext: string,
  filename: string,
  variant: ArtifactVariant
): Promise<ReadUnitsResult> {
  const dir = await mkdtemp(path.join(tmpdir(), "mokun-iwork-"));
  try {
    let exported: string | null = null;
    // Loaded on use: the converter reaches the Python engine and its sandbox, which a
    // reader that never meets a .numbers file (the knowledge index worker) must not load.
    const numbers = ext === "numbers" ? await import("./formats/iwork-numbers.js") : null;
    if (numbers?.numbersParserAvailable()) {
      exported = await numbers.numbersToXlsx(filePath, dir).catch((error: unknown) => {
        console.warn(`[document] ${unknownErrorMessage(error)} — trying the Numbers app`);
        return null;
      });
    }
    exported ??= await exportIworkFile(filePath, dir);
    return await readUnits(
      exported,
      path.extname(exported).slice(1).toLowerCase(),
      filename,
      variant
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Attachments are read through this same plane; mails nested in mails expand one level. */
async function readEmailArtifact(filePath: string, filename: string): Promise<ReadUnitsResult> {
  const depth = mailDepth.getStore() ?? 0;
  if (depth >= MAX_MAIL_NESTING) {
    return {
      units: [bodyUnit("body", `[nested message ${filename} — not expanded further]`, filename)]
    };
  }
  return mailDepth.run(depth + 1, () =>
    readEmailUnits(filePath, async (file) => {
      const artifact = await extractDocumentArtifactUncached(file, "text");
      const ok =
        artifact.extractionOutcome !== "failed" && artifact.extractionOutcome !== "unavailable";
      return { ok, text: artifact.text };
    })
  );
}

async function readImageArtifact(
  filePath: string,
  filename: string,
  variant: ArtifactVariant
): Promise<ReadUnitsResult> {
  if (variant === "text") throw new Error(`"${filename}" is an image — its text needs OCR.`);
  // A photo without text still gets a unit: its name, size and date make it findable.
  const header = imageHeader(await readFile(filePath));
  let text = "";
  let note = "no text in the picture";
  try {
    text = await readImageText(filePath);
  } catch (error) {
    if (!/No text found/.test(String(error)))
      note = `its text could not be read (${unknownErrorMessage(error)})`;
  }
  const body = text
    ? `${header}\n${text}`
    : `${header}\n(${note} — look at it with include_vision to describe it)`;
  return { units: [{ ...bodyUnit("body", body, filename), ocr: Boolean(text) }] };
}

async function readPlainTextArtifact(
  filePath: string,
  ext: string,
  filename: string
): Promise<ReadUnitsResult> {
  const text = decodeDelimitedBytes(await readFile(filePath)).text;
  if (!DIRECT_TEXT_DOCUMENT_EXTENSIONS.has(ext) && looksLikeBinaryContent(text)) {
    throw new Error(
      `Cannot extract text from "${filename}" — binary or unsupported format. ` +
        `Supported: PDF, Word, PowerPoint, spreadsheets (.xlsx/.csv/.tsv/.ods; .xls with a converter), ` +
        `EPUB, OpenDocument, images (OCR), Markdown, plain text and most code files.`
    );
  }
  return { units: [{ kind: "body", index: 1, title: filename, text }] };
}

async function readUnits(
  filePath: string,
  ext: string,
  filename: string,
  variant: ArtifactVariant
): Promise<ReadUnitsResult> {
  if (ext === "pdf") return readPdfArtifact(filePath, filename, variant);
  if (ext === "xlsx") return { units: (await readXlsxUnits(filePath)).units };
  if (ext === "csv" || ext === "tsv") return { units: await readDelimitedUnits(filePath) };
  if (ext === "xls") {
    const text = await readLegacySpreadsheetText(filePath);
    return { units: await readDelimitedText(text, { title: filename }) };
  }
  if (ext === "ods") {
    const text = await readOfficeParserText(filePath).catch((error: unknown) => {
      noteSuppressedError("extract-artifact.readUnits", error, "probe");
      return readLegacySpreadsheetText(filePath);
    });
    return { units: [bodyUnit("sheet", text, filename)] };
  }
  if (ext === "pptx") {
    try {
      const units = await readPptxUnits(filePath);
      if (units.length > 0) return { units };
    } catch (error) {
      warnNativeReadFailed("pptx", filename, error);
    }
    return { units: [bodyUnit("slide", await readOfficeParserText(filePath), filename)] };
  }
  if (ext === "ppt" || ext === "odp") {
    return { units: [bodyUnit("slide", await readOfficeParserText(filePath), filename)] };
  }
  if (ext === "docx") {
    try {
      const units = await readDocxUnits(filePath);
      if (units.length > 0) return { units };
    } catch (error) {
      warnNativeReadFailed("docx", filename, error);
    }
    return { units: [bodyUnit("body", await readWordLikeText(filePath), filename)] };
  }
  if (TEXTUTIL_EXTENSIONS.has(ext)) {
    return { units: [bodyUnit("body", await readWordLikeText(filePath), filename)] };
  }
  if ((MEDIA_EXTENSIONS as readonly string[]).includes(ext)) {
    if (variant === "text")
      throw new Error(`"${filename}" is audio/video — read it explicitly to transcribe it.`);
    return { units: transcriptUnits(await transcribeMedia(filePath)) };
  }
  if ((IWORK_EXTENSIONS as readonly string[]).includes(ext)) {
    return readIworkArtifact(filePath, ext, filename, variant);
  }
  if ((EMAIL_EXTENSIONS as readonly string[]).includes(ext)) {
    return readEmailArtifact(filePath, filename);
  }
  if (ext === "epub") {
    const chapters = await readEpubChapters(filePath);
    return {
      units: chapters.map((chapter, i) => ({
        kind: "section",
        index: i + 1,
        title: chapter.title ?? firstLineTitle(chapter.text) ?? `Chapter ${i + 1}`,
        ref: `section=${i + 1}`,
        text: chapter.text
      }))
    };
  }
  if (OCR_IMAGE_EXTENSIONS.has(ext)) return readImageArtifact(filePath, filename, variant);
  return readPlainTextArtifact(filePath, ext, filename);
}

/** Extract a structured DocumentArtifact (uncached — prefer the cached entry point). */
export async function extractDocumentArtifactUncached(
  filePath: string,
  variant: ArtifactVariant = "full"
): Promise<DocumentArtifact> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const filename = path.basename(filePath);
  const meta = kindForExt(ext);
  let source: DocumentSourceFacts;
  try {
    source = await assertDocumentSourceAdmissible(filePath);
  } catch (error) {
    if (error instanceof DocumentSourceAdmissionError && error.safeToRetain && error.source) {
      return unavailableArtifact(filename, error.source, error);
    }
    throw error;
  }
  try {
    const { units, limitation } = await readUnits(filePath, ext, filename, variant);
    return finalizeArtifact(
      filename,
      meta.kind,
      units,
      meta.visionCapable,
      source,
      mergeLimitations(limitation, excludedPartsLimitation(source))
    );
  } catch (error) {
    return unavailableArtifact(filename, source, error);
  }
}

/**
 * Structured DocumentArtifact through the shared cache — the entry point for
 * attachments, workspace_read / search and knowledge sync. `text` skips OCR
 * (lexical search must not start minutes of recognition on demand).
 */
export async function extractDocumentArtifact(
  filePath: string,
  options: { variant?: ArtifactVariant } = {}
): Promise<DocumentArtifact> {
  const variant = options.variant ?? "full";
  return cachedDocumentArtifact(
    filePath,
    (file) => extractDocumentArtifactUncached(file, variant),
    variant
  );
}
