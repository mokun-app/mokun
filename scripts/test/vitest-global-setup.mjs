// Vitest globalSetup: backstop for temp files the `@mokun/core/test-support`
// helper does not own (production code under test, subprocesses, stray
// os.tmpdir() writes). Points TMPDIR/TEMP/TMP at a per-run dir before any
// worker spawns — workers and their child processes inherit it — and removes
// the whole dir at teardown. Run dirs of runs that died before teardown
// (Ctrl-C, crash) are swept on the next start once their pid is gone.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const RUN_DIR_PREFIX = "mokun-vitest-run-";
const TEMP_ENV_KEYS = ["TMPDIR", "TEMP", "TMP"];
// `os.homedir()` reads HOME / USERPROFILE: every `~/.claude/...`, `~/.mokun`
// and plugin-discovery lookup in code under test resolves under the run dir.
const HOME_ENV_KEYS = ["HOME", "USERPROFILE"];
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export function sweepAbandonedRunDirs(baseDir) {
  let names;
  try {
    names = readdirSync(baseDir);
  } catch (error) {
    console.warn(`[vitest-global-setup] cannot list ${baseDir}: ${error}`);
    return;
  }
  for (const name of names) {
    if (!name.startsWith(RUN_DIR_PREFIX)) continue;
    const pid = Number.parseInt(name.slice(RUN_DIR_PREFIX.length), 10);
    if (!Number.isInteger(pid) || isProcessAlive(pid)) continue;
    rmSync(path.join(baseDir, name), RM_OPTIONS);
  }
}

/**
 * Playwright's own browser cache, as it resolves it from the real home
 * (`registry/index.ts` defaults). Resolved before HOME moves to the run dir,
 * or every Chromium test would look for its browser under the empty home.
 */
export function playwrightBrowsersPath(env = process.env, platform = process.platform) {
  if (env.PLAYWRIGHT_BROWSERS_PATH) return env.PLAYWRIGHT_BROWSERS_PATH;
  const home = os.homedir();
  if (platform === "darwin") return path.join(home, "Library", "Caches", "ms-playwright");
  if (platform === "win32") {
    return path.join(env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "ms-playwright");
  }
  return path.join(env.XDG_CACHE_HOME ?? path.join(home, ".cache"), "ms-playwright");
}

export default function setup() {
  const browsersPath = playwrightBrowsersPath();
  const previousBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (existsSync(browsersPath)) process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath;
  const baseDir = os.tmpdir();
  sweepAbandonedRunDirs(baseDir);
  const runDir = mkdtempSync(path.join(baseDir, `${RUN_DIR_PREFIX}${process.pid}-`));
  const previous = TEMP_ENV_KEYS.map((key) => [key, process.env[key]]);
  for (const key of TEMP_ENV_KEYS) process.env[key] = runDir;
  const homeDir = path.join(runDir, "home");
  mkdirSync(homeDir);
  const previousHome = HOME_ENV_KEYS.map((key) => [key, process.env[key]]);
  for (const key of HOME_ENV_KEYS) process.env[key] = homeDir;
  // Tests never touch the user's Keychain / Secret Service: the runtime's OS
  // secret store (`utils/os-secret-store.ts`) falls back to its file.
  const previousSecretStore = process.env.MOKUN_SECRET_STORE;
  process.env.MOKUN_SECRET_STORE = "file";

  return () => {
    if (previousBrowsersPath === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = previousBrowsersPath;
    if (previousSecretStore === undefined) delete process.env.MOKUN_SECRET_STORE;
    else process.env.MOKUN_SECRET_STORE = previousSecretStore;
    for (const [key, value] of [...previous, ...previousHome]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(runDir, RM_OPTIONS);
  };
}
