import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { CheckpointManager } from "./checkpoint-manager.js";
import { CheckpointRunStore } from "./checkpoint-run-store.js";
import { ensureGhostRepo } from "./shell-ghost-repo.js";
import { projectStateDir, projectStatePath } from "../project-state/project-state-dir.js";

function projectWithFile(content: string): string {
  const root = makeTempDirSync("mokun-project-state-");
  writeFileSync(path.join(root, "a.txt"), content, "utf8");
  return root;
}

/** One checkpointed write; returns the run id. */
function checkpointedWrite(manager: CheckpointManager, root: string, next: string): string {
  const runId = manager.beginRun("edit a.txt");
  manager.recordBeforeWrite("a.txt");
  writeFileSync(path.join(root, "a.txt"), next, "utf8");
  manager.recordAfterWrite("a.txt");
  return runId;
}

describe("checkpoint store location", () => {
  it("leaves nothing in the project's .mokun/ for a checkpointed write", () => {
    const root = projectWithFile("v0");
    const manager = new CheckpointManager(root, "chat-a");

    const runId = checkpointedWrite(manager, root, "v1");

    expect(existsSync(path.join(root, ".mokun"))).toBe(false);
    expect(readdirSync(root)).toEqual(["a.txt"]);
    expect(
      existsSync(path.join(projectStatePath(root, "checkpoints"), runId, "manifest.json"))
    ).toBe(true);
    const named = JSON.parse(readFileSync(path.join(projectStateDir(root), "root.json"), "utf8"));
    expect(named.root).toBe(realpathSync(root));
  });

  it("keeps a private snapshot repository out of the project", async () => {
    const root = projectWithFile("v0");

    const ghost = await ensureGhostRepo(root);

    expect(ghost.ghostDir.startsWith(projectStateDir(root))).toBe(true);
    expect(existsSync(path.join(root, ".mokun"))).toBe(false);
  });
});

describe("snapshot repository of an older Mokun", () => {
  it("is removed from the project when the new one opens", async () => {
    const root = projectWithFile("v0");
    const old = path.join(root, ".mokun", "checkpoints", ".ghost");
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, "layout.json"), "{}");

    await ensureGhostRepo(root);

    expect(existsSync(old)).toBe(false);
  });

  it("is left alone when .mokun is a link", async () => {
    const root = projectWithFile("v0");
    const elsewhere = makeTempDirSync("mokun-project-state-link-");
    const victim = path.join(elsewhere, "checkpoints", ".ghost");
    mkdirSync(victim, { recursive: true });
    symlinkSync(elsewhere, path.join(root, ".mokun"));

    await ensureGhostRepo(root);

    expect(existsSync(victim)).toBe(true);
  });
});

describe("checkpoint runs recorded inside the project by an older Mokun", () => {
  /** A real run, moved to where the older version kept it. */
  function legacyRun(root: string): string {
    const writer = new CheckpointManager(root, "chat-a");
    const runId = checkpointedWrite(writer, root, "v1");
    const legacyDir = path.join(root, ".mokun", "checkpoints");
    mkdirSync(legacyDir, { recursive: true });
    renameSync(
      path.join(projectStatePath(root, "checkpoints"), runId),
      path.join(legacyDir, runId)
    );
    return runId;
  }

  it("lists and rewinds a legacy run in place", () => {
    const root = projectWithFile("v0");
    const legacyId = legacyRun(root);

    const manager = new CheckpointManager(root, "chat-a");

    expect(manager.listRuns().map((run) => run.runId)).toEqual([legacyId]);
    const result = manager.rewindLast();
    expect(result?.restored).toContain("a.txt");
    expect(readFileSync(path.join(root, "a.txt"), "utf8")).toBe("v0");
  });

  it("writes a new run beside it in the new location and lists both newest first", () => {
    const root = projectWithFile("v0");
    const legacyId = legacyRun(root);
    const manager = new CheckpointManager(root, "chat-a");

    const newId = checkpointedWrite(manager, root, "v2");

    expect(manager.listRuns().map((run) => run.runId)).toEqual([newId, legacyId]);
    expect(existsSync(path.join(root, ".mokun", "checkpoints", newId))).toBe(false);
    manager.rewindTo(legacyId);
    expect(readFileSync(path.join(root, "a.txt"), "utf8")).toBe("v0");
  });

  it("prunes a legacy run and removes the emptied legacy folder", () => {
    const root = projectWithFile("v0");
    const legacyId = legacyRun(root);
    const store = new CheckpointRunStore(
      projectStatePath(root, "checkpoints"),
      path.join(root, ".mokun", "checkpoints")
    );
    expect(store.list().map((run) => run.runId)).toEqual([legacyId]);

    store.remove(legacyId);

    expect(store.list()).toEqual([]);
    expect(existsSync(path.join(root, ".mokun", "checkpoints"))).toBe(false);
  });
});
