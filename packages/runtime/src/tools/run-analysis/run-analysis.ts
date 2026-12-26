/**
 * run_analysis — sandboxed Python execution for data questions in chat.
 *
 * The model writes a small Python program (pandas/numpy/openpyxl bundled);
 * we run it against the pinned CPython staged into the .app by
 * scripts/stage-python-runtime.mjs (MOKUN_RESOURCES/python) with a hard
 * timeout, an import allowlist, and no filesystem access — data arrives
 * parsed via stdin, the answer rides back as one JSON envelope.
 *
 * When no bundled runtime exists (dev checkouts, CI), the legacy JavaScript
 * worker engine (run-analysis-js.ts) runs instead so the tool degrades instead
 * of dying. Host-side contracts live here: data loading plane, deterministic
 * output_file materialization, display truncation.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  loadAnalysisInputs,
  recordsOf,
  missingInputsError,
  textOnlyInputsHint,
  type AnalysisDataPayload,
  type AnalysisInput
} from "./run-analysis-load.js";
import {
  lintPythonAnalysisCode,
  pythonEngineAvailable,
  runPythonEngine,
  type PythonEngineResult
} from "./run-analysis-python.js";
import { ANALYSIS_TIMEOUT_MS, lintJsAnalysisCode, runJsEngine } from "./run-analysis-js.js";
import {
  unwritableOutputNote,
  writeOrAdoptOutput,
  type AnalysisOutputWrite
} from "./run-analysis-output.js";
import {
  emptyDir,
  emptyStaged,
  finalizeStaged,
  type StagedOutputs
} from "./run-analysis-staging.js";
import { attachWrittenPaths } from "../write-result-contract.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { AnalysisResult, RunAnalysisOptions } from "./run-analysis-types.js";

export {
  decodeDelimitedBytes,
  normalizeDelimitedText
} from "../../utils/run-analysis-delimited-text.js";
export { MAX_ANALYSIS_OUTPUT_BYTES, serializeAnalysisOutput } from "./run-analysis-output.js";
export type { AnalysisResult, RunAnalysisOptions } from "./run-analysis-types.js";
export {
  MAX_ANALYSIS_PAYLOAD_BYTES,
  MAX_ANALYSIS_ROWS,
  MAX_ANALYSIS_SOURCE_BYTES,
  type AnalysisInput
} from "./run-analysis-load.js";

/** Python pays interpreter boot + pandas import before any compute — 10s was the JS-worker budget. */
const PYTHON_ANALYSIS_TIMEOUT_MS = 300_000;
const MAX_OUTPUT_CHARS = 8_000;

function usePythonKernel(options: RunAnalysisOptions): boolean {
  return pythonEngineAvailable() && options.kernelHost !== undefined;
}

/**
 * Shared loading plane (run-analysis-load.ts) — declared inputs arrive
 * host-decoded in both engines. The Python program may also read files in
 * its read roots itself (and documents through read_document); the JS
 * fallback engine sees only the payload.
 */
async function loadPayload(
  code: string,
  options: RunAnalysisOptions
): Promise<{ dataPayload: AnalysisDataPayload } | { error: string }> {
  const inputs: AnalysisInput[] =
    options.inputs ??
    (options.filePath
      ? [{ absPath: options.filePath, file: options.fileLabel ?? path.basename(options.filePath) }]
      : []);
  let dataPayload: AnalysisDataPayload = { rows: null, columns: null, texts: {} };
  // A session kernel that already holds loaded inputs serves `texts` / `dfs`
  // from an earlier call — nothing is missing then.
  if (inputs.length === 0 && !(usePythonKernel(options) && options.kernelHost?.holdsInputs())) {
    const missing = missingInputsError(code);
    if (missing) return { error: missing };
  } else {
    try {
      const loaded = await loadAnalysisInputs(inputs, {
        ...(options.headerRow !== undefined ? { headerRow: options.headerRow } : {}),
        includeWorkbooks: /\b(?:openpyxl|workbook_bytes)\b/.test(code)
      });
      if (!loaded.ok) return { error: loaded.error };
      dataPayload = loaded.payload;
    } catch (err) {
      const msg = unknownErrorMessage(err, "unknown error");
      return { error: `Could not read data file: ${msg}` };
    }
  }
  return { dataPayload };
}

type EngineOutcome = PythonEngineResult | Awaited<ReturnType<typeof runJsEngine>>;

/** Run the program on the Python kernel when it is installed, else on the JS fallback engine. */
async function runEngine(
  code: string,
  dataPayload: AnalysisDataPayload,
  frame: { rows: AnalysisDataPayload["rows"]; columns: AnalysisDataPayload["columns"] },
  engine: { usePython: boolean; timeoutMs: number; plotDir: string | null },
  options: RunAnalysisOptions
): Promise<EngineOutcome> {
  const { usePython, timeoutMs, plotDir } = engine;
  const { rows, columns } = frame;
  return usePython
    ? await runPythonEngine({
        code,
        dataPayload,
        timeoutMs,
        ...(plotDir ? { outDir: plotDir } : {}),
        ...(options.readRoots ? { readRoots: options.readRoots } : {}),
        ...(options.cwd ? { cwd: options.cwd } : {}),
        ...(options.workspace ? { workspace: options.workspace } : {}),
        ...(options.readDocument ? { readDocument: options.readDocument } : {}),
        ...(options.kernelHost ? { kernelHost: options.kernelHost } : {}),
        ...(currentToolCallSignal() ? { signal: currentToolCallSignal()! } : {}),
        ...(options.pythonCacheDir ? { cacheDir: options.pythonCacheDir } : {}),
        ...(options.workspaceRoot ? { workspaceRoot: options.workspaceRoot } : {})
      })
    : await runJsEngine({
        code: code.trim()
          ? code
          : "const names = Object.keys(texts); return { rowCount: rows?.length ?? null, columns: columns ?? [], sample: rows?.slice(0, 5) ?? null, textPreview: rows ? undefined : fileText?.slice(0, 2000), ...(names.length > 1 ? { texts: Object.fromEntries(names.map(n => [n, texts[n].length])) } : {}) };",
        dataPayload: { rows, columns, texts: dataPayload.texts, tables: dataPayload.tables ?? [] },
        timeoutMs
      });
}

/** The kernel facts the result reports back (state of the session sandbox). */
function kernelSandbox(python: PythonEngineResult | undefined) {
  return python?.kernel
    ? {
        kernel: python.kernel,
        ...(python.restarted ? { restarted: python.restarted } : {}),
        ...(python.state
          ? {
              state: {
                texts: python.state.texts,
                frames: python.state.frames,
                variables: python.state.variables
              }
            }
          : {})
      }
    : undefined;
}

/** The display value: a long result is clamped; with `output_file` the full result is already on disk. */
function displayValue(
  result: unknown,
  outputFile: string | undefined,
  outputFileRel: string | undefined
): unknown {
  let serialized: unknown = result;
  try {
    const json = JSON.stringify(result);
    if (json && json.length > MAX_OUTPUT_CHARS) {
      serialized = outputFile
        ? `${json.slice(0, MAX_OUTPUT_CHARS)}…[truncated for display — full result written to ${outputFileRel ?? outputFile}]`
        : `${json.slice(0, MAX_OUTPUT_CHARS)}…[truncated — return a smaller summary instead]`;
    }
  } catch {
    serialized = String(result);
  }
  return serialized;
}

interface SuccessParts {
  logs: AnalysisResult["logs"];
  serialized: unknown;
  dataPayload: AnalysisDataPayload;
  rows: AnalysisDataPayload["rows"];
  columns: AnalysisDataPayload["columns"];
  sandbox: ReturnType<typeof kernelSandbox>;
  staged: StagedOutputs;
  writeResult: AnalysisOutputWrite | null;
  warnings: Array<string | null | undefined>;
}

/** The success envelope: display value, frames, delivered plots / data files and the output_file facts. */
function buildSuccessResult(parts: SuccessParts): AnalysisResult {
  const { logs, serialized, dataPayload, rows, columns, sandbox, staged, writeResult } = parts;
  const { finalizedPlots, finalizedData, plotDropped } = staged;
  const plotWarning =
    [
      ...parts.warnings,
      plotDropped.length > 0
        ? `${plotDropped.length} staged file(s) not delivered: ${plotDropped
            .slice(0, 6)
            .map((d) => `${d.fileName} (${d.reason})`)
            .join("; ")}.`
        : null
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const writtenCandidates = [
    ...(writeResult ? [writeResult.outputFile] : []),
    ...finalizedPlots.map((plot) => plot.path),
    ...finalizedData.map((file) => file.path)
  ];

  return attachWrittenPaths(
    {
      success: true,
      result: serialized,
      ...(logs ? { logs } : {}),
      ...(rows ? { rowCount: rows.length, columns: columns ?? [] } : {}),
      ...((dataPayload.tables?.length ?? 0) > 1
        ? {
            frames: dataPayload.tables!.map((table) => ({
              name: table.name,
              rows: table.rows.length,
              columns: table.columns.slice(0, 16),
              ...(table.headerRow !== undefined ? { headerRow: table.headerRow } : {})
            }))
          }
        : {}),
      ...(finalizedPlots.length > 0 ? { plots: finalizedPlots } : {}),
      ...(finalizedData.length > 0 ? { files: finalizedData } : {}),
      ...(sandbox ? { sandbox } : {}),
      ...(plotWarning ? { warning: plotWarning } : {}),
      ...(writeResult
        ? {
            outputFile: writeResult.outputFile,
            bytesWritten: writeResult.bytesWritten,
            ...(writeResult.preview ? { xlsx: writeResult.preview } : {}),
            ...(writeResult.warning ? { warning: writeResult.warning } : {})
          }
        : {})
    },
    writtenCandidates,
    "stdout_only"
  );
}

/** The single frame as records: the JS engine and the result's rowCount. */
function singleFrame(
  dataPayload: AnalysisDataPayload
): Pick<AnalysisDataPayload, "rows" | "columns"> {
  const onlyTable = dataPayload.tables?.length === 1 ? dataPayload.tables[0]! : null;
  const rows = dataPayload.rows ?? (onlyTable ? recordsOf(onlyTable) : null);
  const columns = dataPayload.columns ?? onlyTable?.columns ?? null;
  return { rows, columns };
}

/** OUT_DIR of a one-shot Python run that delivers plots or data files; a session kernel owns its own. */
async function stagingPlotDir(
  usePython: boolean,
  options: RunAnalysisOptions
): Promise<string | null> {
  let plotDir: string | null = null;
  if (usePython && (options.plotsDirAbs || options.dataDirAbs) && !options.kernelHost) {
    try {
      plotDir = await mkdtemp(path.join(tmpdir(), "mokun-analysis-out-"));
    } catch {
      plotDir = null;
    }
  }
  return plotDir;
}

/** The failure envelope; what the program staged is discarded. */
async function failedRun(
  engineResult: EngineOutcome,
  dirs: { plotDir: string | null; stageDir: string | null },
  textHint: string | null,
  sandbox: ReturnType<typeof kernelSandbox>
): Promise<AnalysisResult> {
  const { plotDir, stageDir } = dirs;
  if (plotDir) await rm(plotDir, { recursive: true, force: true });
  else if (stageDir) await emptyDir(stageDir);
  const error = [engineResult.error, textHint].filter(Boolean).join(" ");
  return {
    success: false,
    ...(error ? { error } : {}),
    ...(engineResult.logs ? { logs: engineResult.logs } : {}),
    ...(sandbox ? { sandbox } : {})
  };
}

export async function runAnalysis(options: RunAnalysisOptions): Promise<AnalysisResult> {
  const code = options.code ?? "";
  if (!code.trim() && !options.filePath && !options.inputs?.length) {
    return {
      success: false,
      error: "Pass a file (or attach one) to inspect it, or supply code for a calculation."
    };
  }
  // Fast static sandbox lint per engine — fail before paying a spawn.
  const lintError = pythonEngineAvailable()
    ? lintPythonAnalysisCode(code)
    : lintJsAnalysisCode(code);
  if (lintError) {
    return { success: false, error: lintError };
  }

  const loadedPayload = await loadPayload(code, options);
  if ("error" in loadedPayload) return { success: false, error: loadedPayload.error };
  const { dataPayload } = loadedPayload;
  const { rows, columns } = singleFrame(dataPayload);

  const usePython = pythonEngineAvailable();
  const timeoutMs =
    options.timeoutMs ?? (usePython ? PYTHON_ANALYSIS_TIMEOUT_MS : ANALYSIS_TIMEOUT_MS);
  // OUT_DIR: the one writable dir of the Python program, host-owned staging.
  // The host finalizes every byte afterwards (images -> plots dir, data -> data dir).
  const plotDir = await stagingPlotDir(usePython, options);
  const engineResult = await runEngine(
    code,
    dataPayload,
    { rows, columns },
    { usePython, timeoutMs, plotDir },
    options
  );

  // Text-only inputs + frame-shaped code: say where the text is, on success
  // ("0 invoices") and on failure alike, so the next call is self-correcting.
  const textHint = code.trim() ? textOnlyInputsHint(dataPayload, code) : null;
  const python = usePython ? (engineResult as PythonEngineResult) : undefined;
  const sandbox = kernelSandbox(python);
  // A session kernel's staging dir outlives the call: finalize from it, then empty it.
  const stageDir = plotDir ?? python?.outDir ?? null;
  if (!engineResult.ok) {
    return await failedRun(engineResult, { plotDir, stageDir }, textHint, sandbox);
  }

  const staged = stageDir ? await finalizeStaged(stageDir, plotDir, options) : emptyStaged;

  // Full result to disk when requested; the model only sees the truncated
  // display value below. This is the deterministic path that avoids streaming
  // large data through the model (and the resulting truncated/invalid writes).
  // .xlsx output is host-rendered from the tabular result (the sandbox stays
  // write-free); text formats keep the verbatim/JSON serialization path.
  const outputNote = options.outputFile ? unwritableOutputNote(options.outputFile) : undefined;
  const outputFile = outputNote ? undefined : options.outputFile;
  let writeResult: AnalysisOutputWrite | null = null;
  if (outputFile) {
    const write = await writeOrAdoptOutput(engineResult, outputFile, staged.finalizedData, options);
    if ("failed" in write) return write.failed;
    writeResult = write.written;
  }

  // Display truncation — clamp what reaches the conversation context. With
  // output_file the full result is already on disk, so the display value can
  // clamp freely instead of failing the call.
  const serialized = displayValue(engineResult.result, outputFile, options.outputFileRel);

  return buildSuccessResult({
    logs: engineResult.logs,
    serialized,
    dataPayload,
    rows,
    columns,
    sandbox,
    staged,
    writeResult,
    warnings: [outputNote, textHint]
  });
}
