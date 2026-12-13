#!/usr/bin/env node
/**
 * Entry point onto `packages/runtime/src/replay/run-kv-cache-truth.ts`, the one
 * implementation of the SQL and the prompt-family classifier.
 *
 *   node scripts/kv-cache-truth.mjs <session.db> [sinceEpochMs] [untilEpochMs]
 *   npm run kv:truth -- <session.db> [sinceEpochMs] [untilEpochMs]
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(repoRoot, "packages/runtime/src/replay/run-kv-cache-truth.ts");

const result = spawnSync(process.execPath, ["--import", "tsx", entry, ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: repoRoot
});
process.exit(result.status ?? 1);
