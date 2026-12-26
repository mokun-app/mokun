// Records which files of a staged runtime its CLI loads before it can start,
// into `startup-files.txt` beside it. The desktop shell reads that list in
// parallel when it spawns the runtime (`src-tauri/src/startup_warm.rs`): an
// on-access scanner checks every file on its first open after an install, an
// update, a reboot or a signature update, and Node opens its ~3,400 modules one
// after another, which put about 40 s of serial scans in front of a cold start.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const STARTUP_FILES_NAME = "startup-files.txt";

const PRELOAD = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "startup-files-preload.mjs"
);

/**
 * Runs `<runtimeDir>/host-dist/bin.js --version` with the staged Node and a
 * load hook; its static import graph is what every start loads first. The
 * process runs in a throw-away home so it touches no user data. Returns the
 * recorded files.
 */
export function recordStartupFiles({ runtimeDir, nodeExecutable, entry = "host-dist/bin.js" }) {
  const out = path.join(runtimeDir, STARTUP_FILES_NAME);
  const home = mkdtempSync(path.join(os.tmpdir(), "mokun-startup-files-"));
  try {
    execFileSync(
      nodeExecutable,
      ["--import", pathToFileURL(PRELOAD).href, path.join(runtimeDir, entry), "--version"],
      {
        cwd: runtimeDir,
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env,
          HOME: home,
          USERPROFILE: home,
          APPDATA: home,
          LOCALAPPDATA: home,
          XDG_CONFIG_HOME: home,
          MOKUN_BUNDLE_ROOT: runtimeDir,
          STARTUP_FILES_ROOT: runtimeDir,
          STARTUP_FILES_OUT: out
        }
      }
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  if (!existsSync(out)) throw new Error(`${STARTUP_FILES_NAME} was not written`);
  return readFileSync(out, "utf8").split("\n").filter(Boolean);
}

// `node scripts/record-startup-files.mjs <runtimeDir> <node>` (the macOS bundle, `bundle-runtime.sh`).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [runtimeDir, nodeExecutable] = process.argv.slice(2);
  if (!runtimeDir || !nodeExecutable) {
    console.error("usage: record-startup-files.mjs <runtimeDir> <node>");
    process.exit(1);
  }
  const files = recordStartupFiles({
    runtimeDir: path.resolve(runtimeDir),
    nodeExecutable: path.resolve(nodeExecutable)
  });
  console.log(`  ${files.length} startup files recorded in ${STARTUP_FILES_NAME}`);
}
