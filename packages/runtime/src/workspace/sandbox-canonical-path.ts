/** The canonical form of a path as the sandbox adapters match it. */

import { realpathSync } from "node:fs";

import path from "node:path";

/**
 * Canonical absolute path — Seatbelt matches resolved paths, not symlinks. A
 * path that does not exist yet keeps its missing tail below the canonical form
 * of its deepest existing ancestor, so a rule for a file the runtime creates
 * later (`/tmp` and `/var` are symlinks) still matches.
 */
export function canonicalizeSandboxPath(rawPath: string): string {
  const resolved = path.resolve(rawPath);
  const missing: string[] = [];
  for (let current = resolved; ; current = path.dirname(current)) {
    try {
      return path.join(realpathSync(current), ...missing);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return resolved;
      missing.unshift(path.basename(current));
    }
  }
}
