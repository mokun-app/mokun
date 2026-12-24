/**
 * Readers for formats without a native structured reader: legacy/OpenDocument
 * Word-likes (textutil on macOS, officeparser elsewhere), `.ppt/.odp/.ods`
 * (officeparser), `.xls` (ssconvert / LibreOffice when installed — otherwise
 * an honest failure), EPUB chapters, and raster images (OCR through the
 * platform services adapter). Lifted from the old flat extractor; the format
 * code lives only here now.
 */

import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { execFileInProcessGroup } from "../../../platform/process-group.js";
import { toolExecOptions } from "../../../utils/bundled-tools.js";
import { failOpenBounds } from "../../../utils/deadline.js";
import { opClass } from "../../../utils/learned-deadline.js";
import {
  unknownErrorCode,
  unknownErrorMessage,
  noteSuppressedError
} from "../../../utils/unknown-error.js";
import { removeSpans } from "../../../utils/text-utils.js";
import { decodeDelimitedBytes } from "../../../utils/run-analysis-delimited-text.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";
import { findLibreOffice } from "../office-render.js";
import { ocrImage } from "../platform-services.js";

/**
 * A converter's deadline until its class has samples.
 * @provenance prior
 */
const CONVERTER_PRIOR_MS = 30_000;

/**
 * Converters run in their own process group: a timeout, a cancelled tool call
 * or the runtime's exit stops LibreOffice and its children, never orphans them.
 * The deadline is learned per converter binary (`textutil`, `ssconvert`, `soffice`).
 */
function runConverter(
  file: string,
  args: readonly string[],
  maxBuffer: number
): Promise<{ stdout: string; stderr: string }> {
  return execFileInProcessGroup(file, args, {
    env: toolExecOptions().env,
    timeout: {
      key: opClass("legacy-convert", path.basename(file)),
      ...failOpenBounds(CONVERTER_PRIOR_MS)
    },
    maxBuffer,
    signal: currentToolCallSignal()
  });
}

export const TEXTUTIL_EXTENSIONS = new Set(["doc", "docx", "rtf", "rtfd", "odt", "wordml"]);
export const OCR_IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "tiff",
  "tif",
  "bmp",
  "gif",
  "heic",
  "heif"
]);

function isMissingModule(error: unknown): boolean {
  return unknownErrorCode(error) === "MODULE_NOT_FOUND" || String(error).includes("Cannot find");
}

export async function readViaTextutil(filePath: string): Promise<string> {
  const { stdout } = await runConverter(
    "textutil",
    ["-convert", "txt", "-stdout", filePath],
    32 * 1024 * 1024
  );
  return stdout;
}

type OfficeParserV8 = {
  parseOffice: (file: string) => Promise<{ to: (format: "text") => Promise<{ value: string }> }>;
};

/**
 * officeparser v8 (optional dependency): null when the module is absent or
 * the parse fails, so callers fall through to their own fallbacks.
 */
export async function tryOfficeParserText(filePath: string): Promise<string | null> {
  try {
    const mod = (await import("officeparser")) as {
      OfficeParser?: OfficeParserV8;
      default?: { OfficeParser?: OfficeParserV8 };
    };
    const parser = mod.default?.OfficeParser ?? mod.OfficeParser;
    if (!parser) return null;
    const ast = await parser.parseOffice(filePath);
    const { value: text } = await ast.to("text");
    return typeof text === "string" && text.trim() ? text : null;
  } catch (error) {
    noteSuppressedError("legacy.tryOfficeParserText", error, "probe");
    return null;
  }
}

/** Word-family formats: textutil (macOS) → officeparser (Linux/Windows). */
export async function readWordLikeText(filePath: string): Promise<string> {
  const filename = path.basename(filePath);
  if (process.platform === "darwin") {
    try {
      return await readViaTextutil(filePath);
    } catch (error) {
      console.warn(`[document] textutil failed for ${filename}: ${unknownErrorMessage(error)}`);
    }
  }
  const text = await tryOfficeParserText(filePath);
  if (text !== null) return text;
  throw new Error(`Could not extract text from "${filename}" on this platform.`);
}

/** ppt / odp / ods via officeparser. */
export async function readOfficeParserText(filePath: string): Promise<string> {
  const text = await tryOfficeParserText(filePath);
  if (text !== null) return text;
  throw new Error(
    `Could not extract text from "${path.basename(filePath)}" — the Office parser is unavailable or the file is damaged.`
  );
}

/**
 * Legacy `.xls` (and `.ods` when officeparser fails): an installed converter
 * (gnumeric `ssconvert`, LibreOffice) or an honest failure — no guessing.
 */
export async function readLegacySpreadsheetText(filePath: string): Promise<string> {
  const filename = path.basename(filePath);
  try {
    const { stdout } = await runConverter(
      "ssconvert",
      ["--export-type=Gnumeric_stf:stf_csv", filePath, "fd://1"],
      32 * 1024 * 1024
    );
    if (stdout.trim()) return stdout.trim();
  } catch (error) {
    console.warn(`[document] ssconvert unavailable for ${filename}: ${unknownErrorMessage(error)}`);
  }
  // The one LibreOffice discovery (PATH, the macOS app, MOKUN_LIBREOFFICE) — see office-render.ts.
  const binary = findLibreOffice();
  const dir = await mkdtemp(path.join(tmpdir(), "mokun-xls-"));
  try {
    if (binary) {
      try {
        await runConverter(
          binary,
          [
            `-env:UserInstallation=file://${path.join(dir, "profile").split(path.sep).join("/")}`,
            "--headless",
            "--convert-to",
            "csv",
            "--outdir",
            dir,
            filePath
          ],
          16 * 1024 * 1024
        );
        const csv = (await readdir(dir)).find((f) => f.endsWith(".csv"));
        if (csv) {
          const text = decodeDelimitedBytes(await readFile(path.join(dir, csv))).text.trim();
          if (text) return text;
        }
      } catch (error) {
        console.warn(
          `[document] LibreOffice could not convert ${filename}: ${unknownErrorMessage(error)}`
        );
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  throw new Error(
    `"${filename}" is a legacy binary Excel file and no converter is installed. ` +
      `Please re-save the file as .xlsx (File → Save As in Excel or Numbers), or install LibreOffice.`
  );
}

/** The epub2 surface this reader uses (its types do not resolve under every tsconfig). */
interface EpubStatic {
  createAsync(filePath: string): Promise<{
    flow: Array<{ id?: string; title?: string }>;
    getChapterRawAsync(id: string): Promise<string>;
  }>;
}

export async function readEpubChapters(
  filePath: string
): Promise<Array<{ title?: string; text: string }>> {
  const filename = path.basename(filePath);
  try {
    const { EPub }: { EPub: EpubStatic } = await import("epub2");
    const book = await EPub.createAsync(filePath);
    const chapters: Array<{ title?: string; text: string }> = [];
    for (const chapter of book.flow) {
      if (!chapter.id) continue;
      try {
        const html = await book.getChapterRawAsync(chapter.id);
        if (!html) continue;
        const styleless = removeSpans(html, /<style\b/gi, /<\/style\b[^<>]*>/gi);
        const text = removeSpans(styleless, /<script\b/gi, /<\/script\b[^<>]*>/gi)
          .replace(/<\/(p|div|h\d|li|tr)>/gi, "\n")
          .replace(/<[^<>]+>/g, " ")
          .replace(/[ \t]{2,}/g, " ")
          .replace(/\n\s*\n+/g, "\n\n")
          .trim();
        if (text) chapters.push({ ...(chapter.title ? { title: chapter.title } : {}), text });
      } catch (error) {
        console.warn(
          `[document] epub chapter skipped in ${filename}: ${unknownErrorMessage(error)}`
        );
      }
    }
    if (chapters.length === 0) throw new Error(`No readable content found in "${filename}"`);
    return chapters;
  } catch (error) {
    if (isMissingModule(error)) {
      throw new Error(`Could not read "${filename}" — EPUB support is not installed.`);
    }
    throw error;
  }
}

/** OCR a raster image through the platform services adapter. */
export async function readImageText(filePath: string): Promise<string> {
  const result = await ocrImage(filePath);
  if (!result.text.trim()) throw new Error(`No text found in "${path.basename(filePath)}" via OCR`);
  return result.text.trim();
}
