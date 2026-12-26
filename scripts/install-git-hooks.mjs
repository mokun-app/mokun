#!/usr/bin/env node
/**
 * Points this clone at the tracked hooks in `.githooks` (`npm install` runs it
 * as `prepare`). Outside a git checkout there is nothing to point, so it
 * leaves quietly.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inside = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" });
if (inside.status === 0 && path.resolve(inside.stdout.trim()) === root) {
  spawnSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root, stdio: "inherit" });
}
