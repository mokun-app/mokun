/**
 * The bulk-read class of the chat read-airlock
 * (`tool-call-pre-guards-tabular-read.ts`): is this file a rows-of-records
 * dataset (shape), would a whole-file read inline a bulk of it (measured size
 * against the live window), and the finite redirect that says so?
 *
 * The file type only says a file holds rows; its measured size says whether
 * inlining them burns the window. Redirecting by type alone would turn a 3-row
 * workbook into a dead end: the model never sees the cells and edits an empty
 * one blind. Small tables are
 * read like any file; a bulk one is redirected with its shape (sheets, header,
 * first rows), so the redirect is a steer the model can act on.
 */

import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { open, stat } from "node:fs/promises";
import { readFileSync, statSync } from "node:fs";

import { peekDocumentArtifact } from "../../tools/document/artifact-cache.js";
import { discloseTabularHead, resolveDisclosureBudgets } from "../../tools/document/disclosure.js";
import { extractDocumentArtifact } from "../../tools/document/extract-artifact.js";
import type { DocumentArtifact } from "../../tools/document/types.js";
import { isExtractableDocumentPath } from "../../tools/definitions/handlers/workspace-document-read.js";
import { countTokens, truncateToTokenLimit } from "../../utils/tokenizer.js";
import { recordRecoveryWithCeiling } from "./recovery/recovery-facade.js";
import type { GuardExecutionState } from "./tool-call/tool-call-pre-guards-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PolicyRefusal } from "../policy/steering-render.js";

/**
 * Above this size a file is an analysis input without a full measurement:
 * a text dump is extrapolated from its head, a workbook is not extracted in a
 * pre-guard (exceljs loads the whole archive) unless the shared artifact cache
 * already holds it.
 */
const TABULAR_FILE_SIZE_HINT = 512 * 1024; // @provenance design
/** Head sample for the shape sniff and for extrapolating tokens of a large text file. */
const SNIFF_SAMPLE_BYTES = 64 * 1024; // @provenance cap
/** Leading lines a text-table preview starts from (header + first records). */
const TEXT_PREVIEW_LINES = 12; // @provenance design

/**
 * One redirect per path and submit, a few per submit in all: a model that
 * reads the same table whole after seeing its shape has a reason (the read
 * window is capped and compacted like any result) — the heuristic accepts it.
 */
const TABULAR_BULK_READ_STEER_LIMIT = 1;
const TABULAR_BULK_READ_STEER_CEILING = 4; // @provenance cap
const TABULAR_BULK_READ_BUDGET_KEY = "tabular_bulk_read";

const TABULAR_EXT_RE = /\.(?:csv|tsv|xls|xlsx|xlsm|ods|jsonl|ndjson)$/i;
/** Binary workbooks: measured through the document plane, as `workspace_read` renders them. */
const WORKBOOK_EXT_RE = /\.(?:xls|xlsx|xlsm|ods)$/i;

/**
 * Shared sniff for the chat read-airlock. Deliberately mirrors
 * disclosure.ts `looksLikeTabularDataset`: spreadsheets by extension;
 * JSONL/NDJSON by name; JSON by shape (root array of objects = records; root
 * object = config/payload stays readable). A large raw-text file counts as an
 * analysis input regardless of shape; a document the read windows by unit
 * (PDF, Word, slides, images) never does — size says nothing about rows there.
 */
export function looksLikeTabularDataFile(filePath: string): boolean {
  const name = filePath.toLowerCase();
  if (TABULAR_EXT_RE.test(name)) return true;

  let size = 0;
  try {
    size = statSync(filePath).size;
  } catch (error) {
    noteSuppressedError("tabular-bulk-read.looksLikeTabularDataFile", error, "probe");
    return false;
  }
  if (size > TABULAR_FILE_SIZE_HINT) return !isExtractableDocumentPath(name);
  if (!/\.(?:json|txt|dat)$/.test(name)) return false;

  try {
    const head = readFileSync(filePath, "utf8").slice(0, SNIFF_SAMPLE_BYTES);
    if (/\.(?:json)$/.test(name)) {
      // Root array whose first element is an object (records), not scalars.
      return /^\[\s*\{/.test(head);
    }
    // .txt/.dat style dumps: JSON/JSONL-shaped content counts as tabular too.
    const first = head.split("\n")[0]?.trim() ?? "";
    return first.startsWith("[") || first.startsWith("{");
  } catch (error) {
    noteSuppressedError("tabular-bulk-read.looksLikeTabularDataFile-2", error, "probe");
    return false;
  }
}

/**
 * Tokens a whole-file table read may inline before it counts as bulk: the
 * attachment plane's inline-vs-outline threshold (`resolveDisclosureBudgets`,
 * 6 % of the live prompt window, clamped 2k–40k), so "small enough to read
 * whole" means the same for an attached and a read table. Without a live
 * budget the AGENTS.md default window applies (65,536 → ~3.9k tokens).
 *
 * Calibrated against the classes on both sides: the redirected waste is paged
 * reads of ~56k chars (~15k tokens each) and a 332 KB CSV (~95k tokens) — bulk
 * on a 65k window (3.9k) and on a 160k one (9.6k) alike; a ~60-token workbook
 * must stay readable, and a few-hundred-row sheet a user edits by hand fits a
 * large window whole.
 */
export function resolveTabularBulkReadTokens(contextBudgetTokens: number | undefined): number {
  return resolveDisclosureBudgets(contextBudgetTokens).inlineThreshold;
}

/** Tokens of the sheet outline / leading rows a redirected bulk read shows: the attachment plane's tabular shape cap. */
export function resolveTabularPreviewTokens(contextBudgetTokens: number | undefined): number {
  return resolveDisclosureBudgets(contextBudgetTokens).tabularInlineLimit;
}

export interface TabularReadSize {
  bytes: number;
  /**
   * Tokens a whole-file read inlines: counted, or extrapolated from the
   * file's own head sample. Absent when a workbook over the size hint was not
   * extracted — `bytes` is then the evidence.
   */
  tokens?: number;
  bulk: boolean;
  /** Sheet names, addressed header and first rows of a bulk table (empty otherwise). */
  preview: string;
}

/** Tokens of `text`, extrapolated from a head sample when it is long. */
function measuredTokens(text: string): number {
  if (text.length <= SNIFF_SAMPLE_BYTES) return countTokens(text);
  const sample = text.slice(0, graphemeCutIndex(text, SNIFF_SAMPLE_BYTES));
  return Math.round((countTokens(sample) / sample.length) * text.length);
}

function usableArtifact(artifact: DocumentArtifact | null): artifact is DocumentArtifact {
  return (
    artifact !== null &&
    artifact.extractionOutcome !== "failed" &&
    artifact.extractionOutcome !== "unavailable"
  );
}

async function measureWorkbook(
  absPath: string,
  bytes: number,
  limitTokens: number,
  previewTokens: number
): Promise<TabularReadSize | null> {
  // The read renders a workbook through the document plane; extraction is
  // cached, so the read that follows a pass reuses this artifact.
  const artifact =
    bytes <= TABULAR_FILE_SIZE_HINT
      ? await extractDocumentArtifact(absPath).catch((error: unknown) => {
          noteSuppressedError("tabular-bulk-read.measureWorkbook", error, "probe");
          return null;
        })
      : await peekDocumentArtifact(absPath).catch((error: unknown) => {
          noteSuppressedError("tabular-bulk-read.measureWorkbook-2", error, "probe");
          return null;
        });
  if (usableArtifact(artifact)) {
    const tokens = measuredTokens(artifact.text);
    const bulk = tokens > limitTokens;
    return {
      bytes,
      tokens,
      bulk,
      preview: bulk ? discloseTabularHead(artifact, previewTokens) : ""
    };
  }
  // A small workbook that does not extract: the read reports why (fail open).
  if (bytes <= TABULAR_FILE_SIZE_HINT) return null;
  return { bytes, bulk: true, preview: "" };
}

function textPreview(head: string, previewTokens: number): string {
  const lines = head.split("\n").slice(0, TEXT_PREVIEW_LINES);
  const numbered = lines
    .map((line, index) => `${index + 1}: ${line.replace(/\r$/, "")}`)
    .join("\n");
  return truncateToTokenLimit(numbered, previewTokens);
}

async function measureText(
  absPath: string,
  bytes: number,
  limitTokens: number,
  previewTokens: number
): Promise<TabularReadSize | null> {
  const handle = await open(absPath, "r").catch((error: unknown) => {
    noteSuppressedError("tabular-bulk-read.measureText", error, "probe");
    return null;
  });
  if (!handle) return null;
  try {
    const sampleBytes = Math.min(bytes, SNIFF_SAMPLE_BYTES);
    const buffer = Buffer.alloc(sampleBytes);
    const { bytesRead } = await handle.read(buffer, 0, sampleBytes, 0);
    const head = buffer.subarray(0, bytesRead).toString("utf8");
    const headTokens = countTokens(head);
    const tokens =
      bytesRead >= bytes || bytesRead === 0
        ? headTokens
        : Math.round((headTokens / bytesRead) * bytes);
    const bulk = tokens > limitTokens;
    return { bytes, tokens, bulk, preview: bulk ? textPreview(head, previewTokens) : "" };
  } finally {
    await handle.close().catch((error: unknown) => {
      noteSuppressedError("tabular-bulk-read.measureText-2", error, "best-effort");
      return undefined;
    });
  }
}

/**
 * Measure what a whole-file read of `absPath` would inline against
 * `limitTokens`; a bulk table's preview is capped at `previewTokens`. Null when the file cannot be measured — the guard then fails
 * open and the read reports the problem itself.
 */
export async function measureTabularRead(
  absPath: string,
  limitTokens: number,
  previewTokens: number
): Promise<TabularReadSize | null> {
  const bytes = await stat(absPath)
    .then((info) => (info.isFile() ? info.size : null))
    .catch((error: unknown) => {
      noteSuppressedError("tabular-bulk-read.measureTabularRead", error, "probe");
      return null;
    });
  if (bytes === null) return null;
  return WORKBOOK_EXT_RE.test(absPath)
    ? measureWorkbook(absPath, bytes, limitTokens, previewTokens)
    : measureText(absPath, bytes, limitTokens, previewTokens);
}

function formatSize(size: Pick<TabularReadSize, "bytes" | "tokens">): string {
  return size.tokens !== undefined
    ? `~${size.tokens.toLocaleString("en-US")} tokens`
    : `${(size.bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildTabularReadRefusal(
  filePath: string,
  size?: TabularReadSize,
  limitTokens?: number
): PolicyRefusal {
  const measured = size
    ? ` of ${formatSize(size)}${limitTokens ? `, over the ~${limitTokens.toLocaleString("en-US")}-token share of this context window a whole read may take` : ""}`
    : "";
  const preview = size?.preview.trim()
    ? `\n\nShape (header and first rows):\n${size.preview.trim()}`
    : "";
  const body =
    `\`${filePath}\` is a rows-of-records dataset${measured} — ` +
    "inlining its rows burns context for data that belongs in the analysis sandbox.\n\n" +
    "NEXT: call `run_analysis` with `file` set to this path; omit `code` for columns, types and a preview. Then compute over preloaded pandas df/pd/np with Python. `file`/`path` are tool arguments only, `file_text` is content, and variables persist between calls of this chat. Assign the answer to `result`, " +
    "or set `output_file` to materialize a transform. For one specific value, filter " +
    '(df[df["col"] == "..."]) instead of paging the file. To inspect or edit specific cells, a targeted ' +
    "workspace_read stays allowed: anchor_line/limit, or for a workbook a `ref` window (`file#Sheet!A1:F40`)." +
    preview;
  return { code: "tabular_bulk_read", body };
}

/**
 * Spend one bulk-read redirect for `tablePath`. Denied (budget spent) means
 * the heuristic accepts the read: it runs, capped and compacted like any
 * result (AGENTS.md "a heuristic interception that runs out of budget accepts
 * the turn"). Fixtures without a recovery facade always redirect.
 */
export function spendBulkReadRedirect(state: GuardExecutionState, tablePath: string): boolean {
  const record = state.options.recordRecovery;
  if (!record) return true;
  return recordRecoveryWithCeiling(
    record,
    {
      kind: "loop_recovery",
      subject: tablePath,
      causeCode: "tabular_bulk_read",
      budgetKey: `${TABULAR_BULK_READ_BUDGET_KEY}:${tablePath}`,
      cause: "a whole-file read of a table whose measured size is bulk for the live context window",
      remedy: "run_analysis on the path, or a targeted ref/line window",
      scope: "submit"
    },
    TABULAR_BULK_READ_STEER_LIMIT,
    { budgetKey: `${TABULAR_BULK_READ_BUDGET_KEY}:total`, limit: TABULAR_BULK_READ_STEER_CEILING }
  ).allowed;
}
