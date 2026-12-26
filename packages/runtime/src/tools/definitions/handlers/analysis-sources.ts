/**
 * Which files a run_analysis call analyzes: the explicit `files` / `file`
 * arguments, the chat's attached documents when none is named, or the `inputs`
 * loaded together as one sandbox. Every path resolves through the read grants.
 */

import { existsSync } from "node:fs";

import type { AnalysisInput } from "../../run-analysis/run-analysis.js";
import { asStringArray, pickStringArg } from "../../../utils/tool-arg-utils.js";
import {
  MAX_ANALYSIS_INPUT_FILES,
  parseHeaderRow,
  parseRequestedInputs,
  resolveAnalysisInputs,
  splitAnalysisRef
} from "../../run-analysis/analysis-inputs.js";
import type { readProgramArguments } from "../../run-analysis/analysis-scripts.js";
import type { AnalysisToolDeps } from "./analysis-tool-handlers.js";
import {
  displayGrantedPath,
  resolveGrantedReadPath,
  tryResolveGrantedReadPath,
  type GrantPathContext
} from "../../sandbox-roots.js";

const RUN_ANALYSIS_MAX_FILES = 32; // @provenance contract named in the refusal text the model reads

/** The sources of one call: `inputs` (one sandbox) or `filePaths` (one run per file). */
export interface AnalysisSources {
  analysisInputs: AnalysisInput[] | null;
  filePaths: string[];
  labelOf: (abs: string) => string;
  explicitFileArg: string | undefined;
  usedAttachmentFallback: boolean;
  recoveredFromMissingExplicitPath: boolean;
  headerRow: ReturnType<typeof parseHeaderRow>;
}

/** The files a call names, and the chat's attached documents that stand in when it names none. */
function fileArguments(
  args: Record<string, unknown>,
  deps: AnalysisToolDeps,
  program: ReturnType<typeof readProgramArguments>
) {
  const explicitFileArg = program.fileAsScript ? undefined : pickStringArg(args, ["file", "path"]);
  const explicitFileArgs = [
    ...new Set(asStringArray(args.files ?? args.paths, RUN_ANALYSIS_MAX_FILES + 1))
  ];
  const attachmentFileArgs = [
    ...new Set(
      asStringArray(
        deps.getAttachmentDocumentPaths?.() ??
          deps.getLatestAttachmentDocumentPath?.() ??
          undefined,
        RUN_ANALYSIS_MAX_FILES + 1
      )
    )
  ];
  return { explicitFileArg, explicitFileArgs, attachmentFileArgs };
}

/** `inputs`: many refs loaded together into one sandbox; null when the call has none. */
function loadInputs(
  rawInputs: unknown,
  explicitFileArgs: readonly string[],
  explicitFileArg: string | undefined,
  grantCtx: GrantPathContext
): { analysisInputs: AnalysisInput[] | null } | { error: string } {
  // One sandbox, many inputs: refs load together as dfs[name].
  // A single file argument with an anchor (`Budget.xlsx#Plan`) is one input.
  const requestedInputs = parseRequestedInputs(rawInputs);
  if (
    requestedInputs.length === 0 &&
    explicitFileArgs.length === 0 &&
    explicitFileArg?.includes("#") &&
    splitAnalysisRef(explicitFileArg, grantCtx).anchor
  ) {
    requestedInputs.push({ ref: explicitFileArg });
  }
  if (requestedInputs.length === 0) return { analysisInputs: null };
  if (explicitFileArgs.length > 0) {
    return {
      error:
        "run_analysis: pass either inputs (one sandbox with dfs) or files (one sandbox per file), not both."
    };
  }
  if (requestedInputs.length > MAX_ANALYSIS_INPUT_FILES) {
    return {
      error: `run_analysis accepts at most ${MAX_ANALYSIS_INPUT_FILES} inputs per call — pass a folder ref ("dir/") or split the run.`
    };
  }
  const resolved = resolveAnalysisInputs(requestedInputs, grantCtx);
  if (!resolved.ok) return { error: resolved.error };
  return { analysisInputs: resolved.inputs };
}

/** The granted absolute paths of the requested files, one run each. */
function resolveFilePaths(
  requestedFileArgs: readonly string[],
  call: {
    explicitFileArg: string | undefined;
    attachmentFileArgs: readonly string[];
    usedAttachmentFallback: boolean;
  },
  grantCtx: GrantPathContext
):
  | {
      filePaths: string[];
      fileLabels: Map<string, string>;
      recoveredFromMissingExplicitPath: boolean;
    }
  | { error: string } {
  const { explicitFileArg, attachmentFileArgs, usedAttachmentFallback } = call;
  const attachmentFileArg = attachmentFileArgs.at(-1);
  let recoveredFromMissingExplicitPath = false;
  const filePaths: string[] = [];
  // Refs in results are built from the path as the model named it.
  const fileLabels = new Map<string, string>();
  for (const requestedFileArg of requestedFileArgs) {
    let abs: string;
    try {
      abs = resolveGrantedReadPath(requestedFileArg, grantCtx);
    } catch {
      return {
        error:
          "run_analysis: file path escapes the chat workspace and the folders granted to this chat."
      };
    }
    if (
      explicitFileArg &&
      requestedFileArgs.length === 1 &&
      !existsSync(abs) &&
      attachmentFileArg &&
      attachmentFileArgs.length === 1
    ) {
      // A stale-path recovery must never turn an out-of-scope symlink into
      // the replacement source: an unresolvable attachment keeps the original
      // missing path/error.
      const validatedAttachment = tryResolveGrantedReadPath(attachmentFileArg, grantCtx, {
        mustExist: true
      });
      if (validatedAttachment) {
        abs = validatedAttachment;
        recoveredFromMissingExplicitPath = true;
      }
    }
    if (!filePaths.includes(abs)) filePaths.push(abs);
    if (!recoveredFromMissingExplicitPath && !usedAttachmentFallback)
      fileLabels.set(abs, requestedFileArg);
  }
  return { filePaths, fileLabels, recoveredFromMissingExplicitPath };
}

export function resolveAnalysisSources(
  args: Record<string, unknown>,
  deps: AnalysisToolDeps,
  grantCtx: GrantPathContext,
  program: ReturnType<typeof readProgramArguments>
): AnalysisSources | { error: string } {
  const { explicitFileArg, explicitFileArgs, attachmentFileArgs } = fileArguments(
    args,
    deps,
    program
  );
  if (
    explicitFileArgs.length > RUN_ANALYSIS_MAX_FILES ||
    attachmentFileArgs.length > RUN_ANALYSIS_MAX_FILES
  ) {
    return {
      error: `run_analysis accepts at most ${RUN_ANALYSIS_MAX_FILES} distinct files per call. Split the request into bounded batches.`
    };
  }
  const requestedFileArgs =
    explicitFileArgs.length > 0
      ? explicitFileArgs
      : explicitFileArg
        ? [explicitFileArg]
        : attachmentFileArgs;
  const headerRow = parseHeaderRow(args.header_row ?? args.headerRow);
  const loaded = loadInputs(args.inputs, explicitFileArgs, explicitFileArg, grantCtx);
  if ("error" in loaded) return { error: loaded.error };
  const { analysisInputs } = loaded;
  const usedAttachmentFallback =
    explicitFileArgs.length === 0 && !explicitFileArg && requestedFileArgs.length > 0;
  const resolved = resolveFilePaths(
    analysisInputs ? [] : requestedFileArgs,
    { explicitFileArg, attachmentFileArgs, usedAttachmentFallback },
    grantCtx
  );
  if ("error" in resolved) return { error: resolved.error };
  const { filePaths, fileLabels, recoveredFromMissingExplicitPath } = resolved;
  const labelOf = (abs: string) => fileLabels.get(abs) ?? displayGrantedPath(abs, grantCtx);

  return {
    analysisInputs,
    filePaths,
    labelOf,
    explicitFileArg,
    usedAttachmentFallback,
    recoveredFromMissingExplicitPath,
    headerRow
  };
}
