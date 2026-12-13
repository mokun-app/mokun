/**
 * Mokun's own language-server install prefix.
 *
 * Servers installed from the settings UI land here rather than in the user's
 * global npm tree. Two reasons, both structural:
 *
 *  - A macOS app launched from the Dock inherits launchd's PATH, not the login
 *    shell's, so a globally installed binary is invisible to the bundled
 *    runtime. A directory we own is found the same way in every launch context.
 *  - Uninstalling Mokun should not leave packages behind in the user's global
 *    prefix, and installing Mokun should not upgrade a server another tool
 *    depends on.
 *
 * The layout is a plain npm prefix, so `npm install --prefix <dir>` produces
 * `<dir>/lib/node_modules/...` and `<dir>/bin/<command>` with no extra glue.
 */

import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

/** `~/Library/Application Support/mokun/lsp` on macOS. */
export function getManagedLspDir(): string {
  return path.join(getGlobalConfigDirFromEnv(), "lsp");
}

/** Where `npm install --prefix` puts executables. */
export function getManagedLspBinDir(): string {
  return path.join(getManagedLspDir(), "bin");
}

/**
 * Managed copy of the `typescript` package. typescript-language-server needs a
 * TypeScript installation and looks for `node_modules/typescript/lib` in the
 * WORKSPACE first; a project without its own TypeScript (vanilla JS, a fresh
 * scaffold) has none, and the server exits. Pointing it at this copy as a
 * fallback is what makes the server usable on those projects.
 */
export function getManagedTypescriptLibDir(): string {
  return path.join(getManagedLspDir(), "lib", "node_modules", "typescript", "lib");
}
