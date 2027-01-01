/** `readNotebookPreview`: a Jupyter notebook's cells and outputs for the Canvas and the editor. */

import { readFile, stat } from "node:fs/promises";

import { notebookBlocks, type NotebookBlock } from "../tools/notebook/notebook-blocks.js";
import { parseNotebook } from "../tools/notebook/notebook-document.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { resolvePreviewTarget } from "./document-preview.js";

/** Bytes of a notebook file, its pictures included. @provenance cap */
const MAX_NOTEBOOK_BYTES = 64 * 1024 * 1024;

export interface NotebookPreviewResult {
  success: boolean;
  blocks?: NotebookBlock[];
  /** Pictures too large for one answer. */
  leftOut?: number;
  error?: string;
}

export async function readNotebookPreview(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[]
): Promise<NotebookPreviewResult> {
  const resolved = resolvePreviewTarget(workspaceRoot, requested, roots);
  if (!resolved.ok) return { success: false, error: resolved.error };
  try {
    if ((await stat(resolved.target)).size > MAX_NOTEBOOK_BYTES) {
      return { success: false, error: "This notebook is too large to show here." };
    }
    const parsed = parseNotebook(await readFile(resolved.target, "utf8"));
    if (!parsed.ok) return { success: false, error: parsed.error };
    return { success: true, ...notebookBlocks(parsed.notebook) };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
