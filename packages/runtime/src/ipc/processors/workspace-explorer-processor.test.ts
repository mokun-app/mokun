import { mkdirSync, readFileSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { makeWorkspaceGrant } from "../../tools/definitions/handlers/sandbox-roots.js";
import { explorerRootForGrant, resolveExplorerRoot } from "../explorer-root.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { clearWorkspaceSearchCache } from "../workspace-file-search.js";
import { handleWorkspaceExplorerAction } from "./workspace-explorer-processor.js";

let workspace = "";
let folder = "";
let outside = "";
let manager: CheckpointManager;
let notified: string[][];

function depsFor(workingFolder: string | null): IpcServerDeps {
  return {
    workspaceRoot: workspace,
    getWorkingFolder: () => workingFolder,
    checkpointManager: manager,
    store: { getState: () => ({ generating: false }) },
    notifyWorkspaceFilesChanged: (paths: string[]) => notified.push(paths)
  } as unknown as IpcServerDeps;
}

async function call(
  deps: IpcServerDeps,
  method: string,
  params: unknown,
  options: { denyHidden?: boolean } = {}
) {
  const action = await handleWorkspaceExplorerAction(deps, method, params, options);
  expect(action.handled).toBe(true);
  return (action as { result: Record<string, any> }).result;
}

beforeEach(() => {
  workspace = makeTempDirSync("mokun-explorer-ws-");
  folder = makeTempDirSync("mokun-explorer-folder-");
  outside = makeTempDirSync("mokun-explorer-outside-");
  manager = new CheckpointManager(workspace, "chat-1");
  notified = [];
  clearWorkspaceSearchCache();
  writeFileSync(path.join(workspace, "ws-only.txt"), "workspace file");
  mkdirSync(path.join(folder, "docs"));
  writeFileSync(path.join(folder, "docs", "plan.md"), "# plan\n");
  writeFileSync(path.join(folder, "readme.txt"), "working folder file");
  writeFileSync(path.join(outside, "secret.txt"), "secret");
});

describe("explorer calls on the working folder", () => {
  it("lists, reads and searches the working folder, not the workspace", async () => {
    const deps = depsFor(folder);
    const listed = await call(deps, "listWorkspaceFiles", { root: "working-folder" });
    expect(listed.entries.map((entry: { path: string }) => entry.path)).toEqual([
      "docs",
      "docs/plan.md",
      "readme.txt"
    ]);
    const read = await call(deps, "readWorkspaceFile", {
      root: "working-folder",
      path: "docs/plan.md"
    });
    expect(read).toMatchObject({ success: true, content: "# plan\n" });
    const found = await call(deps, "searchWorkspaceFiles", {
      root: "working-folder",
      query: "plan"
    });
    expect(found.results.map((hit: { path: string }) => hit.path)).toEqual(["docs/plan.md"]);
  });

  it("keeps the workspace as the default root", async () => {
    const deps = depsFor(folder);
    for (const params of [{}, { root: "workspace" }]) {
      const listed = await call(deps, "listWorkspaceFiles", params);
      expect(listed.entries.map((entry: { path: string }) => entry.path)).toEqual(["ws-only.txt"]);
    }
    const read = await call(deps, "readWorkspaceFile", { path: "ws-only.txt" });
    expect(read.content).toBe("workspace file");
  });

  it("fails without a working folder", async () => {
    const deps = depsFor(null);
    for (const method of ["listWorkspaceFiles", "readWorkspaceFile", "searchWorkspaceFiles"]) {
      const result = await call(deps, method, { root: "working-folder", path: "a", query: "a" });
      expect(result).toEqual({ success: false, error: "This chat has no working folder." });
    }
    const op = await call(deps, "workspaceFileOperation", {
      root: "working-folder",
      op: "createFile",
      path: "a.txt"
    });
    expect(op.success).toBe(false);
  });

  it("fails closed on traversal and on a symlink out of the folder", async () => {
    symlinkSync(outside, path.join(folder, "link"));
    const deps = depsFor(folder);
    const traversal = await call(deps, "readWorkspaceFile", {
      root: "working-folder",
      path: "../" + path.basename(outside) + "/secret.txt"
    });
    expect(traversal.success).toBe(false);
    const viaLink = await call(deps, "readWorkspaceFile", {
      root: "working-folder",
      path: "link/secret.txt"
    });
    expect(viaLink.success).toBe(false);
    const listedLink = await call(deps, "listWorkspaceFiles", {
      root: "working-folder",
      path: "link"
    });
    expect(listedLink.success).toBe(false);
    const tree = await call(deps, "listWorkspaceFiles", { root: "working-folder" });
    expect(tree.entries.map((entry: { path: string }) => entry.path)).not.toContain("link");
    const op = await call(deps, "workspaceFileOperation", {
      root: "working-folder",
      op: "delete",
      path: "link/secret.txt"
    });
    expect(op.success).toBe(false);
    expect(existsSync(path.join(outside, "secret.txt"))).toBe(true);
  });
});

describe("a phone reading the workspace", () => {
  it("reads a repo file but no dot path, also not through a link", async () => {
    mkdirSync(path.join(workspace, "docs"));
    writeFileSync(path.join(workspace, "docs", "notes.md"), "# notes\n");
    writeFileSync(path.join(workspace, ".env"), "TOKEN=invented");
    mkdirSync(path.join(workspace, ".git"));
    writeFileSync(path.join(workspace, ".git", "config"), "[core]");
    symlinkSync(path.join(workspace, ".env"), path.join(workspace, "settings.txt"));
    const deps = depsFor(null);
    const phone = { denyHidden: true };
    const read = await call(deps, "readWorkspaceFile", { path: "docs/notes.md" }, phone);
    expect(read).toMatchObject({ success: true, content: "# notes\n" });
    for (const hidden of [".env", ".git/config", "settings.txt", "docs/../.env"]) {
      const refused = await call(deps, "readWorkspaceFile", { path: hidden }, phone);
      expect(refused.success, hidden).toBe(false);
      expect(JSON.stringify(refused), hidden).not.toContain("invented");
    }
    const desktop = await call(deps, "readWorkspaceFile", { path: ".env" });
    expect(desktop).toMatchObject({ success: true, content: "TOKEN=invented" });
  });
});

describe("file operations in the working folder", () => {
  it("writes into the folder, settles its feed and stays undoable", async () => {
    const deps = depsFor(folder);
    manager.beginRun("explorer");
    const created = await call(deps, "workspaceFileOperation", {
      root: "working-folder",
      op: "createFile",
      path: "docs/new.md",
      content: "hi"
    });
    expect(created).toMatchObject({ success: true, path: "docs/new.md" });
    expect(readFileSync(path.join(folder, "docs", "new.md"), "utf8")).toBe("hi");
    expect(existsSync(path.join(workspace, "docs"))).toBe(false);
    expect(notified.flat().every((entry) => path.isAbsolute(entry))).toBe(true);
    expect(notified.flat()).toContain(path.join(folder, "docs", "new.md"));

    const renamed = await call(deps, "workspaceFileOperation", {
      root: "working-folder",
      op: "rename",
      path: "readme.txt",
      newPath: "docs/readme.txt"
    });
    expect(renamed.success).toBe(true);
    const removed = await call(deps, "workspaceFileOperation", {
      root: "working-folder",
      op: "delete",
      path: "docs/plan.md"
    });
    expect(removed.success).toBe(true);
    expect(existsSync(path.join(folder, "docs", "plan.md"))).toBe(false);

    const status = await call(deps, "workingFolderStatus", {});
    const byPath = Object.fromEntries(
      status.changes.map((change: { path: string; change: string }) => [change.path, change.change])
    );
    expect(byPath).toEqual({
      "docs/new.md": "created",
      "docs/plan.md": "deleted",
      "docs/readme.txt": "created",
      "readme.txt": "deleted"
    });

    const undone = manager.revertFile(removed.runId, removed.undoPath);
    expect("error" in undone).toBe(false);
    expect(readFileSync(path.join(folder, "docs", "plan.md"), "utf8")).toBe("# plan\n");
  });

  it("refuses a read-only grant", () => {
    const grant = makeWorkspaceGrant("working-folder", folder, "read");
    expect(explorerRootForGrant(grant)).toMatchObject({ root: grant.path, writable: false });
    expect(resolveExplorerRoot(depsFor(folder), "working-folder")).toMatchObject({
      writable: true
    });
  });
});

describe("workingFolderStatus", () => {
  it("reports the root and no changes for a fresh chat", async () => {
    const status = await call(depsFor(folder), "workingFolderStatus", {});
    expect(status).toEqual({
      success: true,
      root: path.resolve(folder),
      access: "write",
      changes: []
    });
  });

  it("succeeds without root when the chat has no working folder", async () => {
    expect(await call(depsFor(null), "workingFolderStatus", undefined)).toEqual({ success: true });
  });

  it("does not claim files the chat never touched", async () => {
    writeFileSync(path.join(folder, "user-edit.txt"), "by hand");
    const status = await call(depsFor(folder), "workingFolderStatus", {});
    expect(status.changes).toEqual([]);
  });
});

describe("search cache key", () => {
  it("re-lists the working folder once its feed settled a change", async () => {
    const { workspaceChangeFeed } = await import("../../tools/workspace/workspace-change-feed.js");
    const deps = depsFor(folder);
    const first = await call(deps, "searchWorkspaceFiles", {
      root: "working-folder",
      query: "late"
    });
    expect(first.results).toEqual([]);
    writeFileSync(path.join(folder, "late.txt"), "x");
    const stale = await call(deps, "searchWorkspaceFiles", {
      root: "working-folder",
      query: "late"
    });
    expect(stale.results).toEqual([]);
    const feed = workspaceChangeFeed(folder);
    vi.useFakeTimers();
    const stop = feed.onSettled(() => {});
    feed.notifyChanged(["late.txt"]);
    await vi.advanceTimersByTimeAsync(500);
    stop();
    vi.useRealTimers();
    const fresh = await call(deps, "searchWorkspaceFiles", {
      root: "working-folder",
      query: "late"
    });
    expect(fresh.results.map((hit: { path: string }) => hit.path)).toEqual(["late.txt"]);
  });
});
