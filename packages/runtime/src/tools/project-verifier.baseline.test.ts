import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { CheckpointManager } from "../checkpoints/checkpoint-manager.js";
import {
  createBaselineMemo,
  verifyBaselineRunner
} from "../agent/orchestrator/phases/done-check-baseline.js";
import type { VerifyBaselineRunner } from "./project-verify-baseline.js";
import { workspaceProjectVerify } from "./project-verifier.js";

function write(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    stdio: "ignore"
  });
}

const manifest = JSON.stringify({ name: "shop", dependencies: { react: "18.3.1" } });
const options = {
  includeTests: false,
  includeAudit: false,
  includeQualityScan: false,
  paths: ["src/util.ts"]
};

/** A committed React project whose entry files are present or absent at the baseline. */
async function repo(withEntries: boolean) {
  const root = await makeTempDir("mokun-verify-baseline-");
  git(root, "init", "-q");
  write(root, "package.json", manifest);
  write(root, "src/util.ts", "export const util = 1;\n");
  write(
    root,
    "src/label.tsx",
    'import { createElement } from "react";\nexport { createElement };\n'
  );
  if (withEntries) {
    write(root, "src/main.tsx", "export {};\n");
    write(root, "src/App.tsx", "export {};\n");
  }
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  const manager = new CheckpointManager(root);
  manager.beginRun("submit");
  manager.recordBeforeWrite("src/util.ts");
  write(root, "src/util.ts", "export const util = 2;\n");
  return { root, manager };
}

async function verify(root: string, baseline?: VerifyBaselineRunner) {
  return JSON.parse(
    await workspaceProjectVerify({
      workspaceRoot: root,
      ...options,
      ...(baseline ? { baseline } : {})
    })
  ) as Record<string, unknown> & { checks: Array<Record<string, unknown>> };
}

describe("workspace_verify_project against the pre-change tree", () => {
  it("reports a failure that already existed as pre-existing and passes", async () => {
    const { root, manager } = await repo(false);
    const baseline = verifyBaselineRunner(
      { workspaceRoot: root, preRunTree: manager },
      createBaselineMemo()
    );
    const result = await verify(root, baseline);
    expect(result.failed_checks).toEqual([]);
    expect(result.success).toBe(true);
    const pre = result.preexisting_failures as Array<{ check: string }>;
    expect(pre.map((entry) => entry.check)).toContain("entry-files");
    expect(String(result.summary)).toContain("Already failing before");
    expect(result.checks.find((check) => check.check === "entry-files")?.preexisting).toBe(true);
  }, 60_000);

  it("fails on a failure the change introduced, beside the pre-existing ones", async () => {
    const { root, manager } = await repo(true);
    manager.recordBeforeWrite("src/App.tsx");
    rmSync(path.join(root, "src/App.tsx"));
    const baseline = verifyBaselineRunner(
      { workspaceRoot: root, preRunTree: manager },
      createBaselineMemo()
    );
    const result = await verify(root, baseline);
    expect(result.success).toBe(false);
    expect(result.failed_checks).toContain("entry-files");
    const pre = (result.preexisting_failures as Array<{ check: string }>).map((e) => e.check);
    expect(pre).toContain("dependencies-installed");
    expect(pre).not.toContain("entry-files");
  }, 60_000);

  it("runs the baseline once per identical call", async () => {
    const { root, manager } = await repo(false);
    const memo = createBaselineMemo();
    const inner = verifyBaselineRunner({ workspaceRoot: root, preRunTree: manager }, memo);
    let reruns = 0;
    const counting: VerifyBaselineRunner = (rerun, scope) =>
      inner((tree) => {
        reruns += 1;
        return rerun(tree);
      }, scope);
    await verify(root, counting);
    await verify(root, counting);
    expect(reruns).toBe(1);
  }, 60_000);

  it("fails open and says so when no baseline tree can be built", async () => {
    const root = await makeTempDir("mokun-verify-nobaseline-");
    write(root, "package.json", manifest);
    write(root, "src/util.ts", "export const util = 1;\n");
    const manager = new CheckpointManager(root);
    manager.beginRun("submit");
    const baseline = verifyBaselineRunner(
      { workspaceRoot: root, preRunTree: manager },
      createBaselineMemo()
    );
    const result = await verify(root, baseline);
    expect(result.success).toBe(false);
    expect(result.baseline_unavailable).toBe(true);
    expect(result.failed_checks).toContain("entry-files");
    expect(String(result.summary)).toContain("Could not compare");
  }, 60_000);
});
