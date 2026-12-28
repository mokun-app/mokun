/**
 * Tools of the active Xcode or Command Line Tools (clangd, sourcekit-lsp,
 * lldb-dap). macOS puts a stand-in for many of them into `/usr/bin` that is
 * always there: without developer tools, starting it opens an install dialog,
 * and with them it looks up the real program on every start. So the real
 * program is resolved here and the stand-in is never run.
 */

import { realpathSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

const SYSTEM_BIN_DIR = "/usr/bin";
/** `xcode-select` keeps the chosen developer folder as this link. */
const SELECTED_DEVELOPER_DIR = "/var/db/xcode_select_link";
const DEFAULT_DEVELOPER_DIRS = [
  "/Applications/Xcode.app/Contents/Developer",
  "/Library/Developer/CommandLineTools"
];
/** Where a developer folder keeps its programs; the toolchain first, as `xcrun` does. */
const TOOL_DIRS = [
  path.join("Toolchains", "XcodeDefault.xctoolchain", "usr", "bin"),
  path.join("usr", "bin")
];

export interface AppleToolProbe {
  platform: NodeJS.Platform;
  developerDir: string | undefined;
  isExecutable: (filePath: string) => boolean;
  /** Identity of a file (device and inode), null when it does not exist. */
  fileIdentity: (filePath: string) => string | null;
  realPath: (filePath: string) => string | null;
}

export function defaultAppleToolProbe(isExecutable: (filePath: string) => boolean): AppleToolProbe {
  return {
    platform: process.platform,
    developerDir: process.env.DEVELOPER_DIR,
    isExecutable,
    fileIdentity: (filePath) => {
      const stats = statSync(filePath, { throwIfNoEntry: false });
      return stats ? `${stats.dev}:${stats.ino}` : null;
    },
    realPath: (filePath) => {
      try {
        return realpathSync(filePath);
      } catch (error) {
        noteSuppressedError("apple-developer-tools.realPath", error, "probe");
        return null;
      }
    }
  };
}

/** Every stand-in is one hard-linked file, and `/usr/bin/git` is always one of them. */
export function isAppleToolStandIn(filePath: string, probe: AppleToolProbe): boolean {
  if (probe.platform !== "darwin" || path.dirname(filePath) !== SYSTEM_BIN_DIR) return false;
  const standIn = probe.fileIdentity(path.join(SYSTEM_BIN_DIR, "git"));
  return standIn !== null && probe.fileIdentity(filePath) === standIn;
}

/** The program `name` of the active developer tools, or null when there is none. */
export function findAppleDeveloperTool(name: string, probe: AppleToolProbe): string | null {
  if (probe.platform !== "darwin") return null;
  const selected = probe.realPath(SELECTED_DEVELOPER_DIR);
  const developerDirs = [
    ...(probe.developerDir ? [probe.developerDir] : []),
    ...(selected ? [selected] : []),
    ...DEFAULT_DEVELOPER_DIRS
  ];
  for (const developerDir of developerDirs) {
    for (const toolDir of TOOL_DIRS) {
      const candidate = path.join(developerDir, toolDir, name);
      if (probe.isExecutable(candidate)) return candidate;
    }
  }
  return null;
}
