import { realpathSync } from "node:fs";
import path from "node:path";

/** Resolve a path to its canonical form (handles case differences on macOS). */
export function canonicalizePath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
