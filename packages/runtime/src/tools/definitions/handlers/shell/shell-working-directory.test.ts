import { symlinkSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { resolveContainedWorkingDirectory } from "./shell-working-directory.js";

describe("resolveContainedWorkingDirectory", () => {
  it("defaults to the workspace root", () => {
    expect(resolveContainedWorkingDirectory("/tmp/ws", undefined)).toEqual({
      ok: true,
      cwd: "/tmp/ws"
    });
  });

  it("accepts a workspace-relative subdirectory", () => {
    expect(resolveContainedWorkingDirectory("/tmp/ws", "src")).toEqual({
      ok: true,
      cwd: "/tmp/ws/src"
    });
  });

  it("refuses paths outside the workspace", () => {
    const result = resolveContainedWorkingDirectory("/tmp/ws", "/etc");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/inside the workspace/);
      // [BLOCKED:] so the tool card shows it as a policy refusal.
      expect(result.error).toMatch(/^\[BLOCKED: working_directory\]/);
    }
  });

  it("refuses a directory that leaves the workspace through a symlink", () => {
    const root = makeTempDirSync("mokun-cwd-root-");
    const elsewhere = makeTempDirSync("mokun-cwd-elsewhere-");
    symlinkSync(elsewhere, path.join(root, "linked"));
    expect(resolveContainedWorkingDirectory(root, "linked").ok).toBe(false);
    expect(resolveContainedWorkingDirectory(root, "linked/deeper").ok).toBe(false);
    expect(resolveContainedWorkingDirectory(root, "fresh").ok).toBe(true);
  });

  it("does not over-block when a write root carries a trailing separator", () => {
    const root = makeTempDirSync("mokun-cwd-root-");
    const folder = makeTempDirSync("mokun-cwd-folder-");
    expect(
      resolveContainedWorkingDirectory(root, path.join(folder, "sub"), [`${folder}/`]).ok
    ).toBe(true);
  });
});
