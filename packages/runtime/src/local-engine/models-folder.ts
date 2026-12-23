/** Where new models go, and how much room is there. */

import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";
import type { LocalLibraryView } from "./local-library-types.js";
import { ownModelsDir } from "./model-roots.js";

export async function modelsFolder(
  settings: LocalEngineSettings | undefined
): Promise<Omit<LocalLibraryView["folder"], "usedBytes">> {
  const dir = ownModelsDir(settings);
  const chosen = Boolean(settings?.modelsDir?.trim());
  const connected = !chosen || existsSync(dir);
  let existing = path.resolve(dir);
  while (!existsSync(existing) && path.dirname(existing) !== existing) {
    existing = path.dirname(existing);
  }
  let freeBytes = 0;
  try {
    const { bavail, bsize } = await statfs(existing);
    freeBytes = connected ? bavail * bsize : 0;
  } catch (error) {
    noteSuppressedError("models-folder.free", error, "best-effort");
  }
  return { path: dir, chosen, connected, freeBytes };
}
