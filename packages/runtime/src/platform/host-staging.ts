import { mkdirSync, mkdtempSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import path from "node:path";

import { mokunConfigDir } from "../tools/document/config-dir.js";

/**
 * Directory root for data the host stages, validates and then applies (import
 * bundles, skill packages, backups, extracted packs). It lives in Mokun's config
 * dir, which the shell sandbox may not write: the OS temp dir is sandbox-writable
 * on macOS (TMPDIR) and Windows, so a still-running sandboxed task could swap a
 * staged file between validation and use there.
 */
export function hostStagingRoot(): string {
  const dir = path.join(mokunConfigDir(), "staging");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** A fresh private directory for host staging; the caller removes it after use. */
export function makeHostStagingDirSync(prefix: string): string {
  return mkdtempSync(path.join(hostStagingRoot(), prefix));
}

export async function makeHostStagingDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(hostStagingRoot(), prefix));
}
