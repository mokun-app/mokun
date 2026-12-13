import { describe, expect, it } from "vitest";
import {
  shellCommandLooksLikeNpmViewLoop,
  ThrashStrictnessAccumulator
} from "./thrash-strictness-accumulator.js";
import { recordManifestRewriteThrash } from "./orchestrator/tool-call-post-effects-signals.js";

describe("ThrashStrictnessAccumulator", () => {
  it("activates bump after repeated npm view shell", () => {
    const acc = new ThrashStrictnessAccumulator();
    acc.recordNpmViewShell();
    expect(acc.snapshot().bumpActive).toBe(false);
    acc.recordNpmViewShell();
    expect(acc.snapshot().bumpActive).toBe(true);
    expect(acc.snapshot().triggers).toContain("npm_view_shell");
  });

  it("a legal hand-scaffold (write package.json, then edit it) is not thrash", () => {
    // The scaffold guard is fail-open: steering the write and the edit is
    // advice, and taking another path is not evidence of non-progress.
    const acc = new ThrashStrictnessAccumulator();
    recordManifestRewriteThrash(acc, "package.json", true);
    recordManifestRewriteThrash(acc, "package.json", true);
    recordManifestRewriteThrash(acc, "package.json", true);
    expect(acc.snapshot().bumpActive).toBe(false);
  });

  it("activates bump when a pre-existing manifest keeps being rewritten", () => {
    const acc = new ThrashStrictnessAccumulator();
    recordManifestRewriteThrash(acc, "package.json", false);
    recordManifestRewriteThrash(acc, "./package.json", false);
    expect(acc.snapshot().bumpActive).toBe(false);
    recordManifestRewriteThrash(acc, "package.json", false);
    expect(acc.snapshot().triggers).toEqual(["manifest_rewrite"]);
  });

  it("activates bump only on a repeated failing install of the same subject", () => {
    const acc = new ThrashStrictnessAccumulator();
    acc.recordFailedInstall("npm install left-pad");
    acc.recordFailedInstall("npm install zod");
    expect(acc.snapshot().bumpActive).toBe(false);
    acc.recordFailedInstall("npm install zod");
    expect(acc.snapshot().triggers).toEqual(["failed_install"]);
  });

  it("clears bump on scaffold progress", () => {
    const acc = new ThrashStrictnessAccumulator();
    acc.recordNpmViewShell();
    acc.recordNpmViewShell();
    acc.noteScaffoldProgress();
    expect(acc.snapshot().bumpActive).toBe(false);
  });

  it("detects npm view loops in compound shell commands", () => {
    expect(shellCommandLooksLikeNpmViewLoop("npm view zod version")).toBe(true);
    expect(shellCommandLooksLikeNpmViewLoop("npm install zod && npm run build")).toBe(false);
  });
});
