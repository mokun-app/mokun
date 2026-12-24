import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import {
  applyWorkspaceFileOperationForUser,
  duplicateTargetPath,
  type WorkspaceFileOperationOptions
} from "./workspace-user-write.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("applyWorkspaceFileOperationForUser", () => {
  let root: string;
  let checkpoints: CheckpointManager;

  const run = (options: Omit<WorkspaceFileOperationOptions, "workspaceRoot" | "userChange">) =>
    applyWorkspaceFileOperationForUser({
      workspaceRoot: root,
      userChange: checkpoints.userChange({ label: "explorer", duringRun: false }),
      ...options
    });

  beforeEach(() => {
    root = makeTempDirSync("mokun-user-file-ops-");
    mkdirSync(path.join(root, "src", "nested"), { recursive: true });
    writeFileSync(path.join(root, "src", "app.ts"), "original\n", "utf8");
    writeFileSync(path.join(root, "src", "nested", "deep.ts"), "deep\n", "utf8");
    checkpoints = new CheckpointManager(root);
    checkpoints.beginRun("explorer test");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("creates a file with parents and refuses to overwrite an existing one", async () => {
    const created = await run({
      op: "createFile",
      relativePath: "docs/new/readme.md",
      content: "# hi\n"
    });
    expect(created).toMatchObject({ success: true, path: "docs/new/readme.md" });
    expect(readFileSync(path.join(root, "docs/new/readme.md"), "utf8")).toBe("# hi\n");

    const again = await run({ op: "createFile", relativePath: "src/app.ts" });
    expect(again.success).toBe(false);
    expect(again.error).toMatch(/Already exists/);
    expect(readFileSync(path.join(root, "src/app.ts"), "utf8")).toBe("original\n");
  });

  it("creates folders", async () => {
    const result = await run({ op: "createFolder", relativePath: "assets/icons" });
    expect(result.success).toBe(true);
    expect(existsSync(path.join(root, "assets/icons"))).toBe(true);
  });

  it("renames and moves across folders, and the move is undoable as a unit", async () => {
    const moved = await run({
      op: "rename",
      relativePath: "src/app.ts",
      newRelativePath: "lib/main.ts"
    });
    expect(moved).toMatchObject({ success: true, path: "lib/main.ts" });
    expect(existsSync(path.join(root, "src/app.ts"))).toBe(false);
    expect(readFileSync(path.join(root, "lib/main.ts"), "utf8")).toBe("original\n");

    const undo = checkpoints.revertFile(moved.runId!, "lib/main.ts");
    expect("error" in undo).toBe(false);
    expect(readFileSync(path.join(root, "src/app.ts"), "utf8")).toBe("original\n");
    expect(existsSync(path.join(root, "lib/main.ts"))).toBe(false);
  });

  it("refuses to rename onto an existing path or a folder into itself", async () => {
    writeFileSync(path.join(root, "src", "other.ts"), "other\n", "utf8");
    const clash = await run({
      op: "rename",
      relativePath: "src/app.ts",
      newRelativePath: "src/other.ts"
    });
    expect(clash.success).toBe(false);
    expect(readFileSync(path.join(root, "src/other.ts"), "utf8")).toBe("other\n");

    const into = await run({
      op: "rename",
      relativePath: "src",
      newRelativePath: "src/nested/src"
    });
    expect(into.success).toBe(false);
    expect(into.error).toMatch(/into itself/);
  });

  it("deletes through the checkpoint plane so the file can be restored", async () => {
    const deleted = await run({ op: "delete", relativePath: "src/nested" });
    expect(deleted.success).toBe(true);
    expect(existsSync(path.join(root, "src/nested"))).toBe(false);

    const undo = checkpoints.revertFile(deleted.runId!, "src/nested");
    expect("error" in undo).toBe(false);
    expect(readFileSync(path.join(root, "src/nested/deep.ts"), "utf8")).toBe("deep\n");
  });

  it("duplicates beside the source with a free copy name", async () => {
    const first = await run({ op: "duplicate", relativePath: "src/app.ts" });
    const second = await run({ op: "duplicate", relativePath: "src/app.ts" });
    expect(first.path).toBe("src/app copy.ts");
    expect(second.path).toBe("src/app copy 2.ts");
    expect(readFileSync(path.join(root, "src/app copy 2.ts"), "utf8")).toBe("original\n");
  });

  it("fails closed on escapes, protected paths and a missing checkpoint plane", async () => {
    expect((await run({ op: "delete", relativePath: "../outside" })).success).toBe(false);
    expect((await run({ op: "createFile", relativePath: "/etc/passwd" })).success).toBe(false);
    expect((await run({ op: "delete", relativePath: ".git/HEAD" })).error).toMatch(/protected/);
    expect(
      (await run({ op: "rename", relativePath: "src/app.ts", newRelativePath: "a/../../x.ts" }))
        .success
    ).toBe(false);
    const unsinked = await applyWorkspaceFileOperationForUser({
      workspaceRoot: root,
      op: "delete",
      relativePath: "src/app.ts"
    });
    expect(unsinked.success).toBe(false);
    expect(existsSync(path.join(root, "src/app.ts"))).toBe(true);
  });
});

describe("duplicateTargetPath", () => {
  it("keeps the extension and counts up", () => {
    const taken = new Set(["a/b copy.ts"]);
    expect(duplicateTargetPath("a/b.ts", (p) => taken.has(p))).toBe("a/b copy 2.ts");
    expect(duplicateTargetPath("Makefile", () => false)).toBe("Makefile copy");
    expect(duplicateTargetPath(".env", () => false)).toBe(".env copy");
  });
});
