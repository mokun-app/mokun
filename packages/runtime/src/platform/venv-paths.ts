/** Where a Python virtualenv keeps its executables, and which interpreter creates one, per OS. */

import path from "node:path";

/** `bin` on POSIX, `Scripts` on Windows. */
export function venvBinDir(venvRoot: string, platform: NodeJS.Platform = process.platform): string {
  return path.join(venvRoot, platform === "win32" ? "Scripts" : "bin");
}

/** The venv's `python`, `pip`, `pytest`, … (`.exe` on Windows). */
export function venvExecutable(
  venvRoot: string,
  name: string,
  platform: NodeJS.Platform = process.platform
): string {
  return path.join(venvBinDir(venvRoot, platform), platform === "win32" ? `${name}.exe` : name);
}

/** Interpreters that can create a venv, in the order to try them; the Windows launcher needs `-3`. */
export function venvCreators(
  platform: NodeJS.Platform = process.platform
): Array<{ command: string; args: string[] }> {
  return platform === "win32"
    ? [
        { command: "python", args: [] },
        { command: "py", args: ["-3"] }
      ]
    : [{ command: "python3", args: [] }];
}
