import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { loadProjectConventionsFile } from "../tools/project-conventions.js";
import { copyDesignSystem } from "../design/design-system-import.js";
import { appendHarnessOwnedFile } from "./harness-fs.js";
import { loadWorkflow, saveWorkflow } from "../tools/browser-pane/browser-pane-workflows.js";
import { planScreenshotPaths } from "../tools/browser-verify/verify-screenshots.js";

function planted(): { root: string; outside: string } {
  return { root: makeTempDirSync("fs-callers-"), outside: makeTempDirSync("fs-callers-out-") };
}

describe("callers refuse links that leave the workspace", () => {
  it("copyDesignSystem skips a DESIGN.md linked to an outside file", () => {
    const { root, outside } = planted();
    writeFileSync(path.join(outside, "secret"), "token");
    symlinkSync(path.join(outside, "secret"), path.join(root, "DESIGN.md"));
    expect(copyDesignSystem(root, makeTempDirSync("fs-callers-to-"))).toBe(false);
  });

  it("the conventions loader ignores a linked .mokun/conventions.md", async () => {
    const { root, outside } = planted();
    writeFileSync(path.join(outside, "secret"), "token");
    mkdirSync(path.join(root, ".mokun"));
    symlinkSync(path.join(outside, "secret"), path.join(root, ".mokun", "conventions.md"));
    expect(await loadProjectConventionsFile(root)).toBeNull();
  });

  it("workflows and screenshots stay out of a linked .mokun", async () => {
    const { root, outside } = planted();
    symlinkSync(outside, path.join(root, ".mokun"));
    await expect(saveWorkflow(root, { name: "w", steps: [] })).rejects.toThrow();
    expect((await loadWorkflow(root, "w")).ok).toBe(false);
    await expect(
      planScreenshotPaths(root, { screenshot: true, screenshotOnFail: false })
    ).rejects.toThrow();
  });

  it("appends refuse a linked log and a non-regular file", async () => {
    const { root, outside } = planted();
    const victim = path.join(outside, "log");
    writeFileSync(victim, "keep\n");
    mkdirSync(path.join(root, ".mokun"));
    symlinkSync(victim, path.join(root, ".mokun", "linked.log"));
    await expect(
      appendHarnessOwnedFile(path.join(root, ".mokun", "linked.log"), "x")
    ).rejects.toThrow();
    expect(readFileSync(victim, "utf8")).toBe("keep\n");
    const plain = path.join(root, ".mokun", "plain.log");
    await appendHarnessOwnedFile(plain, "a\n");
    await appendHarnessOwnedFile(plain, "b\n");
    expect(readFileSync(plain, "utf8")).toBe("a\nb\n");
  });
});
