/**
 * One owner for what a shipped dist leaves out.
 *
 * Tests compile into each package's dist because the repo typecheck shares the
 * build tsconfig; no product ships them. Callers: `stage-backend-bundle.mjs`
 * (import) and `bundle-runtime.sh` / `sync-to-xcode.sh`
 * (CLI: `node scripts/prune-dist-tests.mjs <dir>...`).
 */

import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_FILE = /\.test\.(?:js|js\.map|d\.ts|d\.ts\.map)$/;

function isPrunedFile(name) {
  return TEST_FILE.test(name) || name === ".tsbuildinfo";
}

/** Remove test outputs, snapshot dirs and tsbuildinfo under `dir`; returns the file count removed. */
export function pruneDistTests(dir) {
  if (!existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__snapshots__") {
        rmSync(abs, { recursive: true, force: true });
      } else {
        removed += pruneDistTests(abs);
      }
    } else if (isPrunedFile(entry.name)) {
      rmSync(abs, { force: true });
      removed += 1;
    }
  }
  return removed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error("usage: prune-dist-tests.mjs <dist-dir>...");
    process.exit(1);
  }
  for (const dir of dirs) {
    console.error(`[prune] ${dir}: removed ${pruneDistTests(dir)} files`);
  }
}
