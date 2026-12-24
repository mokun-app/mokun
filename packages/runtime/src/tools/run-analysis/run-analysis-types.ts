/** The `run_analysis` call options and its result, shared by the engine and its output writers. */
import type { AnalysisInput } from "./run-analysis-load.js";
import type { AnalysisKernelHost } from "./run-analysis-kernel.js";
import type { PlotFinalizeResult } from "./run-analysis-plots.js";
import type { XlsxOutputPreview } from "./run-analysis-xlsx-output.js";

export interface AnalysisResult {
  success: boolean;
  result?: unknown;
  logs?: string[];
  rowCount?: number;
  columns?: string[];
  /** Named frames of a multi-table run (`dfs` keys) — compact, for orientation. */
  frames?: Array<{ name: string; rows: number; columns: string[]; headerRow?: number }>;
  error?: string;
  /** Workspace-relative path the full result was written to (when output_file was set). */
  outputFile?: string;
  /** Bytes written to outputFile. */
  bytesWritten?: number;
  /** For .xlsx output: rendered sheet summary (deterministic host render). */
  xlsx?: XlsxOutputPreview;
  /** Matplotlib plots staged by the sandbox and finalized under artifacts/. */
  plots?: PlotFinalizeResult["plots"];
  /** Data files the program wrote to OUT_DIR, saved into the workspace (bind them with from). */
  files?: Array<{ path: string; bytes: number }>;
  /** The session's sandbox: reused or new, why it restarted, what it holds now. */
  sandbox?: {
    kernel: "new" | "reused";
    restarted?: string;
    state?: { texts: string[]; frames: string[]; variables: string[] };
  };
  /** Non-fatal warnings from deterministic rendering (e.g. dropped rows over the cap). */
  warning?: string;
  /** Workspace-relative files this execution actually wrote. */
  writtenPaths?: string[];
  /** Present when success wrote no files (stdout-only compute). */
  pathObservationUnavailable?: string;
}

export interface RunAnalysisOptions {
  code?: string;
  filePath?: string;
  /** Display path for `filePath` (refs are built from it); default: basename. */
  fileLabel?: string;
  /** Several sources in ONE sandbox (`dfs`); takes precedence over filePath. */
  inputs?: AnalysisInput[];
  /** 1-based source row holding the column names (overrides detection). */
  headerRow?: number;
  /** Absolute, sandbox-validated path to write the full result to. */
  outputFile?: string;
  /** Workspace-relative label for outputFile, surfaced back to the model. */
  outputFileRel?: string;
  /** Called immediately before the successful output write, after analysis ran. */
  beforeOutputWrite?: () => void;
  /**
   * Absolute destination directory for matplotlib plots the sandbox stages.
   * When set AND the bundled runtime ships matplotlib, the sandbox gets a
   * PLOT_DIR staging channel and the host finalizes staged figures here
   * (checkpointed via beforePlotWrite).
   */
  plotsDirAbs?: string;
  /** Workspace-relative display path for finalized plots (e.g. "artifacts/charts"). */
  plotsDirRel?: string;
  /** Called before each finalized plot lands in plotsDirAbs. */
  beforePlotWrite?: (fileName: string) => void;
  /** Destination of data files the program writes to OUT_DIR (e.g. <workspace>/artifacts/data). */
  dataDirAbs?: string;
  /** Workspace-relative display path of dataDirAbs. */
  dataDirRel?: string;
  /** Called before each finalized data file lands in dataDirAbs. */
  beforeDataWrite?: (fileName: string) => void;
  /** Roots the Python program may read (workspace + the chat's granted folders). */
  readRoots?: readonly string[];
  /** Working directory of the Python program. */
  cwd?: string;
  /** Absolute workspace root, exposed as WORKSPACE (artifacts/ live there). */
  workspace?: string;
  /** Host side of read_document(ref) inside the Python program. */
  readDocument?: (ref: string) => Promise<unknown>;
  /** The chat session's kernel — variables and loaded inputs persist between calls. */
  kernelHost?: AnalysisKernelHost;
  /** Test seam — production defaults are the per-engine budgets above. */
  timeoutMs?: number;
  /** Test seam — production default is the host-owned analysis cache dir. */
  pythonCacheDir?: string;
  /** Project root for OS sandbox wrapping of the Python engine. */
  workspaceRoot?: string;
}
