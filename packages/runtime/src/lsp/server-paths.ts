import { realpathSync } from "node:fs";
import path from "node:path";

import { getManagedLspDir } from "../diagnostics/lsp-managed-dir.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Host paths a sandboxed language server reads but never writes: Mokun's
 * managed install prefix and the install tree of the resolved binary (a
 * symlink in `bin/` points into `lib/node_modules` or a toolchain directory).
 */
export function serverReadOnlyPaths(commandPath: string): string[] {
  const paths = new Set<string>([getManagedLspDir(), path.dirname(commandPath)]);
  try {
    paths.add(path.dirname(realpathSync(commandPath)));
  } catch (error) {
    noteSuppressedError("lsp.serverReadOnlyPaths", error, "probe");
  }
  return [...paths];
}
