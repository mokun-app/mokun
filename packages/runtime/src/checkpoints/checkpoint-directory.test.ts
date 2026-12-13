import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import { MAX_SNAPSHOT_BYTES, MAX_TREE_SNAPSHOT_ENTRIES } from "./checkpoint-preimage.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];
function tmpRoot(): string {
  const root = makeTempDirSync("mokun-checkpoint-dir-");
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function seedTree(root: string): void {
  mkdirSync(path.join(root, "src", "nested", "empty"), { recursive: true });
  writeFileSync(path.join(root, "src", "a.ts"), "a0");
  writeFileSync(path.join(root, "src", "nested", "b.ts"), "b0");
  symlinkSync("a.ts", path.join(root, "src", "link.ts"));
}

function expectTreeRestored(root: string): void {
  expect(readFileSync(path.join(root, "src", "a.ts"), "utf8")).toBe("a0");
  expect(readFileSync(path.join(root, "src", "nested", "b.ts"), "utf8")).toBe("b0");
  expect(lstatSync(path.join(root, "src", "nested", "empty")).isDirectory()).toBe(true);
  expect(lstatSync(path.join(root, "src", "link.ts")).isSymbolicLink()).toBe(true);
  expect(readlinkSync(path.join(root, "src", "link.ts"))).toBe("a.ts");
}

describe("CheckpointManager — directory subjects", () => {
  it("snapshots a directory tree so a recursive delete is undoable", () => {
    const root = tmpRoot();
    seedTree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("delete src");

    expect(manager.recordBeforeWrite("src", { requireRestorable: true }).status).toBe("captured");
    rmSync(path.join(root, "src"), { recursive: true, force: true });

    const result = manager.rewindLast();
    expect(result?.errors).toEqual([]);
    expectTreeRestored(root);
  });

  it("undoes a directory move: destination tree removed, source tree restored", () => {
    const root = tmpRoot();
    seedTree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("move src");

    expect(manager.recordBeforeWrite("src").status).toBe("captured");
    expect(manager.recordBeforeWrite("lib").status).toBe("captured");
    renameSync(path.join(root, "src"), path.join(root, "lib"));

    const result = manager.rewindLast();
    expect(result?.errors).toEqual([]);
    expect(existsSync(path.join(root, "lib"))).toBe(false);
    expectTreeRestored(root);
  });

  it("model revert of a deleted directory restores the tree via the last transaction", () => {
    const root = tmpRoot();
    seedTree(root);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("delete src");
    manager.recordBeforeWrite("src", { requireRestorable: true });
    rmSync(path.join(root, "src"), { recursive: true, force: true });
    manager.recordAfterWriteBatch(["src"]);

    const result = manager.revertCurrentTransaction({
      runId,
      lastTransaction: true,
      cause: "oops"
    });
    expect(result.success).toBe(true);
    expectTreeRestored(root);
  });

  it("model revert refuses a moved tree the user edited afterwards", () => {
    const root = tmpRoot();
    seedTree(root);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("move src");
    manager.recordBeforeWrite("src");
    manager.recordBeforeWrite("lib");
    renameSync(path.join(root, "src"), path.join(root, "lib"));
    manager.recordAfterWriteBatch(["src", "lib"]);
    writeFileSync(path.join(root, "lib", "user-edit.ts"), "mine");

    const result = manager.revertCurrentTransaction({
      runId,
      lastTransaction: true,
      cause: "undo"
    });
    expect(result.success).toBe(false);
    expect(readFileSync(path.join(root, "lib", "user-edit.ts"), "utf8")).toBe("mine");
  });
});

describe("CheckpointManager — coverage verdicts", () => {
  it("fails closed for a file over the snapshot cap and records nothing when required", () => {
    const root = tmpRoot();
    // Sparse: over the copy cap without writing the bytes.
    writeFileSync(path.join(root, "big.bin"), "");
    truncateSync(path.join(root, "big.bin"), MAX_SNAPSHOT_BYTES + 1);
    const manager = new CheckpointManager(root);
    manager.beginRun("big");

    const strict = manager.recordBeforeWrite("big.bin", { requireRestorable: true });
    expect(strict.status).toBe("failed");
    expect(strict.reason).toMatch(/snapshot cap/);
    expect(manager.listRuns()).toEqual([]);

    // Legacy writers that proceed anyway still get an honest unrestorable listing.
    expect(manager.recordBeforeWrite("big.bin").status).toBe("failed");
    const [run] = manager.listRuns();
    expect(manager.listRunFiles(run!.runId)).toEqual([
      { relPath: "big.bin", existed: true, restorable: false }
    ]);
  });

  it("fails closed for a tree over the entry budget", () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, "many"));
    for (let i = 0; i <= MAX_TREE_SNAPSHOT_ENTRIES; i++) {
      writeFileSync(path.join(root, "many", `f${i}.txt`), "x");
    }
    const manager = new CheckpointManager(root);
    manager.beginRun("many");
    const coverage = manager.recordBeforeWrite("many", { requireRestorable: true });
    expect(coverage.status).toBe("failed");
    expect(manager.listRuns()).toEqual([]);
  });

  it("refuses targets that contain the checkpoint store", () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, ".mokun"), { recursive: true });
    const manager = new CheckpointManager(root);
    manager.beginRun("wipe");
    expect(manager.recordBeforeWrite(".").status).toBe("failed");
    expect(manager.recordBeforeWrite(".mokun").status).toBe("failed");
  });

  it("reports paths outside the workspace as untracked, never captured", () => {
    const root = tmpRoot();
    const manager = new CheckpointManager(root);
    manager.beginRun("outside");
    expect(manager.recordBeforeWrite("../elsewhere.txt").status).toBe("untracked");
  });
});
