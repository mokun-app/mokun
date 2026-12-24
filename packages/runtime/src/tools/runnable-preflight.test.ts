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

  it("compiles the project's Python whatever its folders are called", async () => {
    const root = makeTempDirSync("mokun-pyflat-");
    writeFileSync(path.join(root, "requirements.txt"), "");
    writeFileSync(path.join(root, "main.py"), "def broken(:\n");
    mkdirSync(path.join(root, "rechner", "node_modules"), { recursive: true });
    writeFileSync(path.join(root, "rechner", "ok.py"), "x = 1\n");
    writeFileSync(path.join(root, "rechner", "node_modules", "old.py"), "print 'x'\n");
    const [result] = await runStackRunnablePreflight({ workspaceRoot: root });
    expect(result?.success).toBe(false);
    expect(result?.output).toContain("main.py");
    expect(result?.output).not.toContain("old.py");
  });

  it("runs no compile check for a Python manifest without any Python file", async () => {
    const root = makeTempDirSync("mokun-pyempty-");
    writeFileSync(path.join(root, "pyproject.toml"), '[project]\nname = "demo"\n');
    expect(await runStackRunnablePreflight({ workspaceRoot: root })).toEqual([]);
  });

  it("says TypeScript did not run instead of fetching a compiler or passing", async () => {
    const root = makeTempDirSync("mokun-notsc-");
    writeFileSync(path.join(root, "package.json"), "{}");
    writeFileSync(path.join(root, "tsconfig.json"), "{}");
    const results = await runStackRunnablePreflight({ workspaceRoot: root });
    expect(results).toMatchObject([{ success: true, skipped: true, unavailable: true }]);
    const report = JSON.parse(formatRunnablePreflightReport(results)) as {
      partial?: boolean;
      summary: string;
    };
    expect(report.partial).toBe(true);
    expect(report.summary).toContain("did not run");
  });

  it("fails on broken packages but only notes a folder of templates", async () => {
    const root = makeTempDirSync("mokun-pytemplates-");
    const write = (rel: string, content: string): void => {
      mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
      writeFileSync(path.join(root, rel), content);
    };
    write("requirements.txt", "");
    write("main.py", "import rechner\n");
    write("rechner/core.py", "x = 1\n");
    write("vorlagen/modell.py", "class {{ name }}:\n    pass\n");
    write("vorlagen/{{paket}}/__init__.py", "from {{paket}} import x\n");
    const clean = JSON.parse(
      formatRunnablePreflightReport(await runStackRunnablePreflight({ workspaceRoot: root }))
    ) as { success: boolean; notes?: Array<{ detail?: string }> };
    expect(clean.success).toBe(true);
    expect(clean.notes?.[0]?.detail).toContain("modell.py");

    write("rechner/core.py", "def broken(:\n");
    const broken = await runStackRunnablePreflight({ workspaceRoot: root });
    expect(broken[0]).toMatchObject({ check: "python-compile", success: false });
    expect(broken[0]?.output).toContain("core.py");
  });

  it("reports Python compile errors, not the warnings a fresh tree prints", async () => {
    const root = makeTempDirSync("mokun-pycompile-");
    writeFileSync(path.join(root, "pyproject.toml"), '[project]\nname = "demo"\n');
    mkdirSync(path.join(root, "tests"));
    // Hundreds of warnings ahead of the one error used to fill the capped excerpt.
    const noisy = Array.from({ length: 200 }, (_, i) => `v${i} = ${i} is "x"`).join("\n");
    writeFileSync(path.join(root, "tests", "test_a_noisy.py"), `${noisy}\n`);
    writeFileSync(path.join(root, "tests", "test_z_broken.py"), "class A extends B {}\n");
    const [result] = await runStackRunnablePreflight({ workspaceRoot: root });
    expect(result?.success).toBe(false);
    expect(result?.output).toContain("test_z_broken.py");
    expect(result?.output).not.toContain("SyntaxWarning");
  });
});
