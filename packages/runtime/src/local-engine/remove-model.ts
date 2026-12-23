/** Deletes a model from Mokun's own folder; files of other apps are never touched. */

import { readdir, rm, rmdir } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { InstalledModel } from "./model-store.js";

/** Removes folders that became empty, from `dir` up to but not including `root`. */
export async function removeEmpty(dir: string, root: string): Promise<void> {
  for (let at = dir; at.startsWith(root + path.sep); at = path.dirname(at)) {
    try {
      if ((await readdir(at)).length > 0) return;
      await rmdir(at);
    } catch (error) {
      noteSuppressedError("remove-model.folder", error, "best-effort");
      return;
    }
  }
}

/** `siblings`: the other installed versions of the same repository, which share its side files. */
export async function removeModel(
  model: InstalledModel,
  siblings: readonly InstalledModel[]
): Promise<void> {
  if (model.root.kind !== "own")
    throw new Error("Only models in Mokun's own folder can be removed");
  const files = model.version.files.map((file) => path.join(model.dir, file.path));
  if (model.projector && siblings.length === 0) files.push(model.projector.file);
  await Promise.all(files.map((file) => rm(file, { force: true })));
  const folders = new Set(files.map((file) => path.dirname(file)));
  for (const dir of folders) await removeEmpty(dir, path.normalize(model.root.dir));
}
