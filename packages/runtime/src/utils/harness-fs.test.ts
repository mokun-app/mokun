import { mkdirSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { openHarnessOwnedDir, readHarnessOwnedText, readPlainWorkspaceFile } from "./harness-fs.js";

describe("openHarnessOwnedDir", () => {
  it("creates missing components and returns the directory", async () => {
    const root = makeTempDirSync("harness-fs-");
    const dir = await openHarnessOwnedDir(root, ".mokun/downloads");
    expect(lstatSync(dir).isDirectory()).toBe(true);
    expect(dir).toBe(path.join(root, ".mokun", "downloads"));
  });

  it("treats an empty path as the workspace root", async () => {
    const root = makeTempDirSync("harness-fs-");
    expect(await openHarnessOwnedDir(root, ".")).toBe(root);
  });

  it("refuses a symlinked component and writes nothing through it", async () => {
    const root = makeTempDirSync("harness-fs-");
    const outside = makeTempDirSync("harness-fs-out-");
    symlinkSync(outside, path.join(root, ".mokun"));
    await expect(openHarnessOwnedDir(root, ".mokun/downloads")).rejects.toThrow(/symbolic link/);
    expect(() => lstatSync(path.join(outside, "downloads"))).toThrow();
  });

  it("refuses a link below an existing .mokun and a path with ..", async () => {
    const root = makeTempDirSync("harness-fs-");
    const outside = makeTempDirSync("harness-fs-out-");
    mkdirSync(path.join(root, ".mokun"));
    symlinkSync(outside, path.join(root, ".mokun", "downloads"));
    await expect(openHarnessOwnedDir(root, ".mokun/downloads")).rejects.toThrow();
    await expect(openHarnessOwnedDir(root, "../x")).rejects.toThrow();
  });
});

describe("readPlainWorkspaceFile", () => {
  it("reads a regular file and an in-workspace link", () => {
    const root = makeTempDirSync("harness-fs-");
    writeFileSync(path.join(root, "CLAUDE.md"), "rules");
    symlinkSync("CLAUDE.md", path.join(root, "AGENTS.md"));
    expect(readPlainWorkspaceFile(root, "CLAUDE.md", 100)).toMatchObject({
      ok: true,
      text: "rules"
    });
    expect(readPlainWorkspaceFile(root, "AGENTS.md", 100)).toMatchObject({
      ok: true,
      text: "rules"
    });
  });

  it("refuses a link out of the workspace, a credential name and a linked directory", () => {
    const root = makeTempDirSync("harness-fs-");
    const outside = makeTempDirSync("harness-fs-out-");
    writeFileSync(path.join(outside, "secret.txt"), "token");
    symlinkSync(path.join(outside, "secret.txt"), path.join(root, "DESIGN.md"));
    symlinkSync(outside, path.join(root, "linked"));
    writeFileSync(path.join(root, ".env"), "KEY=1");
    expect(readPlainWorkspaceFile(root, "DESIGN.md", 100)).toEqual({
      ok: false,
      reason: "refused"
    });
    expect(readPlainWorkspaceFile(root, "linked/secret.txt", 100)).toEqual({
      ok: false,
      reason: "refused"
    });
    expect(readPlainWorkspaceFile(root, ".env", 100)).toEqual({ ok: false, reason: "refused" });
  });

  it("reports missing and too large", () => {
    const root = makeTempDirSync("harness-fs-");
    writeFileSync(path.join(root, "big.md"), "0123456789");
    expect(readPlainWorkspaceFile(root, "none.md", 100)).toEqual({ ok: false, reason: "missing" });
    expect(readPlainWorkspaceFile(root, "big.md", 5)).toEqual({ ok: false, reason: "too-large" });
  });

  it("names the path of a harness file that is too large to read back", () => {
    const root = makeTempDirSync("harness-fs-");
    writeFileSync(path.join(root, "huge.json"), "0123456789");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(readHarnessOwnedText(root, "huge.json", 5)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(path.join(root, "huge.json")));
    warn.mockRestore();
  });
});
