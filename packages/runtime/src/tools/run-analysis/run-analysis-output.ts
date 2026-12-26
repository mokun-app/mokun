/**
 * run_analysis output_file plane: serialize, validate and write (or adopt) the full result host-side.
 */

import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { isRecord, asScalarString } from "../../utils/unknown-record.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { parseDelimitedAuto } from "./run-analysis-delimited.js";
import { dataFileForOutput } from "./run-analysis-plots.js";
import {
  isXlsxOutputPath,
  materializeXlsxOutput,
  type XlsxOutputPreview
} from "./run-analysis-xlsx-output.js";
import type { AnalysisResult, RunAnalysisOptions } from "./run-analysis-types.js";

/** @provenance cap — the largest output_file body written host-side. */
export const MAX_ANALYSIS_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Records (`[{…}, …]`) or `{columns, rows}` as delimited text. A table of
 * collected records is the natural sandbox result; written to a .csv it used
 * to land as JSON and fail the CSV check. No row cap — the byte limit applies.
 */
function delimitedFromTabular(result: unknown, delimiter: string): string | null {
  let columns: string[];
  let rows: unknown[][];
  if (Array.isArray(result) && result.length > 0 && result.every((entry) => isRecord(entry))) {
    const records = result;
    columns = [...new Set(records.flatMap((record) => Object.keys(record)))];
    rows = records.map((record) => columns.map((column) => record[column]));
  } else if (isRecord(result) && Array.isArray(result.columns) && Array.isArray(result.rows)) {
    columns = (result.columns as unknown[]).map(String);
    rows = (result.rows as unknown[]).map((row) =>
      Array.isArray(row)
        ? (row as unknown[])
        : isRecord(row)
          ? columns.map((column) => row[column])
          : [row]
    );
  } else {
    return null;
  }
  if (columns.length === 0) return null;
  const cell = (value: unknown): string => {
    const raw = isRecord(value) && "value" in value ? value.value : value;
    const text =
      raw === null || raw === undefined
        ? ""
        : typeof raw === "object"
          ? JSON.stringify(raw)
          : asScalarString(raw);
    return text.includes(delimiter) || /["\n\r]/.test(text)
      ? `"${text.replace(/"/g, '""')}"`
      : text;
  };
  return `${[columns, ...rows].map((row) => row.map(cell).join(delimiter)).join("\n")}\n`;
}

export function serializeAnalysisOutput(result: unknown, outputPath: string): string {
  if (typeof result === "string") return result;
  const ext = path.extname(outputPath).toLowerCase();
  if (ext === ".csv" || ext === ".tsv") {
    const delimited = delimitedFromTabular(result, ext === ".tsv" ? "\t" : ",");
    if (delimited) return delimited;
  }
  // NDJSON / JSONL: one JSON record per line when the result is an array.
  if ((ext === ".jsonl" || ext === ".ndjson") && Array.isArray(result)) {
    return result.map((item) => JSON.stringify(item)).join("\n") + "\n";
  }
  return JSON.stringify(result, null, 2);
}

const TEXT_OUTPUT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".json",
  ".jsonl",
  ".ndjson",
  ".csv",
  ".tsv",
  ".txt",
  ".md"
]);

/**
 * Why `output_file` cannot hold the result, else undefined. The analysis still
 * runs and answers; only the file is not written, so a mistaken path (the
 * program's own `.py`) never throws a finished result away.
 */
export function unwritableOutputNote(outputPath: string): string | undefined {
  const ext = path.extname(outputPath).toLowerCase();
  if (isXlsxOutputPath(outputPath) || TEXT_OUTPUT_EXTENSIONS.has(ext)) return undefined;
  return (
    `output_file ${path.basename(outputPath)} was not written: it holds the result data as ` +
    ".xlsx, .csv, .tsv, .json, .jsonl, .ndjson, .txt or .md (the program itself is kept under artifacts/scripts/)."
  );
}

function validateAnalysisOutput(body: string, outputPath: string): string | null {
  const ext = path.extname(outputPath).toLowerCase();
  if (!body.trim()) return "Analysis output is empty.";
  try {
    if (ext === ".json") {
      JSON.parse(body);
      return null;
    }
    if (ext === ".jsonl" || ext === ".ndjson") {
      const lines = body.split(/\r?\n/).filter((line) => line.trim());
      if (lines.length === 0) return "Analysis record output contains no records.";
      for (const line of lines) JSON.parse(line);
      return null;
    }
    if (ext === ".csv" || ext === ".tsv") {
      const parsed = parseDelimitedAuto(body, {
        ...(ext === ".tsv" ? { delimiter: "\t" } : {})
      });
      if (parsed.columns.length === 0 || parsed.rows.length === 0) {
        return "Analysis table output must contain a header and at least one data row.";
      }
      return null;
    }
    return null;
  } catch (error) {
    return `Analysis output is not valid ${ext || "structured text"}: ${unknownErrorMessage(error)}`;
  }
}

/** The harness answers a program that set no `result` with what it printed. */
function printedOnly(result: unknown, logs: AnalysisResult["logs"]): boolean {
  return typeof result === "string" && logs !== undefined && result === logs.join("\n");
}

/**
 * output_file when the program wrote that very table into OUT_DIR itself: the
 * saved data file is the output (evidence), unless `result` already holds a
 * table the program set. Null leaves the normal path to run.
 */
async function adoptWrittenOutput(
  result: unknown,
  logs: AnalysisResult["logs"],
  outputFile: string,
  saved: ReadonlyArray<{ fileName: string; abs: string }>,
  options: Pick<RunAnalysisOptions, "outputFileRel" | "beforeOutputWrite">
): Promise<AnalysisOutputWrite | null> {
  if (!TEXT_OUTPUT_EXTENSIONS.has(path.extname(outputFile).toLowerCase())) return null;
  if (
    !printedOnly(result, logs) &&
    validateAnalysisOutput(serializeAnalysisOutput(result, outputFile), outputFile) === null
  ) {
    return null;
  }
  const file = dataFileForOutput(outputFile, saved);
  if (!file) return null;
  const body = await readFile(file.abs, "utf8");
  if (validateAnalysisOutput(body, outputFile) !== null) return null;
  if (path.resolve(file.abs) !== path.resolve(outputFile)) {
    await mkdir(path.dirname(outputFile), { recursive: true });
    options.beforeOutputWrite?.();
    await cp(file.abs, outputFile);
  }
  return {
    outputFile: options.outputFileRel ?? outputFile,
    bytesWritten: Buffer.byteLength(body, "utf8")
  };
}

export type AnalysisOutputWrite = {
  outputFile: string;
  bytesWritten: number;
  preview?: XlsxOutputPreview;
  warning?: string;
};

/**
 * The full result to `outputFile`: .xlsx host-rendered from the tabular result
 * (the sandbox stays write-free), text formats serialized and validated. A
 * failure is the call's whole answer.
 */
async function writeAnalysisOutput(
  result: unknown,
  logs: AnalysisResult["logs"],
  outputFile: string,
  options: Pick<RunAnalysisOptions, "outputFileRel" | "beforeOutputWrite">,
  savedData: readonly string[] = []
): Promise<{ written: AnalysisOutputWrite } | { failed: AnalysisResult }> {
  const shown = options.outputFileRel ?? outputFile;
  try {
    if (isXlsxOutputPath(outputFile)) {
      const materialized = await materializeXlsxOutput(result, outputFile);
      await mkdir(path.dirname(outputFile), { recursive: true });
      options.beforeOutputWrite?.();
      await writeFile(outputFile, materialized.buffer);
      return {
        written: {
          outputFile: shown,
          bytesWritten: materialized.buffer.length,
          preview: { ...materialized.preview, path: shown },
          ...(materialized.warning ? { warning: materialized.warning } : {})
        }
      };
    }
    const body = serializeAnalysisOutput(result, outputFile);
    const validationError = validateAnalysisOutput(body, outputFile);
    if (validationError) {
      const error = printedOnly(result, logs)
        ? "output_file needs the table in `result` (a DataFrame or a list of rows); the program set no `result`." +
          (savedData.length > 0
            ? ` It wrote ${savedData.join(", ")} (saved in the workspace); name one of those as output_file's base name or assign it to result.`
            : "")
        : validationError;
      return { failed: { success: false, error, ...(logs ? { logs } : {}) } };
    }
    const outputBytes = Buffer.byteLength(body, "utf8");
    if (outputBytes > MAX_ANALYSIS_OUTPUT_BYTES) {
      return {
        failed: {
          success: false,
          error: `Analysis output is ${outputBytes} bytes; the output_file limit is ${MAX_ANALYSIS_OUTPUT_BYTES} bytes. Write a smaller aggregate or split the output.`
        }
      };
    }
    await mkdir(path.dirname(outputFile), { recursive: true });
    options.beforeOutputWrite?.();
    await writeFile(outputFile, body, "utf8");
    return { written: { outputFile: shown, bytesWritten: outputBytes } };
  } catch (err) {
    const message = unknownErrorMessage(err);
    const error =
      message === "not-tabular"
        ? "Analysis output is not a table — .xlsx output_file needs rows of records or {columns, rows}. " +
          'Return a DataFrame shape (df.reset_index().to_dict(orient="records")) or write .csv/.json instead.'
        : `Analysis ran but writing output_file failed: ${message}`;
    return { failed: { success: false, error, ...(logs ? { logs } : {}) } };
  }
}

/** The output file: the table the program already wrote to OUT_DIR under its name, else `result` written fresh. */
export async function writeOrAdoptOutput(
  { result, logs }: Pick<AnalysisResult, "result" | "logs">,
  outputFile: string,
  savedFiles: ReadonlyArray<{ path: string }>,
  options: Pick<RunAnalysisOptions, "outputFileRel" | "beforeOutputWrite" | "dataDirAbs">
): Promise<{ written: AnalysisOutputWrite } | { failed: AnalysisResult }> {
  const savedData = savedFiles.map((file) => file.path);
  const dataAbs = options.dataDirAbs;
  const adopted = dataAbs
    ? await adoptWrittenOutput(
        result,
        logs,
        outputFile,
        savedData.map((saved) => {
          const fileName = path.posix.basename(saved);
          return { fileName, abs: path.join(dataAbs, fileName) };
        }),
        options
      ).catch((error: unknown) => {
        noteSuppressedError("run-analysis-output.adoptWrittenOutput", error, "best-effort");
        return null;
      })
    : null;
  if (adopted) return { written: adopted };
  return writeAnalysisOutput(result, logs, outputFile, options, savedData);
}
