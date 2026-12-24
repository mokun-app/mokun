/**
 * Output finalize plane for run_analysis — turns what the sandbox staged into
 * OUT_DIR into workspace files: images under artifacts/charts/, data files
 * (csv, json, …) under artifacts/data/ where deliverables bind them (`from`).
 *
 * The sandbox may write ONLY into the host-owned staging dir (audit hook +
 * read-only OS sandbox). After the run the host owns every further step:
 * extension allowlist, size/count caps, collision-free slugs, checkpoint, and
 * the move into the workspace. The program never writes the workspace itself.
 */

import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

import { unicodeSlug } from "../../utils/text-segmentation.js";
export const PLOT_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".svg", ".pdf", ".webp"]);
export const MAX_PLOTS_PER_RUN = 6; // @provenance cap
export const MAX_PLOT_BYTES = 20 * 1024 * 1024; // @provenance cap
export const DATA_EXTENSIONS = new Set([
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".ndjson",
  ".txt",
  ".md",
  ".yaml",
  ".yml",
  ".xml"
]);
export const MAX_DATA_FILES_PER_RUN = 20; // @provenance cap
export const MAX_DATA_FILE_BYTES = 256 * 1024 * 1024; // @provenance cap

export interface StagedPlot {
  stagedPath: string;
  /** Sanitized deliverable filename (no path parts, slug-cased, unique). */
  fileName: string;
  bytes: number;
}

export interface PlotFinalizeResult {
  plots: Array<{ path: string; fileName: string; bytes: number; format: string }>;
  dropped: Array<{ fileName: string; reason: string }>;
}

const PLOT_EXT_BY_SUFFIX: Record<string, string> = {
  ".png": "png",
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".svg": "svg",
  ".pdf": "pdf",
  ".webp": "webp"
};

/** Pure: sanitize a staged filename to a safe deliverable name. */
export function slugPlotFileName(raw: string, taken: Set<string>): string {
  const ext = path.extname(raw).toLowerCase();
  const base = unicodeSlug(path.basename(raw, path.extname(raw)), "plot", 48);
  let candidate = `${base}${ext}`;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${base}-${n}${ext}`;
    n += 1;
  }
  return candidate;
}

/** Pure: filter staged files into plots vs. dropped (extension/size/count caps). */
export function selectPlots(
  entries: Array<{ name: string; size: number }>,
  limits: { maxCount: number; maxBytes: number } = {
    maxCount: MAX_PLOTS_PER_RUN,
    maxBytes: MAX_PLOT_BYTES
  }
): { kept: StagedPlot[]; dropped: Array<{ fileName: string; reason: string }> } {
  const kept: StagedPlot[] = [];
  const dropped: Array<{ fileName: string; reason: string }> = [];
  const taken = new Set<string>();
  for (const entry of entries) {
    const ext = path.extname(entry.name).toLowerCase();
    if (DATA_EXTENSIONS.has(ext)) continue; // a data file — finalizeDataFiles owns it
    if (!PLOT_EXTENSIONS.has(ext)) {
      dropped.push({ fileName: entry.name, reason: `unsupported plot format ${ext || "(none)"}` });
      continue;
    }
    if (entry.size > limits.maxBytes) {
      dropped.push({
        fileName: entry.name,
        reason: `${entry.size} bytes exceeds the ${limits.maxBytes}-byte plot limit`
      });
      continue;
    }
    if (kept.length >= limits.maxCount) {
      dropped.push({ fileName: entry.name, reason: `plot cap ${limits.maxCount} per run` });
      continue;
    }
    kept.push({
      stagedPath: entry.name,
      fileName: slugPlotFileName(entry.name, taken),
      bytes: entry.size
    });
    taken.add(kept[kept.length - 1]!.fileName);
  }
  return { kept, dropped };
}

/**
 * Finalize: read the staging dir, select plots, move them into destAbs (the
 * caller resolves the workspace/chat-scoped absolute destination and
 * checkpoints via `io`), and clean the staging dir. Returned `path` entries
 * are just the file name — the caller joins its display-relative dir.
 */
export async function finalizePlots(
  plotDir: string,
  destAbs: string,
  io: {
    checkpointBeforeWrite: (relativePath: string) => void;
  }
): Promise<PlotFinalizeResult> {
  const staged: Array<{ name: string; size: number }> = [];
  try {
    const dirents = await readdir(plotDir, { withFileTypes: true });
    for (const dirent of dirents) {
      if (!dirent.isFile()) continue;
      const info = await stat(path.join(plotDir, dirent.name));
      staged.push({ name: dirent.name, size: info.size });
    }
  } catch {
    return { plots: [], dropped: [] };
  }
  staged.sort((a, b) => a.name.localeCompare(b.name));

  const { kept, dropped } = selectPlots(staged);
  const plots: PlotFinalizeResult["plots"] = [];
  if (kept.length > 0) {
    await mkdir(destAbs, { recursive: true });
    for (const plot of kept) {
      const stagedAbs = path.join(plotDir, plot.stagedPath);
      io.checkpointBeforeWrite(plot.fileName);
      const target = path.join(destAbs, plot.fileName);
      // Copy then drop the staged file: cheap on the same volume and safe
      // across volumes (staging lives in the OS tmp dir).
      try {
        await cp(stagedAbs, target);
        await rm(stagedAbs, { force: true });
      } catch {
        dropped.push({ fileName: plot.stagedPath, reason: "could not move staged plot" });
        continue;
      }
      plots.push({
        path: plot.fileName,
        fileName: plot.fileName,
        bytes: plot.bytes,
        format: PLOT_EXT_BY_SUFFIX[path.extname(plot.fileName).toLowerCase()] ?? "png"
      });
    }
  }
  return { plots, dropped };
}

/**
 * The data file the program wrote for `output_file`: the one saved under the
 * output's own (slugged) name, else the only one with its extension.
 */
export function dataFileForOutput<T extends { fileName: string }>(
  outputPath: string,
  saved: readonly T[]
): T | undefined {
  const ext = path.extname(outputPath).toLowerCase();
  const sameExt = saved.filter((file) => path.extname(file.fileName).toLowerCase() === ext);
  const own = slugPlotFileName(path.basename(outputPath), new Set());
  return (
    sameExt.find((file) => file.fileName === own) ?? (sameExt.length === 1 ? sameExt[0] : undefined)
  );
}

export interface DataFinalizeResult {
  files: Array<{ fileName: string; bytes: number }>;
  dropped: Array<{ fileName: string; reason: string }>;
}

/**
 * Move the data files staged in `outDir` into `destAbs` (checkpointed). Same
 * slugs as plots; a re-run with the same name replaces the file, so
 * deliverables bound to it read the new rows.
 */
export async function finalizeDataFiles(
  outDir: string,
  destAbs: string,
  io: { checkpointBeforeWrite: (fileName: string) => void }
): Promise<DataFinalizeResult> {
  const files: DataFinalizeResult["files"] = [];
  const dropped: DataFinalizeResult["dropped"] = [];
  let entries: Array<{ name: string; size: number }> = [];
  try {
    for (const dirent of await readdir(outDir, { withFileTypes: true })) {
      if (!dirent.isFile() || !DATA_EXTENSIONS.has(path.extname(dirent.name).toLowerCase()))
        continue;
      entries.push({ name: dirent.name, size: (await stat(path.join(outDir, dirent.name))).size });
    }
  } catch {
    return { files, dropped };
  }
  entries = entries.sort((a, b) => a.name.localeCompare(b.name));
  const taken = new Set<string>();
  for (const entry of entries) {
    if (entry.size > MAX_DATA_FILE_BYTES) {
      dropped.push({
        fileName: entry.name,
        reason: `${entry.size} bytes exceeds the ${MAX_DATA_FILE_BYTES}-byte data file limit`
      });
      continue;
    }
    if (files.length >= MAX_DATA_FILES_PER_RUN) {
      dropped.push({
        fileName: entry.name,
        reason: `data file cap ${MAX_DATA_FILES_PER_RUN} per run`
      });
      continue;
    }
    const fileName = slugPlotFileName(entry.name, taken);
    taken.add(fileName);
    try {
      await mkdir(destAbs, { recursive: true });
      io.checkpointBeforeWrite(fileName);
      await cp(path.join(outDir, entry.name), path.join(destAbs, fileName));
      await rm(path.join(outDir, entry.name), { force: true });
      files.push({ fileName, bytes: entry.size });
    } catch {
      dropped.push({ fileName: entry.name, reason: "could not move staged data file" });
    }
  }
  return { files, dropped };
}
