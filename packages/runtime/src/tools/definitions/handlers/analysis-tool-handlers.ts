import { formatDocumentRef } from "../../../utils/document-ref.js";
import { runAnalysis } from "../../run-analysis/run-analysis.js";
import { pickStringArg } from "../../../utils/tool-arg-utils.js";
import type { AnalysisKernelHost } from "../../run-analysis/run-analysis-kernel.js";
import {
  readProgramArguments,
  resolveScriptArgument
} from "../../run-analysis/analysis-scripts.js";
import { analysisSandboxOptions, approvedReadGrants } from "./analysis-sandbox.js";
import { resolveAnalysisSources, type AnalysisSources } from "./analysis-sources.js";
import {
  scriptIo,
  serializeAnalysisResult,
  withCollectedWrittenPaths,
  withDataFileNotes,
  withProgramFile
} from "./analysis-disclosure.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  resolveGrantedWritePath,
  type GrantPathContext,
  type WorkspaceGrant
} from "../../sandbox-roots.js";

const MAX_DISCLOSED_INPUTS = 12; // @provenance cap

function codeUsesPreloadedSource(code: string): boolean {
  return /\b(?:df|rows|columns|file_text|fileText|data)\b/.test(code);
}

export function classifyAnalysisOperation(code: string): "inspect" | "compute" {
  const trimmed = code.trim();
  if (!trimmed) return "inspect";
  const inspectionOnly =
    /\b(?:head|sample|dtypes|columns|shape|info|describe)\b/.test(trimmed) &&
    !/\b(?:sum|mean|median|count|value_counts|groupby|agg|aggregate|min|max|corr|quantile|sort_values|nlargest|nsmallest|reduce|filter)\b/.test(
      trimmed
    );
  return inspectionOnly ? "inspect" : "compute";
}

export interface AnalysisToolDeps extends AnalysisKernelDeps {
  workspaceRoot: string;
  /** The chat, whose scratch folder keeps a failed program. */
  sessionId?: string;
  /** Inputs may come from any grant; outputs only land in write grants. */
  grants?: readonly WorkspaceGrant[];
  getLatestAttachmentDocumentPath?: () => string | null;
  getAttachmentDocumentPaths?: () => string[];
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
}

/** The chat session's run_analysis kernel — variables and loaded inputs persist between calls; absent → one-shot runs. */
export interface AnalysisKernelDeps {
  analysisKernels?: AnalysisKernelHost | undefined;
}

/** The program the call runs: the inline code, or the script file resolved through the write plane. */
async function resolveProgram(
  args: Record<string, unknown>,
  deps: AnalysisToolDeps,
  grantCtx: GrantPathContext
): Promise<
  | {
      code: string;
      scriptRel: string | undefined;
      scriptWritten: boolean;
      note: string | undefined;
    }
  | { error: string }
> {
  const program = readProgramArguments(args);
  let code = program.code;
  let scriptRel: string | undefined;
  let scriptWritten = false;
  if (program.script) {
    const resolved = await resolveScriptArgument(program.script, code, scriptIo(deps), grantCtx);
    if ("error" in resolved) return { error: resolved.error };
    code = resolved.code;
    scriptRel = resolved.script;
    scriptWritten = resolved.saved;
  }
  return { code, scriptRel, scriptWritten, note: program.note };
}

/** `output_file`: where the one result file lands, as the checkpoint, display and absolute path. */
function resolveOutputFile(
  args: Record<string, unknown>,
  grantCtx: GrantPathContext
): { abs?: string; rel?: string; physicalRel?: string } | { error: string } {
  const outputArg = pickStringArg(args, ["output_file"]);
  if (!outputArg) return {};
  let abs: string;
  try {
    abs = resolveGrantedWritePath(outputArg, grantCtx);
  } catch {
    return {
      error:
        "run_analysis: output_file path escapes the writable roots — use the chat workspace or the working folder (read-only folders are not writable)."
    };
  }
  return {
    abs,
    physicalRel: checkpointSubjectPath(abs, grantCtx.workspaceRoot),
    rel: displayGrantedPath(abs, grantCtx)
  };
}

/** What the model learns about the run besides its output. */
interface RunDisclosure {
  analysisOperation: "inspect" | "compute";
  analysisSourceUsed: boolean;
}

/** One run per file: each result carries its own file, plus a note when the attachments stood in. */
async function runPerFile(
  code: string,
  sources: AnalysisSources,
  grantCtx: GrantPathContext,
  sandbox: ReturnType<typeof analysisSandboxOptions>,
  disclosure: RunDisclosure
): Promise<Record<string, unknown>> {
  const { filePaths, labelOf, headerRow, usedAttachmentFallback } = sources;
  const files: Array<Record<string, unknown>> = [];
  for (const currentFilePath of filePaths) {
    const result = await runAnalysis({
      code,
      filePath: currentFilePath,
      fileLabel: labelOf(currentFilePath),
      ...(headerRow !== undefined ? { headerRow } : {}),
      ...sandbox,
      workspaceRoot: grantCtx.workspaceRoot
    });
    files.push({
      ...result,
      ...disclosure,
      analysisScope: "whole-source",
      analyzedFile: displayGrantedPath(currentFilePath, grantCtx)
    });
  }
  return {
    success: files.every((file) => file.success === true),
    fileCount: files.length,
    files,
    ...(usedAttachmentFallback
      ? {
          note: "No file argument was given — analyzed all current attached documents independently. Each file ran separately and has its own result.",
          analyzedFiles: files.map((file) => file.analyzedFile)
        }
      : {})
  };
}

/** One sandbox: the loaded `inputs`, one file, or no file; the result names the source that ran. */
async function runSingleSource(
  code: string,
  sources: AnalysisSources,
  output: { abs?: string; rel?: string; physicalRel?: string },
  grantCtx: GrantPathContext,
  sandbox: ReturnType<typeof analysisSandboxOptions>,
  deps: AnalysisToolDeps,
  disclosure: RunDisclosure
): Promise<Record<string, unknown>> {
  const { analysisInputs, filePaths, labelOf, headerRow } = sources;
  const filePath = filePaths[0];
  const analysis = await runAnalysis({
    code,
    workspaceRoot: grantCtx.workspaceRoot,
    ...(analysisInputs
      ? { inputs: analysisInputs }
      : filePath
        ? { filePath, fileLabel: labelOf(filePath) }
        : {}),
    ...(headerRow !== undefined ? { headerRow } : {}),
    ...(output.abs ? { outputFile: output.abs, outputFileRel: output.rel! } : {}),
    ...(output.physicalRel
      ? {
          beforeOutputWrite: () => deps.checkpointManager?.recordBeforeWrite(output.physicalRel!)
        }
      : {}),
    // OUT_DIR channel: staged images -> artifacts/charts, data files ->
    // artifacts/data, per-file checkpoints — same contract as output_file.
    ...sandbox
  });
  // The silent latest-attachment fallback must not hide WHICH file ran:
  // a wrong-file analysis would otherwise be indistinguishable from a
  // correct one. Also cap the serialized result — a `return rows` puts the
  // whole dataset into context; a clear retry instruction beats truncated
  // JSON the model cannot parse.
  let disclosed: Record<string, unknown> = analysisInputs
    ? {
        ...analysis,
        ...disclosure,
        analysisScope: "whole-source",
        // A folder fan-out can load 200 files: list the first few, count the rest.
        inputs: analysisInputs.slice(0, MAX_DISCLOSED_INPUTS).map((input) => ({
          ref: formatDocumentRef(input.file, input.anchor ?? null),
          file: displayGrantedPath(input.absPath, grantCtx),
          ...(input.name ? { name: input.name } : {})
        })),
        ...(analysisInputs.length > MAX_DISCLOSED_INPUTS
          ? { inputCount: analysisInputs.length }
          : {})
      }
    : filePath
      ? {
          ...analysis,
          ...disclosure,
          analysisScope: "whole-source",
          analyzedFile: displayGrantedPath(filePath, grantCtx),
          ...singleFileNotes(filePath, sources, disclosure)
        }
      : { ...analysis };
  // Surface staged plots as first-class deliverables so the model mentions
  // them (the files exist under artifacts/charts; the user can open them).
  const plotFiles = (disclosed as { plots?: Array<{ path: string }> }).plots;
  if (Array.isArray(plotFiles) && plotFiles.length > 0) {
    disclosed = {
      ...disclosed,
      note: `${plotFiles.length} plot(s) saved: ${plotFiles.map((p) => p.path).join(", ")}. Mention these paths to the user once — do not paste the images or re-read them.`
    };
  }
  return disclosed;
}

/** The notes a one-file result adds: sheet addresses after a first look, and how the file was chosen. */
function singleFileNotes(
  filePath: string,
  sources: AnalysisSources,
  disclosure: RunDisclosure
): Record<string, unknown> {
  const { explicitFileArg, recoveredFromMissingExplicitPath, usedAttachmentFallback } = sources;
  return {
    // The rows above carry no sheet addresses; a cell edit that follows needs them.
    ...(disclosure.analysisOperation === "inspect" && /\.xls[xm]?$/i.test(filePath)
      ? {
          cellAddresses:
            "Sheet row 1 holds the column names, so the first data row is sheet row 2 (cells A2, B2, …)."
        }
      : {}),
    ...(recoveredFromMissingExplicitPath
      ? {
          note: `The requested file path \`${explicitFileArg}\` was not found; analyzed the current attached document instead (see analyzedFile).`
        }
      : usedAttachmentFallback
        ? {
            note: "No file argument was given — analyzed the latest attached document (see analyzedFile). Pass `file` explicitly if this is the wrong one."
          }
        : {})
  };
}

/** Dispatch run_analysis. Returns null when `name` is not handled here. */
export async function handleAnalysisTool(
  name: string,
  args: Record<string, unknown>,
  deps: AnalysisToolDeps
): Promise<string | null> {
  if (name !== "run_analysis") return null;
  const fail = (error: string) => JSON.stringify({ success: false, error });

  const { workspaceRoot } = deps;
  // `read`: folders outside the workspace the user approved for this call
  // (the path-boundary dialog asked before the call got here). They count as
  // read grants for inputs, read_document and the sandbox's read roots.
  const grantCtx: GrantPathContext = {
    workspaceRoot,
    grants: [...(deps.grants ?? []), ...approvedReadGrants(args.read, workspaceRoot)]
  };
  const program = await resolveProgram(args, deps, grantCtx);
  if ("error" in program) return fail(program.error);
  const { code, scriptRel, scriptWritten } = program;
  const disclosure: RunDisclosure = {
    analysisOperation: classifyAnalysisOperation(code),
    analysisSourceUsed: !code.trim() || codeUsesPreloadedSource(code)
  };
  const sources = resolveAnalysisSources(args, deps, grantCtx, readProgramArguments(args));
  if ("error" in sources) return fail(sources.error);
  const output = resolveOutputFile(args, grantCtx);
  if ("error" in output) return fail(output.error);
  if (sources.filePaths.length > 1 && output.abs) {
    return fail(
      "run_analysis: output_file is supported for one file at a time. " +
        "Run each file separately or return compact per-file summaries."
    );
  }
  const sandbox = analysisSandboxOptions(workspaceRoot, grantCtx, deps);
  let disclosed: Record<string, unknown> =
    sources.filePaths.length > 1
      ? await runPerFile(code, sources, grantCtx, sandbox, disclosure)
      : await runSingleSource(code, sources, output, grantCtx, sandbox, deps, disclosure);
  disclosed = await withDataFileNotes(disclosed, output.rel, grantCtx);
  disclosed = await withProgramFile(
    disclosed,
    code,
    { scriptRel, scriptWritten, outputFileRel: output.rel },
    deps
  );
  if (program.note) disclosed = { ...disclosed, argumentNote: program.note };
  return serializeAnalysisResult(withCollectedWrittenPaths(disclosed));
}
