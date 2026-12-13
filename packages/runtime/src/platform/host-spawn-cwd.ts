import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { mokunConfigDir } from "../tools/document/config-dir.js";

/**
 * Working directory for host-side helper spawns (python, npm, ast-grep) that
 * must never read project config or shadow modules from the workspace: the
 * headless CLI runs with the workspace as `process.cwd()`, so an inherited cwd
 * would make those spawns load workspace files. It lives in Mokun's config dir,
 * which the shell sandbox may not write (TMPDIR is sandbox-writable, so a
 * planted `.npmrc` or `sgconfig.yml` there would apply again).
 */
export function hostSpawnCwd(): string {
  const dir = path.join(mokunConfigDir(), "host-cwd");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** An ast-grep root config with no custom languages, so no workspace `sgconfig.yml` applies. */
export function emptyAstGrepConfig(): string {
  const file = path.join(hostSpawnCwd(), "sgconfig.yml");
  writeFileSync(file, "ruleDirs: []\n", { mode: 0o600 });
  return file;
}
