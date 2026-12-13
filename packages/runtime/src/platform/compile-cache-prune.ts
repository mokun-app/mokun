import fs from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** What Node names a per-build cache folder inside `NODE_COMPILE_CACHE`: `<process.version>-<arch>-<hash>-<uid>`. */
const NODE_BUILD_DIR = /^v\d+\.\d+\.\d+-/;

/**
 * The host points `NODE_COMPILE_CACHE` at a folder inside its config directory
 * and Node adds one sub-folder per Node build; a shipped Node upgrade would
 * leave the previous build's bytecode there for good. Removes the direct child
 * folders that carry the shape of another Node version's folder. Anything else
 * in the folder (other names, files, symlinks) is left alone and a link is
 * never followed. A cache outside `ownerDir` belongs to the user's own shell
 * setup and is not touched. Best effort: resolves without throwing.
 */
export async function pruneStaleCompileCaches(
  ownerDir: string,
  cacheRoot: string | undefined = process.env.NODE_COMPILE_CACHE,
  currentVersion: string = process.version
): Promise<void> {
  if (!cacheRoot) return;
  const inside = path.relative(path.resolve(ownerDir), path.resolve(cacheRoot));
  if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return;
  try {
    const entries = await fs.readdir(cacheRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (!NODE_BUILD_DIR.test(entry.name) || entry.name.startsWith(`${currentVersion}-`)) continue;
      await fs
        .rm(path.join(cacheRoot, entry.name), { recursive: true, force: true })
        .catch((error: unknown) =>
          noteSuppressedError("compile-cache-prune", error, "best-effort")
        );
    }
  } catch (error) {
    noteSuppressedError("compile-cache-prune", error, "best-effort");
  }
}
