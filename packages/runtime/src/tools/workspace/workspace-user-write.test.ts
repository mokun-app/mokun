import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  applyWorkspaceFileOperationForUser,
  writeWorkspaceFileForUser
} from "./workspace-user-write.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { FileLock } from "../workspace-write/guards.js";
import type { UserChangeRecorder } from "../../checkpoints/checkpoint-user-runs.js";

/** A recorder that only notes when a path was snapshotted. */
function recorderOf(onRecord: (filePath: string) => void): UserChangeRecorder {
  const captured = { status: "captured" as const, path: "" };
  return {
    record: (filePath) => {
      onRecord(filePath);
      return captured;
    },
    remove: () => ({ coverage: captured, performed: false }),
    move: () => ({ coverage: captured, performed: false }),
    settle: () => undefined,
    runId: () => undefined
  };
}

describe("writeWorkspaceFileForUser", () => {
  let root: string;
  let recorded: string[];
  const userChange = recorderOf((filePath) => {
    recorded.push(path.relative(root, filePath));
  });

  beforeEach(() => {
    root = makeTempDirSync("mokun-user-write-");
    mkdirSync(path.join(root, "src"), { recursive: true });
    writeFileSync(path.join(root, "src", "app.ts"), "original\n", "utf8");
    recorded = [];
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("refuses a write derived from text the file no longer holds, snapshotting nothing", async () => {
    const target = path.join(root, "src", "app.ts");
    const read = readFileSync(target, "utf8");
    writeFileSync(target, "written by the agent meanwhile\n", "utf8");

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "derived from the old text\n",
      expectedContent: read,
      userChange
    });

    expect(result).toMatchObject({ success: false, conflict: true });
    expect(readFileSync(target, "utf8")).toBe("written by the agent meanwhile\n");
    expect(recorded).toEqual([]);

    const same = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "next\n",
      expectedContent: "written by the agent meanwhile\n",
      userChange
    });
    expect(same.success).toBe(true);
  });

  it("writes the file and snapshots it for /rewind first", async () => {
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "edited by the user\n",
      userChange
    });

    expect(result.success).toBe(true);
    expect(readFileSync(path.join(root, "src", "app.ts"), "utf8")).toBe("edited by the user\n");
    expect(recorded).toEqual(["src/app.ts"]);
    expect(result.modifiedAtMs).toBeGreaterThan(0);
  });

  it("records the checkpoint BEFORE the content changes", async () => {
    // The snapshot is worthless if it is taken after the write — capture what the
    // file looked like at the moment the snapshot was taken.
    let contentAtSnapshot: string | null = null;
    await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "new\n",
      userChange: recorderOf(() => {
        contentAtSnapshot = readFileSync(path.join(root, "src", "app.ts"), "utf8");
      })
    });
    expect(contentAtSnapshot).toBe("original\n");
  });

  it("creates missing parent directories", async () => {
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "deep/nested/new.txt",
      content: "hi\n",
      userChange
    });
    expect(result.success).toBe(true);
    expect(readFileSync(path.join(root, "deep", "nested", "new.txt"), "utf8")).toBe("hi\n");
  });

  it("refuses a path that escapes the workspace and writes nothing", async () => {
    const outside = path.join(root, "..", "escaped.txt");
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "../escaped.txt",
      content: "nope",
      userChange
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/escapes the workspace|sandbox/);
    expect(recorded).toEqual([]);
    expect(() => statSync(outside)).toThrow();
  });

  it("refuses an absolute path", async () => {
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "/etc/hosts",
      content: "nope",
      userChange
    });
    expect(result.success).toBe(false);
    expect(recorded).toEqual([]);
  });

  it("refuses to clobber a file that changed since the editor loaded it", async () => {
    const target = path.join(root, "src", "app.ts");
    const staleBaseline = statSync(target).mtimeMs;
    // The agent writes the same file while the tab is open.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    writeFileSync(target, "written by the agent\n", "utf8");

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "mine\n",
      expectedModifiedAtMs: staleBaseline,
      userChange
    });

    expect(result.success).toBe(false);
    expect(result.conflict).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("written by the agent\n");
    expect(recorded).toEqual([]);
  });

  it("overwrites a conflicting file when the user forces it, still checkpointing", async () => {
    const target = path.join(root, "src", "app.ts");
    const staleBaseline = statSync(target).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    writeFileSync(target, "written by the agent\n", "utf8");

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "mine\n",
      expectedModifiedAtMs: staleBaseline,
      force: true,
      userChange
    });

    expect(result.success).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("mine\n");
    expect(recorded).toEqual(["src/app.ts"]);
  });

  it("accepts an unchanged file whose mtime matches the baseline", async () => {
    const target = path.join(root, "src", "app.ts");
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "second edit\n",
      expectedModifiedAtMs: statSync(target).mtimeMs,
      userChange
    });
    expect(result.success).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("second edit\n");
  });

  it("requires a checkpoint manager for rewind support", async () => {
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/app.ts",
      content: "no checkpoints here\n"
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/checkpoint manager/i);
  });

  it("stores a root .gitignore as the user wrote it", async () => {
    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: ".gitignore",
      content: "node_modules/\n",
      userChange
    });
    expect(result.success).toBe(true);
    const content = readFileSync(path.join(root, ".gitignore"), "utf8");
    expect(content).toBe("node_modules/\n");
  });
});

describe("writeWorkspaceFileForUser atomic commit", () => {
  let root: string;
  let recorded: string[];
  const userChange = recorderOf((filePath) => {
    recorded.push(path.relative(root, filePath));
  });

  beforeEach(() => {
    root = makeTempDirSync("mokun-user-write-atomic-");
    recorded = [];
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps the executable bit and leaves no temp file", async () => {
    const script = path.join(root, "run.sh");
    writeFileSync(script, "#!/bin/sh\n", { mode: 0o755 });
    chmodSync(script, 0o755);

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "run.sh",
      content: "#!/bin/sh\necho edited\n",
      userChange
    });

    expect(result.success).toBe(true);
    expect(statSync(script).mode & 0o777).toBe(0o755);
    expect(readdirSync(root).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("saves through a symlink inside the workspace and keeps the link", async () => {
    writeFileSync(path.join(root, "real.txt"), "old\n", "utf8");
    symlinkSync("real.txt", path.join(root, "link.txt"));

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "link.txt",
      content: "edited\n",
      userChange
    });

    expect(result.success).toBe(true);
    expect(lstatSync(path.join(root, "link.txt")).isSymbolicLink()).toBe(true);
    expect(readFileSync(path.join(root, "real.txt"), "utf8")).toBe("edited\n");
  });

  it("refuses a save into the checkpoint store and snapshots nothing", async () => {
    mkdirSync(path.join(root, ".mokun", "checkpoints"), { recursive: true });

    const result = await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: ".mokun/checkpoints/run-1/manifest.json",
      content: "{}",
      userChange
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Refused to write/);
    expect(recorded).toEqual([]);
    expect(existsSync(path.join(root, ".mokun", "checkpoints", "run-1"))).toBe(false);
  });

  it("snapshots the normalized workspace-relative spelling", async () => {
    mkdirSync(path.join(root, "src"), { recursive: true });

    await writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "src/../src//app.ts",
      content: "x\n",
      userChange
    });

    expect(recorded).toEqual(["src/app.ts"]);
  });

  it("queues behind the file lock the agent's writes take", async () => {
    const file = path.join(root, "app.ts");
    writeFileSync(file, "original\n", "utf8");
    await FileLock.acquire(file);
    let settled = false;
    const pending = writeWorkspaceFileForUser({
      workspaceRoot: root,
      relativePath: "app.ts",
      content: "edited\n",
      userChange
    }).finally(() => {
      settled = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(settled).toBe(false);
    expect(readFileSync(file, "utf8")).toBe("original\n");

    FileLock.release(file);
    expect((await pending).success).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("edited\n");
  });
});

describe("applyWorkspaceFileOperationForUser protected subjects", () => {
  it("refuses git internals under a symlinked alias, not just the literal .git spelling", async () => {
    const root = makeTempDirSync("mokun-user-op-");
    mkdirSync(path.join(root, ".git"), { recursive: true });
    writeFileSync(path.join(root, ".git", "config"), "[core]\n", "utf8");
    symlinkSync(path.join(root, ".git"), path.join(root, "alias"));
    const viaAlias = await applyWorkspaceFileOperationForUser({
      workspaceRoot: root,
      op: "delete",
      relativePath: "alias/config",
      userChange: recorderOf(() => undefined)
    });
    expect(viaAlias.success).toBe(false);
    expect(viaAlias.error).toMatch(/protected/);
    expect(existsSync(path.join(root, ".git", "config"))).toBe(true);
    const literal = await applyWorkspaceFileOperationForUser({
      workspaceRoot: root,
      op: "delete",
      relativePath: ".git/config",
      userChange: recorderOf(() => undefined)
    });
    expect(literal.success).toBe(false);
  });
});
