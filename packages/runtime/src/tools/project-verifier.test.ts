import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { workspaceProjectVerify } from "./project-verifier.js";
import { runStackRunnableChecks } from "./runnable-gate.js";
import { runWithToolProgress } from "./tool-progress.js";

describe("workspaceProjectVerify", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-verify-");
  });

  it("names each check on the live rail while it runs", async () => {
    await writeFile(path.join(tmpDir, "main.py"), "print('hi')\n");
    const activities: string[] = [];
    await runWithToolProgress(
      (update) => {
        if (update.activity) activities.push(update.activity);
      },
      () =>
        workspaceProjectVerify({
          workspaceRoot: tmpDir,
          includeTests: true,
          includeAudit: true,
          includeQualityScan: true,
          checks: ["consistency"]
        })
    );
    expect(activities).toEqual([
      "Type-checking",
      "Linting",
      "Linting Python",
      "Auditing dependencies",
      "Running tests",
      "Scanning code quality",
      "Checking that the project runs",
      "Running consistency check"
    ]);
  });

  it("returns structured JSON with skipped checks for empty project", async () => {
    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: false
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      partial?: boolean;
      checks: Array<{ check: string; skipped?: boolean; success?: boolean }>;
    };
    expect(result.success).toBe(false);
    expect(result.partial).toBe(true);
    expect(result.checks.some((c) => c.check === "typecheck")).toBe(true);
    expect(result.checks.every((c) => c.skipped === true || c.success === true)).toBe(true);
  });

  it("runs a nested Xcode build check instead of accepting a generic quality pass alone", async () => {
    const xcodeProject = path.join(tmpDir, "packages", "swift-gui", "Mokun.xcodeproj");
    await mkdir(xcodeProject, { recursive: true });
    await writeFile(path.join(xcodeProject, "project.pbxproj"), "// fixture\n", "utf8");
    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      checks: Array<{ check: string; skipped?: boolean }>;
    };
    expect(result.checks.some((check) => check.check === "xcodebuild:Mokun.xcodeproj")).toBe(true);
    expect(result.success).toBe(false);
  });

  it("installs no tooling and writes no config into the project", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const packageJson = JSON.stringify({ name: "fixture", dependencies: { example: "1.0.0" } });
    await writeFile(path.join(tmpDir, "package.json"), packageJson, "utf8");
    await writeFile(path.join(tmpDir, "src", "index.js"), "export const value = 1;\n", "utf8");

    await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: false
    });

    expect(await readFile(path.join(tmpDir, "package.json"), "utf8")).toBe(packageJson);
    await expect(readFile(path.join(tmpDir, "eslint.config.mjs"), "utf8")).rejects.toMatchObject({
      code: "ENOENT"
    });
  });

  it("reports bounded monorepo root truncation as an explicit skipped check", async () => {
    for (let index = 0; index < 17; index += 1) {
      const projectRoot = path.join(tmpDir, "packages", `unit-${index}`);
      await mkdir(projectRoot, { recursive: true });
      await writeFile(path.join(projectRoot, "package.json"), "{}", "utf8");
    }

    const checks = await runStackRunnableChecks(tmpDir);
    expect(
      checks.some((check) => check.check === "runnable-roots-truncated" && check.skipped)
    ).toBe(true);
  });

  it("recognizes dependencies hoisted to the monorepo workspace root", async () => {
    await mkdir(path.join(tmpDir, "node_modules"), { recursive: true });
    const packageRoot = path.join(tmpDir, "packages", "app");
    await mkdir(packageRoot, { recursive: true });
    await writeFile(
      path.join(packageRoot, "package.json"),
      JSON.stringify({ name: "app", dependencies: { example: "1.0.0" } }),
      "utf8"
    );

    const checks = await runStackRunnableChecks(tmpDir);
    const dependencyCheck = checks.find((check) => check.check === "dependencies-installed");
    expect(dependencyCheck?.success).toBe(true);
    expect(dependencyCheck?.output).toBe("node_modules present.");
  });

  it("does not report truncation for deep source directories without project markers", async () => {
    await mkdir(path.join(tmpDir, "src", "a", "b", "c", "d", "e"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "src", "a", "b", "c", "d", "e", "file.ts"),
      "export {};\n",
      "utf8"
    );

    const checks = await runStackRunnableChecks(tmpDir);
    expect(checks.some((check) => check.check === "runnable-roots-truncated")).toBe(false);

    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true
    });
    const result = JSON.parse(raw) as { success: boolean; partial: boolean };
    expect(result.success).toBe(true);
    expect(result.partial).toBe(false);
  });

  it("includes quality scan when enabled", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(path.join(tmpDir, "src", "ok.ts"), "export const x = 1;", "utf8");
    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      paths: ["src/ok.ts"],
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true
    });
    const result = JSON.parse(raw) as { checks: Array<{ check: string }> };
    expect(result.checks.some((c) => c.check === "quality-scan")).toBe(true);
  });

  it("runs selected static checks through the canonical verify frontdoor", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(path.join(tmpDir, "src", "ok.ts"), "export const x = 1;", "utf8");
    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      paths: ["src/ok.ts"],
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true,
      checks: ["consistency", "contract", "quality", "perf", "package_security"]
    });
    const result = JSON.parse(raw) as {
      requested_checks?: string[];
      checks: Array<{ check: string; success: boolean }>;
    };
    expect(result.requested_checks).toEqual([
      "consistency",
      "contract",
      "quality",
      "perf",
      "package_security"
    ]);
    expect(result.checks.map((check) => check.check)).toEqual(
      expect.arrayContaining([
        "workspace_consistency_check",
        "workspace_contract_check",
        "workspace_quality_scan",
        "workspace_perf_scan",
        "workspace_package_security_check"
      ])
    );
    expect(result.checks.filter((check) => check.check === "quality-scan")).toHaveLength(0);
  });

  it("reports an unwired image as a note, never a verify failure", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "hero.png"), "fake", "utf8");
    await writeFile(path.join(tmpDir, "index.html"), "<!doctype html><h1>Hi</h1>", "utf8");
    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      paths: ["index.html"],
      includeTests: false,
      includeAudit: false,
      includeQualityScan: false,
      checks: ["asset_integration"]
    });
    const result = JSON.parse(raw) as {
      checks: Array<{ check: string; success: boolean }>;
      failed_checks: string[];
    };
    expect(
      result.checks.find((c) => c.check === "workspace_asset_integration_check")?.success
    ).toBe(false);
    expect(result.failed_checks).not.toContain("workspace_asset_integration_check");
  });

  it("puts quality-scan errors ahead of warnings in the verify preview", async () => {
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    const warningSized = Array.from({ length: 410 }, (_, i) => `const w${i} = ${i};`).join("\n");
    const errorSized = Array.from({ length: 660 }, (_, i) => `const e${i} = ${i};`).join("\n");
    await writeFile(path.join(tmpDir, "src", "aaa.ts"), warningSized, "utf8");
    await writeFile(path.join(tmpDir, "src", "zzz.ts"), errorSized, "utf8");

    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      paths: ["src/aaa.ts", "src/zzz.ts"],
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true,
      sessionDelta: { createdPaths: ["src/zzz.ts"], qualityPassRequested: true }
    });
    const result = JSON.parse(raw) as {
      failed_checks: string[];
      notes?: Array<{ check: string }>;
      checks: Array<{ check: string; success: boolean; output: string }>;
    };
    const quality = result.checks.find((c) => c.check === "quality-scan");
    // A failing pattern scan is a note: it never lands among the failed checks.
    expect(result.failed_checks).not.toContain("quality-scan");
    expect(result.notes?.map((n) => n.check)).toContain("quality-scan");
    expect(quality?.success).toBe(false);
    expect(quality?.output).toContain("[error]");
    expect(quality?.output.indexOf("[error]")).toBeLessThan(
      quality?.output.indexOf("[warning]") ?? Infinity
    );
    expect(quality?.output).toContain("zzz.ts");
  });

  it("does not fail quality-scan on a pre-existing god-file when CSS-only files changed", async () => {
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
    await mkdir(path.join(tmpDir, "css"), { recursive: true });
    const deepClone = Array.from({ length: 863 }, (_, i) => `export const c${i} = ${i};`).join(
      "\n"
    );
    await writeFile(path.join(tmpDir, "js", "deep-clone.js"), deepClone, "utf8");
    await writeFile(path.join(tmpDir, "css", "base.css"), "body{color:#fff}\n", "utf8");

    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      paths: ["js/deep-clone.js", "css/base.css"],
      includeTests: false,
      includeAudit: false,
      includeQualityScan: true,
      sessionDelta: { modifiedPaths: ["css/base.css"] }
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      failed_checks: string[];
      checks: Array<{ check: string; success: boolean }>;
    };
    const quality = result.checks.find((c) => c.check === "quality-scan");
    expect(quality?.success).toBe(true);
    expect(result.failed_checks).not.toContain("quality-scan");
  });

  it("runs node-syntax on workspace js/app.js when HTML uses a site-root /js/ src", async () => {
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body>
<script src="/js/deep-clone.js"></script>
<script src="/js/app.js"></script>
</body></html>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/deep-clone.js"),
      `function clone(v) { return v; }\n`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/app.js"), `clone({ ok: true });\n`, "utf8");

    const raw = await workspaceProjectVerify({
      workspaceRoot: tmpDir,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: false
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      checks: Array<{ check: string; success: boolean; output?: string }>;
    };
    const syntax = result.checks.find((c) => c.check === "node-syntax");
    expect(syntax?.success).toBe(true);
    expect(syntax?.output ?? "").not.toMatch(/file not found/);
    expect(syntax?.output ?? "").not.toMatch(/\.\.\/.*js\/app\.js/);
  });
});

describe("a Python project whose tests cannot run", () => {
  async function verify(files: Record<string, string>): Promise<{
    success: boolean;
    partial: boolean;
    summary: string;
    checks: Array<{ check: string; skipped?: boolean; unavailable?: boolean }>;
  }> {
    const root = await makeTempDir("mokun-verify-untested-");
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(path.join(root, path.dirname(rel)), { recursive: true });
      await writeFile(path.join(root, rel), content, { mode: 0o755 });
    }
    return JSON.parse(
      await workspaceProjectVerify({
        workspaceRoot: root,
        includeAudit: false,
        includeQualityScan: false
      })
    );
  }

  it("is partial and says that no test ran", async () => {
    const result = await verify({
      ".venv/bin/python": "#!/bin/sh\nexit 0\n",
      "tests/test_summe.py": "def test_summe():\n    assert 1 + 1 == 3\n"
    });
    expect(result.checks.find((c) => c.check === "test")).toMatchObject({
      skipped: true,
      unavailable: true
    });
    expect(result).toMatchObject({ success: false, partial: true });
    expect(result.summary).toContain("no test ran");
    expect(result).toMatchObject({ unrun_tests_only: true });
  });

  it("does not call the tests the only gap when something else failed", async () => {
    const result = await verify({
      ".venv/bin/python": "#!/bin/sh\nexit 1\n",
      "tests/test_summe.py": "def test_summe():\n    assert True\n"
    });
    expect(result).not.toHaveProperty("unrun_tests_only");
  });

  it("has no tests to miss when there is only a config", async () => {
    const result = await verify({
      ".venv/bin/python": "#!/bin/sh\nexit 0\n",
      "pyproject.toml": '[project]\nname = "demo"\n',
      "main.py": "x = 1\n"
    });
    expect(result.summary).not.toContain("no test ran");
  });
});

describe("a test run that cannot start", () => {
  async function verify(manifest: object, written: string[], files: string[] = []) {
    const root = await makeTempDir("mokun-verify-written-");
    await writeFile(path.join(root, "package.json"), JSON.stringify(manifest), "utf8");
    await writeFile(path.join(root, "index.js"), "module.exports = 1;\n", "utf8");
    for (const file of files) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), "\n", "utf8");
    }
    return JSON.parse(
      await workspaceProjectVerify({
        workspaceRoot: root,
        paths: ["index.js"],
        includeAudit: false,
        sessionDelta: { modifiedPaths: written }
      })
    ) as { success: boolean; partial: boolean; unrun_tests_only?: boolean };
  }
  const project = (test: string, extra: object = {}) => ({
    name: "rechner",
    version: "1.0.0",
    scripts: { test },
    ...extra
  });

  it("is the machine's when an untouched script needs containers", async () => {
    const result = await verify(project("docker compose run tests"), ["index.js"]);
    expect(result).toMatchObject({ partial: true, unrun_tests_only: true });
  });

  it.each([
    [
      "a mistyped program in the script this run wrote",
      project("nod --test"),
      ["package.json"],
      []
    ],
    ["a container script this run wrote", project("docker compose up"), ["./package.json"], []],
    ["a test file the script runs", project("docker run x sh t.sh"), ["t.sh"], ["t.sh"]],
    [
      "a declared dependency that is not installed",
      project("vitest-zz run", { devDependencies: { "vitest-zz": "1.0.0" } }),
      ["index.js"],
      ["node_modules/.keep"]
    ]
  ])("is the work's for %s", async (_case, manifest, written, files) => {
    const result = await verify(manifest, written, files);
    expect(result.success).toBe(false);
    expect(result).not.toHaveProperty("unrun_tests_only");
  });
});
