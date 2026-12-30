/**
 * What run_analysis adds to a finished run's result: the data files a
 * deliverable should read by reference (with their row-source check), the
 * program file kept beside the data, the collected written paths, and the cap
 * on the serialized result.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { loadSpecRefTable } from "../../chart/chart-source.js";
import { checkRowSources, formatRowSourceCheck } from "../../document/row-source-check.js";
import { attachWrittenPaths } from "../../write-result-contract.js";
import { sessionScratchRel } from "../../../sessions/session-scratch.js";
import { keepInlineProgram, type ScriptIo } from "../../run-analysis/analysis-scripts.js";
import { currentSubAgentWorker } from "../../shell/shell-task-owner.js";
import type { AnalysisToolDeps } from "./analysis-tool-handlers.js";
import type { GrantPathContext } from "../../sandbox-roots.js";

const RUN_ANALYSIS_MAX_RESULT_CHARS = 24_000;

const DATA_FILE_RE = /\.(?:csv|tsv|json|jsonl|ndjson|xlsx)$/i;

/** Refs a first look (inspect, no code) read whole: the analyzed file, or the inputs. */
function inspectedRefs(disclosed: Record<string, unknown>): string[] {
  if (disclosed.analysisOperation !== "inspect") return [];
  if (typeof disclosed.analyzedFile === "string") return [disclosed.analyzedFile];
  return (Array.isArray(disclosed.inputs) ? disclosed.inputs : [])
    .flatMap((input) =>
      input && typeof input === "object" && typeof (input as { ref?: unknown }).ref === "string"
        ? [(input as { ref: string }).ref]
        : []
    )
    .slice(0, 4);
}

/**
 * Tables a run saved (output_file, data files written to OUT_DIR) are the
 * data files deliverables should read (`from`), not re-type. Their rows are
 * checked against the sources they cite right here, before any deliverable is
 * built on them (report, never block). A first look at a table names the
 * file itself the same way: a model that
 * inspects a CSV otherwise prints all rows in a second call only to type them into
 * the dashboard — the preview holds five rows, the file more.
 */
export async function withDataFileNotes(
  disclosed: Record<string, unknown>,
  outputFileRel: string | undefined,
  ctx: GrantPathContext
): Promise<Record<string, unknown>> {
  if (disclosed.success !== true) return disclosed;
  const saved = [
    ...(outputFileRel ? [outputFileRel] : []),
    ...(Array.isArray(disclosed.files) ? disclosed.files : []).flatMap((file) =>
      file && typeof file === "object" && typeof (file as { path?: unknown }).path === "string"
        ? [(file as { path: string }).path]
        : []
    )
  ].filter((rel) => DATA_FILE_RE.test(rel));
  const tables: string[] = [];
  const checks: string[] = [];
  for (const rel of saved) {
    const loaded = await loadSpecRefTable(rel, ctx, "data file");
    if (!loaded.ok) continue;
    tables.push(rel);
    const rowSources = await checkRowSources(loaded.table, ctx);
    if (rowSources)
      checks.push(
        saved.length > 1
          ? `${rel}: ${formatRowSourceCheck(rowSources)}`
          : formatRowSourceCheck(rowSources)
      );
  }
  for (const ref of inspectedRefs(disclosed)) {
    if (tables.includes(ref)) continue;
    const loaded = await loadSpecRefTable(ref, ctx, "data file");
    if (loaded.ok && loaded.table.rows.length > 1) tables.push(ref);
  }
  if (tables.length === 0) return disclosed;
  return {
    ...disclosed,
    dataFile:
      `Deliverables read ${tables.map((rel) => `from: "${rel}"`).join(", ")} by reference — never re-type its rows: ` +
      'a dashboard section {title, layout:"table"|"chart", from}, a KPI {label, from, column, agg:"sum"}, a workbook sheet {name, from}.',
    ...(checks.length > 0 ? { rowSources: checks.join(" ") } : {})
  };
}

export function scriptIo(deps: AnalysisToolDeps): ScriptIo {
  // A sub-agent sends its program again: a read-only one cannot edit a draft, and several at work
  // would share the one of the chat.
  const drafts = deps.sessionId && !currentSubAgentWorker();
  return {
    workspaceRoot: deps.workspaceRoot,
    ...(drafts ? { draftDir: sessionScratchRel(deps.sessionId!) } : {}),
    ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {})
  };
}

/**
 * Name the program file in the result: the script that ran, the program kept
 * beside the data it wrote, or the draft of a long program that failed — with
 * the next move (fix the line in the file, re-run with script).
 */
export async function withProgramFile(
  disclosed: Record<string, unknown>,
  code: string,
  run: { scriptRel: string | undefined; scriptWritten: boolean; outputFileRel: string | undefined },
  deps: AnalysisToolDeps
): Promise<Record<string, unknown>> {
  const success = disclosed.success === true;
  let script = run.scriptRel;
  let written = run.scriptWritten;
  if (!script) {
    const dataFiles = [
      ...(run.outputFileRel ? [run.outputFileRel] : []),
      ...(Array.isArray(disclosed.files) ? disclosed.files : []).flatMap((file) =>
        file && typeof file === "object" && typeof (file as { path?: unknown }).path === "string"
          ? [(file as { path: string }).path]
          : []
      )
    ];
    script = (await keepInlineProgram(code, { success, dataFiles }, scriptIo(deps))) ?? undefined;
    written = script !== undefined;
  }
  if (!script) return disclosed;
  if (!success) {
    // Only a raised exception names a line; a contract miss has none to fix.
    const failedLine = /\bline \d+/.test(asScalarString(disclosed.error));
    const next = `The program is saved as ${script} — ${failedLine ? "fix the failing line in that file" : "edit that file"} and re-run with script: "${script}" instead of re-sending the whole program.`;
    return { ...disclosed, script, error: [disclosed.error, next].filter(Boolean).join(" ") };
  }
  const writtenPaths = Array.isArray(disclosed.writtenPaths)
    ? (disclosed.writtenPaths as unknown[])
    : [];
  return { ...disclosed, script, ...(written ? { writtenPaths: [...writtenPaths, script] } : {}) };
}

/** Every path the run wrote, whole-run or per file, as the structured write contract. */
export function withCollectedWrittenPaths(
  record: Record<string, unknown>
): Record<string, unknown> {
  if (record.success !== true) return record;
  const collected: unknown[] = [];
  if (Array.isArray(record.writtenPaths)) {
    collected.push(...(record.writtenPaths as unknown[]));
  }
  if (Array.isArray(record.files)) {
    for (const file of record.files) {
      if (
        file &&
        typeof file === "object" &&
        Array.isArray((file as { writtenPaths?: unknown }).writtenPaths)
      ) {
        collected.push(...(file as { writtenPaths: unknown[] }).writtenPaths);
      }
    }
  }
  return attachWrittenPaths(record, collected, "stdout_only");
}

/** The result as text; one too large for the context becomes a retry instruction instead. */
export function serializeAnalysisResult(disclosed: unknown): string {
  const serialized = JSON.stringify(disclosed);
  if (serialized.length > RUN_ANALYSIS_MAX_RESULT_CHARS) {
    return JSON.stringify({
      success: false,
      retryable: true,
      error:
        `run_analysis returned ${serialized.length} chars — too large for the conversation context. ` +
        "Re-run with code that aggregates inside the sandbox (totals, group-bys, top-N slices) instead of returning raw rows, " +
        "or pass `output_file` to write the full result to the workspace and return only a short summary."
    });
  }
  return serialized;
}
