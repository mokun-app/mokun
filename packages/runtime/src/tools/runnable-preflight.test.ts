import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  detectWorkspaceManifest,
  formatRunnablePreflightReport,
  runStackRunnablePreflight
} from "./runnable-preflight.js";

describe("runnable-preflight", () => {
  it("detects node manifest in repo root", () => {
    expect(detectWorkspaceManifest(process.cwd())).toBe("node");
  });

  it("formats skipped preflight as success", () => {
    const raw = formatRunnablePreflightReport([
      {
        check: "swift-preflight",
        success: true,
        skipped: true,
        skipReason: "deferred",
        summary: "Swift build deferred until milestone/final verify."
      }
    ]);
    const parsed = JSON.parse(raw) as { success: boolean };
    expect(parsed.success).toBe(true);
  });

  it("formats failed preflight", () => {
    const raw = formatRunnablePreflightReport([
      {
        check: "cargo-check",
        success: false,
        summary: "cargo-check failed.",
        output: "error[E0433]: unresolved import"
      }
    ]);
    const parsed = JSON.parse(raw) as { success: boolean; findings: unknown[] };
    expect(parsed.success).toBe(false);
    expect(parsed.findings.length).toBeGreaterThan(0);
  });

  it("reports Python compile errors, not the warnings a fresh tree prints", async () => {
    const root = makeTempDirSync("mokun-pycompile-");
    writeFileSync(path.join(root, "pyproject.toml"), '[project]\nname = "demo"\n');
    mkdirSync(path.join(root, "tests"));
    // Hundreds of warnings ahead of the one error used to fill the capped excerpt.
    const noisy = Array.from({ length: 200 }, (_, i) => `v${i} = ${i} is "x"`).join("\n");
    writeFileSync(path.join(root, "tests", "a_noisy.py"), `${noisy}\n`);
    writeFileSync(path.join(root, "tests", "z_broken.py"), "class A extends B {}\n");
    const [result] = await runStackRunnablePreflight({ workspaceRoot: root });
    expect(result?.success).toBe(false);
    expect(result?.output).toContain("z_broken.py");
    expect(result?.output).not.toContain("SyntaxWarning");
  });
});
