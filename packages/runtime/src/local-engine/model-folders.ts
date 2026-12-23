/** The folders Mokun looks for models in, as the clients list them. */

import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";
import type { LocalModelFolder } from "./local-library-types.js";
import { holdsHome } from "./model-layout.js";
import { ownModelsDir } from "./model-roots.js";
import type { InstalledModel } from "./model-store.js";

/** The folder holds everything of the user, not models. */
export class FolderTooWide extends Error {
  readonly code = "too-wide";
}

/** The path as it is kept in the settings. */
export function checkedFolder(dir: string): string {
  if (!path.isAbsolute(dir)) throw new Error("A models folder needs its whole path");
  const folder = path.resolve(dir);
  if (holdsHome(folder)) throw new FolderTooWide("The folder holds the user's home");
  return folder;
}

async function freeBytes(dir: string): Promise<number> {
  let existing = path.resolve(dir);
  while (!existsSync(existing) && path.dirname(existing) !== existing) {
    existing = path.dirname(existing);
  }
  try {
    const { bavail, bsize } = await statfs(existing);
    return bavail * bsize;
  } catch (error) {
    noteSuppressedError("model-folders.free", error, "best-effort");
    return 0;
  }
}

/** The standard folder, then those of the user in the order they were added. */
export function modelFolders(
  settings: LocalEngineSettings | undefined,
  models: readonly InstalledModel[]
): Promise<LocalModelFolder[]> {
  const standardDir = ownModelsDir({});
  const target = ownModelsDir(settings);
  const dirs = new Set([standardDir, ...(settings?.moreModelDirs ?? []), target]);
  return Promise.all(
    [...dirs].map(async (dir): Promise<LocalModelFolder> => {
      const standard = dir === standardDir;
      // Mokun makes its own folder with the first download.
      const connected = standard || existsSync(dir);
      return {
        path: dir,
        standard,
        downloads: dir === target,
        connected,
        freeBytes: connected ? await freeBytes(dir) : 0,
        models: models.filter(({ root }) => root.dir === dir).length
      };
    })
  );
}
