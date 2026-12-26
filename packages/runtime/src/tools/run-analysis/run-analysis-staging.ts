/**
 * run_analysis staging: move what the sandbox staged (plots, data files) into the declared workspace destinations.
 */

import { readdir, rm } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  DATA_EXTENSIONS,
  PLOT_EXTENSIONS,
  finalizeDataFiles,
  finalizePlots,
  type PlotFinalizeResult
} from "./run-analysis-plots.js";
import type { RunAnalysisOptions } from "./run-analysis-types.js";
import { validateSandbox } from "../../workspace/guards.js";

/** Remove what a staging dir still holds (unsupported leftovers) — the dir itself stays. */
export async function emptyDir(dir: string): Promise<void> {
  for (const entry of await readdir(dir).catch((error: unknown) => {
    noteSuppressedError("run-analysis-staging.emptyDir", error, "probe");
    return [] as string[];
  })) {
    await rm(path.join(dir, entry), { recursive: true, force: true });
  }
}

export interface StagedOutputs {
  finalizedPlots: PlotFinalizeResult["plots"];
  finalizedData: Array<{ path: string; bytes: number }>;
  plotDropped: PlotFinalizeResult["dropped"];
}

export const emptyStaged: StagedOutputs = {
  finalizedPlots: [],
  finalizedData: [],
  plotDropped: []
};

/**
 * The host copies into these folders unsandboxed, so a link planted at
 * `artifacts/charts` or `artifacts/data` must not carry the copy out of the
 * workspace: the destination is checked on its resolved identity first.
 */
function destinationConfinement(destAbs: string, workspace: string | undefined): string | null {
  if (!workspace) return null;
  try {
    validateSandbox(workspace, destAbs);
    return null;
  } catch (error) {
    noteSuppressedError("run-analysis-staging.stagingDestination", error, "probe");
    return "destination folder resolves outside the workspace";
  }
}

async function dropStaged(
  stageDir: string,
  extensions: ReadonlySet<string>,
  reason: string
): Promise<PlotFinalizeResult["dropped"]> {
  const names = await readdir(stageDir).catch((error: unknown) => {
    noteSuppressedError("run-analysis-staging.dropStaged", error, "probe");
    return [] as string[];
  });
  return names
    .filter((fileName) => extensions.has(path.extname(fileName).toLowerCase()))
    .map((fileName) => ({ fileName, reason }));
}

/**
 * Plot finalize: move staged matplotlib figures into the declared workspace
 * destination. The sandbox staged them; the host owns the checkpoint and
 * the move — the model never names deliverable paths.
 */
export async function finalizeStaged(
  stageDir: string,
  plotDir: string | null,
  options: RunAnalysisOptions
): Promise<StagedOutputs> {
  let finalizedPlots: StagedOutputs["finalizedPlots"] = [];
  let plotDropped: StagedOutputs["plotDropped"] = [];
  let finalizedData: StagedOutputs["finalizedData"] = [];
  const plotsRefusal = options.plotsDirAbs
    ? destinationConfinement(options.plotsDirAbs, options.workspace)
    : null;
  const dataRefusal = options.dataDirAbs
    ? destinationConfinement(options.dataDirAbs, options.workspace)
    : null;
  if (options.plotsDirAbs && plotsRefusal) {
    plotDropped = await dropStaged(stageDir, PLOT_EXTENSIONS, plotsRefusal);
  } else if (options.plotsDirAbs) {
    const finalize = await finalizePlots(stageDir, options.plotsDirAbs, {
      checkpointBeforeWrite: (fileName) => options.beforePlotWrite?.(fileName)
    });
    finalizedPlots = finalize.plots.map((plot) => ({
      ...plot,
      path: path.posix.join(
        (options.plotsDirRel ?? "artifacts/charts").split(path.sep).join("/"),
        plot.fileName
      )
    }));
    plotDropped = finalize.dropped;
  }
  if (options.dataDirAbs && dataRefusal) {
    plotDropped = [...plotDropped, ...(await dropStaged(stageDir, DATA_EXTENSIONS, dataRefusal))];
  } else if (options.dataDirAbs) {
    const data = await finalizeDataFiles(stageDir, options.dataDirAbs, {
      checkpointBeforeWrite: (fileName) => options.beforeDataWrite?.(fileName)
    });
    const dataRel = (options.dataDirRel ?? "artifacts/data").split(path.sep).join("/");
    finalizedData = data.files.map((file) => ({
      path: path.posix.join(dataRel, file.fileName),
      bytes: file.bytes
    }));
    plotDropped = [...plotDropped, ...data.dropped];
  }
  if (plotDir) await rm(plotDir, { recursive: true, force: true });
  else await emptyDir(stageDir);
  return { finalizedPlots, finalizedData, plotDropped };
}
