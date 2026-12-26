/**
 * Which file a page's relative reference reaches: the one rule behind both the
 * asset server a rendered page loads from (`artifact-page.ts`) and the content
 * key of a picture drawn from it (`tools/artifact/design-content-key.ts`), so a key
 * covers exactly the files the page can load.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { isServedCredentialPath } from "../workspace/workspace-static-server.js";

/** Files under `prefix` (a served folder name, e.g. `vendor/`) are read from the first of `dirs` that has them. */
export interface ArtifactMount {
  prefix: string;
  dirs: readonly string[];
}

/** `rel` as a file inside `dir`, realpath-confined to it; null when absent, outside or a credential file. */
function fileInside(dir: string, rel: string): string | null {
  if (!existsSync(dir)) return null;
  const root = realpathSync(dir);
  const candidate = path.resolve(root, rel);
  if (!existsSync(candidate) || isServedCredentialPath(rel)) return null;
  const real = realpathSync(candidate);
  const inside = path.relative(root, real);
  if (inside.startsWith("..") || path.isAbsolute(inside) || isServedCredentialPath(inside)) {
    return null;
  }
  if (!statSync(real).isFile()) return null;
  return real;
}

/**
 * The absolute file a served path (relative to the page, `/`-separated) names:
 * under a mount's prefix, the first mounted folder holding it; otherwise, and
 * when no mounted folder holds it, a sibling of `baseDir`. Null when nothing
 * inside the confining folder answers.
 */
export function resolveServedFile(
  served: string,
  baseDir: string,
  mounts: readonly ArtifactMount[] = []
): string | null {
  const rel = path.posix.normalize(served);
  if (rel.startsWith("..") || path.posix.isAbsolute(rel)) return null;
  for (const mount of mounts) {
    const prefix = mount.prefix.endsWith("/") ? mount.prefix : `${mount.prefix}/`;
    if (!rel.startsWith(prefix)) continue;
    for (const dir of mount.dirs) {
      const found = fileInside(dir, rel.slice(prefix.length));
      if (found) return found;
    }
  }
  return fileInside(baseDir, rel);
}
