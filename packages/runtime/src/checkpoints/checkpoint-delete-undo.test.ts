import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { CheckpointManager } from "./checkpoint-manager.js";

/**
 * `workspace_delete` / `workspace_move` run without a prompt because the
 * checkpoint plane relocates the object by path: whatever git thinks of it
 * (tracked, untracked, ignored), whatever its size or kind, /rewind puts it back.
 */
describe("a delete the user did not confirm stays undoable", () => {
  function workspace() {
    const root = makeTempDirSync("mokun-delete-undo-");
    writeFileSync(path.join(root, ".gitignore"), "build/\n*.log\n");
    mkdirSync(path.join(root, "build", "deep"), { recursive: true });
    writeFileSync(path.join(root, "build", "deep", "out.js"), "compiled");
    writeFileSync(path.join(root, "debug.log"), "ignored file");
    writeFileSync(path.join(root, "notes.md"), "never added to git");
    writeFileSync(path.join(root, "photo.bin"), randomBytes(4096));
    writeFileSync(path.join(root, "huge.dat"), Buffer.alloc(24 * 1024 * 1024, 7));
    mkdirSync(path.join(root, "empty-dir"));
    return root;
  }

  it.each(["build", "debug.log", "notes.md", "photo.bin", "huge.dat", "empty-dir"])(
    "removes %s by relocation and rewinds it byte for byte",
    (target) => {
      const root = workspace();
      const abs = path.join(root, target);
      const before =
        existsSync(abs) && !target.endsWith("dir") && !target.endsWith("build")
          ? readFileSync(abs)
          : undefined;
      const manager = new CheckpointManager(root);
      manager.beginRun(`rm ${target}`);
      const { coverage, performed } = manager.removeSubject(target);
      expect(coverage.status).toBe("captured");
      expect(performed).toBe(true);
      expect(existsSync(abs)).toBe(false);
      expect(manager.rewindLast()?.errors).toEqual([]);
      expect(existsSync(abs)).toBe(true);
      if (before) expect(readFileSync(abs).equals(before)).toBe(true);
    }
  );

  it("rewinds a moved ignored directory to where it was", () => {
    const root = workspace();
    const manager = new CheckpointManager(root);
    manager.beginRun("mv build dist");
    const moved = manager.moveSubject("build", "dist");
    expect(moved.performed).toBe(true);
    expect(existsSync(path.join(root, "dist", "deep", "out.js"))).toBe(true);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(readFileSync(path.join(root, "build", "deep", "out.js"), "utf8")).toBe("compiled");
    expect(existsSync(path.join(root, "dist"))).toBe(false);
  });

  it("does not claim a target outside the workspace: it stays uncovered, never relocated", () => {
    const root = workspace();
    const other = makeTempDirSync("mokun-delete-outside-");
    writeFileSync(path.join(other, "keep.txt"), "x");
    const manager = new CheckpointManager(root);
    manager.beginRun("rm outside");
    const { coverage, performed } = manager.removeSubject(path.join(other, "keep.txt"));
    expect(coverage.status).toBe("untracked");
    expect(performed).toBe(false);
    expect(existsSync(path.join(other, "keep.txt"))).toBe(true);
  });
});
