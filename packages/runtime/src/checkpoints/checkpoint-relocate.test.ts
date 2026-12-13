import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];
function tmpRoot(prefix = "mokun-relocate-"): string {
  const root = makeTempDirSync(prefix);
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Files/dirs/links under root (excluding the checkpoint store) → content signature. */
function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (!rel && name === ".mokun") continue;
      const abs = path.join(dir, name);
      const key = rel ? `${rel}/${name}` : name;
      const stat = lstatSync(abs);
      if (stat.isSymbolicLink()) out[key] = `link:${readlinkSync(abs)}`;
      else if (stat.isDirectory()) {
        out[key] = "<dir>";
        walk(abs, key);
      } else out[key] = readFileSync(abs, "utf8");
    }
  };
  walk(root, "");
  return out;
}

function seed(root: string): void {
  mkdirSync(path.join(root, "src", "n"), { recursive: true });
  writeFileSync(path.join(root, "src", "a.ts"), "A");
  writeFileSync(path.join(root, "src", "n", "b.ts"), "B");
  mkdirSync(path.join(root, "lib"));
  writeFileSync(path.join(root, "lib", "old.ts"), "OLD");
  writeFileSync(path.join(root, "file.txt"), "F");
}

describe("relocating deletes and recorded moves", () => {
  it("deletes a tree of any entry count by relocation and rewinds it exactly", () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, "big"));
    for (let i = 0; i < 2_500; i++) writeFileSync(path.join(root, "big", `f${i}`), String(i));
    const before = tree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("rm big");
    const { coverage, performed } = manager.removeSubject("big");
    expect(coverage.status).toBe("captured");
    expect(performed).toBe(true);
    expect(existsSync(path.join(root, "big"))).toBe(false);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(tree(root)).toEqual(before);
  });

  it("move onto an existing directory rewinds exactly — no union of both trees", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("mv src lib");
    expect(manager.moveSubject("src", "lib").performed).toBe(true);
    expect(existsSync(path.join(root, "lib", "old.ts"))).toBe(false);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(tree(root)).toEqual(before);
  });

  it("file onto an existing directory rewinds exactly (type change, no ENOTDIR)", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("mv file.txt lib");
    manager.moveSubject("file.txt", "lib");
    expect(lstatSync(path.join(root, "lib")).isFile()).toBe(true);
    manager.recordAfterWriteBatch(["file.txt", "lib"]);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(tree(root)).toEqual(before);
  });

  it("copy-snapshot trees restore exactly and children restore under a type-changed parent", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("legacy writer");
    // Copy strategy (what a generic writer gets): dir tree + file onto it.
    manager.recordBeforeWrite("lib");
    manager.recordBeforeWrite("file.txt");
    rmSync(path.join(root, "lib"), { recursive: true });
    renameSync(path.join(root, "file.txt"), path.join(root, "lib"));
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(tree(root)).toEqual(before);

    // Exact: a name the snapshot did not hold is removed on restore.
    manager.beginRun("add stray");
    manager.recordBeforeWrite("lib");
    writeFileSync(path.join(root, "lib", "stray.ts"), "S");
    manager.rewindLast();
    expect(tree(root)).toEqual(before);
  });

  it("per-file Undo on a deleted tree row brings back the whole tree", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rm src");
    manager.removeSubject("src");
    expect(manager.listRunFiles(runId).map((row) => row.relPath)).toEqual(["src"]);
    const undone = manager.revertFile(runId, "src");
    expect("error" in undone ? undone.error : undone.outcome).toBe("restored");
    expect(tree(root)).toEqual(before);
  });

  it("per-file Undo on a copy-snapshot tree row restores its children too", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rm src (copy)");
    manager.recordBeforeWrite("src");
    rmSync(path.join(root, "src"), { recursive: true });
    manager.revertFile(runId, "src");
    expect(tree(root)).toEqual(before);
    expect(manager.listRunFiles(runId)).toEqual([]);
  });

  it("per-file Undo on either end of a move undoes the move as a unit", () => {
    for (const row of ["lib2", "src"]) {
      const root = tmpRoot();
      seed(root);
      const before = tree(root);
      const manager = new CheckpointManager(root);
      const runId = manager.beginRun("mv src lib2");
      manager.moveSubject("src", "lib2");
      // A later edit inside the moved tree is part of the unit.
      manager.recordBeforeWrite("lib2/a.ts");
      writeFileSync(path.join(root, "lib2", "a.ts"), "EDITED");
      const undone = manager.revertFile(runId, row);
      expect("error" in undone ? undone.error : "ok", row).toBe("ok");
      expect(tree(root), row).toEqual(before);
    }
  });

  it("a failed move leaves the displaced destination in place", () => {
    const root = tmpRoot();
    seed(root);
    const before = tree(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("mv into itself");
    mkdirSync(path.join(root, "src", "inner"));
    const withInner = tree(root);
    expect(() => manager.moveSubject("src", "src/inner")).toThrow();
    expect(tree(root)).toEqual(withInner);
    expect(before).not.toEqual(withInner);
  });

  it("never deletes a run whose restore failed; the failed entries stay retryable", () => {
    const root = tmpRoot();
    seed(root);
    const manager = new CheckpointManager(root);
    const target = manager.beginRun("mv then user deletes");
    manager.moveSubject("src", "moved");
    manager.beginRun("later");
    // The user removed the moved tree: the move cannot be undone right now.
    rmSync(path.join(root, "moved"), { recursive: true });
    const results = manager.rewindTo(target);
    const failed = results.find((r) => r.runId === target);
    expect(failed?.incomplete).toBe(true);
    expect(failed?.errors.join(" ")).toMatch(/no longer exists/);
    expect(manager.listRuns().map((r) => r.runId)).toContain(target);
  });

  it("prunes the entries of a call that never changed its paths", () => {
    const root = tmpRoot();
    seed(root);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rejected edit");
    manager.recordBeforeWrite("src/a.ts", { callId: "c1" });
    manager.recordBeforeWrite("new.ts", { callId: "c1" });
    manager.recordBeforeWrite("file.txt", { callId: "c2" });
    writeFileSync(path.join(root, "file.txt"), "CHANGED");
    manager.settleCall("c1");
    manager.settleCall("c2");
    expect(manager.listRunFiles(runId).map((row) => row.relPath)).toEqual(["file.txt"]);
    // A file created at the pruned path later is not "restored" away.
    writeFileSync(path.join(root, "new.ts"), "USER");
    manager.rewindLast();
    expect(readFileSync(path.join(root, "new.ts"), "utf8")).toBe("USER");
    expect(readFileSync(path.join(root, "file.txt"), "utf8")).toBe("F");
  });

  it("persists a run that carries only an uncheckpointed-mutation marker", () => {
    const root = tmpRoot();
    writeFileSync(path.join(root, "a.ts"), "A");
    const manager = new CheckpointManager(root);
    manager.beginRun("edit");
    manager.recordBeforeWrite("a.ts");
    writeFileSync(path.join(root, "a.ts"), "A1");
    const checkout = manager.beginRun("git checkout");
    manager.markShellActivity();
    manager.beginRun("next submit");
    expect(manager.listRuns().map((run) => run.label)).toEqual(["git checkout", "edit"]);
    const [result] = manager.rewindTo(checkout);
    expect(result?.shellRan).toBe(true);
  });
});

describe("restore boundary", () => {
  it("refuses to restore through a folder that now resolves outside the workspace", () => {
    const root = tmpRoot();
    const outside = tmpRoot("mokun-outside-");
    mkdirSync(path.join(root, "shared"));
    writeFileSync(path.join(root, "shared", "x.ts"), "IN");
    writeFileSync(path.join(outside, "x.ts"), "OUTSIDE");
    const manager = new CheckpointManager(root);
    manager.beginRun("edit shared");
    manager.recordBeforeWrite("shared/x.ts");
    manager.recordBeforeWrite("shared/new.ts");
    // The folder is swapped for a link to somewhere else before the rewind.
    rmSync(path.join(root, "shared"), { recursive: true });
    symlinkSync(outside, path.join(root, "shared"));
    writeFileSync(path.join(outside, "new.ts"), "USER FILE");
    const result = manager.rewindLast();
    expect(result?.errors.length).toBe(2);
    expect(readFileSync(path.join(outside, "x.ts"), "utf8")).toBe("OUTSIDE");
    expect(readFileSync(path.join(outside, "new.ts"), "utf8")).toBe("USER FILE");
  });

  it("never records a target reached through a link that leaves the workspace", () => {
    const root = tmpRoot();
    const outside = tmpRoot("mokun-outside-");
    symlinkSync(outside, path.join(root, "shared"));
    const manager = new CheckpointManager(root);
    manager.beginRun("escape");
    expect(manager.recordBeforeWrite("shared/x.ts").status).toBe("untracked");
    expect(manager.listRuns()).toEqual([]);
  });

  it("model revert of a directory refuses a sensitive entry under it", () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, "config"));
    writeFileSync(path.join(root, "config", ".env"), "SECRET=1");
    writeFileSync(path.join(root, "config", "app.json"), "{}");
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rm config");
    manager.removeSubject("config/.env");
    manager.removeSubject("config/app.json");
    manager.recordAfterWriteBatch(["config/.env", "config/app.json"]);
    const result = manager.revertCurrentTransaction({ runId, paths: ["config"], cause: "undo" });
    expect(result.success).toBe(false);
    expect(result.conflicts.join(" ")).toMatch(/config\/\.env: path is outside the authorized/);
    expect(existsSync(path.join(root, "config", ".env"))).toBe(false);
  });

  it("post-write fingerprinting survives a non-directory ancestor (ENOTDIR)", () => {
    const root = tmpRoot();
    seed(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("type change");
    manager.recordBeforeWrite("lib");
    rmSync(path.join(root, "lib"), { recursive: true });
    writeFileSync(path.join(root, "lib"), "now a file");
    expect(() => manager.recordAfterWriteBatch(["lib", "file.txt"])).not.toThrow();
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(readFileSync(path.join(root, "lib", "old.ts"), "utf8")).toBe("OLD");
  });
});
