import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

const runUserCommand = vi.fn();
const timedOutRun = { value: null as { cut: string } | null };
vi.mock("../platform/run-user-command.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform/run-user-command.js")>()),
  runUserCommandDetailed: async (...args: unknown[]) =>
    timedOutRun.value
      ? { result: null, timedOut: true, cut: timedOutRun.value.cut }
      : { result: await runUserCommand(...args), timedOut: false }
}));
vi.mock("./project-tooling-probe.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./project-tooling-probe.js")>()),
  hasEslintConfig: () => true
}));

const { runPackageAudit } = await import("./checks/audit.js");
const { runEslint, runQuickLintOnFile } = await import("./checks/eslint.js");
const { runProjectChecks } = await import("./linter-runner.js");
const { runProjectTests } = await import("./checks/tests.js");
const { runTypecheck } = await import("./checks/typescript.js");

async function projectWithBins(...bins: string[]): Promise<string> {
  const root = await makeTempDir("mokun-lint-root-");
  const binDir = path.join(root, "node_modules", ".bin");
  await mkdir(binDir, { recursive: true });
  for (const bin of bins) await writeFile(path.join(binDir, bin), "#!/bin/sh\n", "utf8");
  return root;
}

const ROOT = await projectWithBins("eslint");

beforeEach(() => {
  timedOutRun.value = null;
  runUserCommand.mockReset();
  runUserCommand.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
});

const UNLINTED = (file: string) => ({
  filePath: `${ROOT}/${file}`,
  messages: [
    {
      ruleId: null,
      fatal: false,
      severity: 1,
      message: "File ignored because no matching configuration was supplied.",
      nodeType: null
    }
  ]
});

const eslintJson = (files: unknown[]) => ({ code: 0, stdout: JSON.stringify(files), stderr: "" });

describe("a check cut by its deadline", () => {
  it("stays a skip and names the cut instead of a bare 'unavailable'", async () => {
    timedOutRun.value = { cut: "cut at 12000 ms (prior)" };
    const result = await runEslint(ROOT, ["src/app.ts"]);
    expect(result).toMatchObject({
      success: true,
      skipped: true,
      skipReason: "eslint timed out (cut at 12000 ms (prior))",
      cut: "cut at 12000 ms (prior)"
    });
  });

  it("marks no cut on a command that could not start", async () => {
    runUserCommand.mockResolvedValue(null);
    const result = await runEslint(ROOT, ["src/app.ts"]);
    expect(result.cut).toBeUndefined();
  });

  it("gives a large project a longer prior than a small one", async () => {
    const small = await projectWithBins("eslint");
    const large = await projectWithBins("eslint");
    await mkdir(path.join(small, "src"), { recursive: true });
    await mkdir(path.join(large, "src"), { recursive: true });
    await writeFile(path.join(small, "src", "a.ts"), "export {};\n", "utf8");
    for (let i = 0; i < 400; i++) {
      await writeFile(path.join(large, "src", `m${i}.ts`), "export {};\n", "utf8");
    }
    const priorOf = (call: number) =>
      (runUserCommand.mock.calls[call]![3] as { priorMs: number }).priorMs;

    await runEslint(small);
    await runEslint(large);
    expect(priorOf(0)).toBe(12_000);
    expect(priorOf(1)).toBe(40_000);
    const keyOf = (call: number) => (runUserCommand.mock.calls[call]![3] as { key: string }).key;
    expect(keyOf(0)).not.toBe(keyOf(1));
  });

  it("keeps 'unavailable' for a command that could not start", async () => {
    runUserCommand.mockResolvedValue(null);
    const result = await runEslint(ROOT, ["src/app.ts"]);
    expect(result.skipReason).toBe("eslint unavailable");
  });
});

describe("runEslint target handling", () => {
  it.each([
    ["a directory", ["src"]],
    ["a Vue component", ["src/App.vue"]],
    ["a Svelte component", ["src/App.svelte"]],
    ["an Astro page", ["src/page.astro"]],
    ["an ES module", ["scripts/build.mjs"]],
    ["a CommonJS module", ["scripts/build.cjs"]],
    ["a TS module", ["src/index.mts"]]
  ])("hands %s to eslint instead of filtering it out", async (_label, paths) => {
    await runEslint(ROOT, paths);
    expect(runUserCommand).toHaveBeenCalledTimes(1);
    const [, args] = runUserCommand.mock.calls[0]!;
    expect(args).toEqual(expect.arrayContaining(paths));
  });

  it("passes every explicit target, code or not, and lets eslint decide", async () => {
    await runEslint(ROOT, ["src/app.tsx", "package-lock.json", "notes.md"]);
    const [, args] = runUserCommand.mock.calls[0]!;
    expect(args).toEqual(expect.arrayContaining(["src/app.tsx", "package-lock.json", "notes.md"]));
  });

  it("lints the whole tree when no explicit paths are given", async () => {
    await runEslint(ROOT);
    const [, args] = runUserCommand.mock.calls[0]!;
    expect(args).toContain(".");
  });

  it("skips when eslint lints none of the targets (all unlinted)", async () => {
    runUserCommand.mockResolvedValue(eslintJson([UNLINTED("README.md"), UNLINTED("data.json")]));
    const result = await runEslint(ROOT, ["README.md", "data.json"]);
    expect(result.skipped).toBe(true);
    expect(result.skipReason).toBe("eslint matched no lintable files");
    expect(result.success).toBe(true);
  });

  it("skips when eslint matches nothing at all", async () => {
    runUserCommand.mockResolvedValue(eslintJson([]));
    const result = await runEslint(ROOT, ["missing/"]);
    expect(result.skipped).toBe(true);
  });

  it("reports findings of linted files and drops the unlinted ones", async () => {
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: JSON.stringify([
        UNLINTED("notes.md"),
        {
          filePath: `${ROOT}/src/App.vue`,
          messages: [
            { ruleId: "no-undef", severity: 2, message: "'x' is not defined.", line: 4, column: 9 }
          ]
        }
      ]),
      stderr: ""
    });
    const result = await runEslint(ROOT, ["notes.md", "src/App.vue"]);
    expect(result.success).toBe(false);
    expect(result.skipped).toBeUndefined();
    expect(result.output).toContain("src/App.vue:4:9 error 'x' is not defined. (no-undef)");
    expect(result.output).not.toContain("notes.md");
  });

  it("keeps warnings of a passing run visible", async () => {
    runUserCommand.mockResolvedValue(
      eslintJson([
        {
          filePath: `${ROOT}/src/app.ts`,
          messages: [
            {
              ruleId: "no-console",
              severity: 1,
              message: "Unexpected console statement.",
              line: 1,
              column: 1
            }
          ]
        }
      ])
    );
    const result = await runEslint(ROOT, ["src"]);
    expect(result.success).toBe(true);
    expect(result.skipped).toBeUndefined();
    expect(result.output).toContain("warning Unexpected console statement. (no-console)");
  });

  it("fails on a config error (exit 2) and shows eslint's message", async () => {
    runUserCommand.mockResolvedValue({
      code: 2,
      stdout: "",
      stderr: 'A configuration object specifies rule "nope/x", but could not find plugin "nope".'
    });
    const result = await runEslint(ROOT, ["src"]);
    expect(result.success).toBe(false);
    expect(result.skipped).toBeUndefined();
    expect(result.output).toContain("could not find plugin");
  });
});

describe("eslint severity verdict", () => {
  it("does not force warnings to fail the check", async () => {
    await runEslint(ROOT, ["src/app.ts"]);
    const [, args] = runUserCommand.mock.calls[0]!;
    expect(args).not.toContain("--max-warnings");
  });

  it("passes a warnings-only run (eslint exits 0) and keeps the warnings in the output", async () => {
    runUserCommand.mockResolvedValue({
      code: 0,
      stdout: "src/app.ts\n  3:1  warning  Unexpected console statement  no-console",
      stderr: ""
    });
    const result = await runEslint(ROOT, ["src/app.ts"]);
    expect(result.success).toBe(true);
    expect(result.output).toContain("warning");
  });

  it("fails the check when eslint reports errors (exit 1)", async () => {
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: "src/app.ts\n  1:1  error  Parsing error: Unexpected token",
      stderr: ""
    });
    const result = await runEslint(ROOT, ["src/app.ts"]);
    expect(result.success).toBe(false);
  });
});

describe("runQuickLintOnFile", () => {
  it("ignores non-code files without spawning eslint", async () => {
    expect(await runQuickLintOnFile(ROOT, "package-lock.json")).toBeNull();
    expect(runUserCommand).not.toHaveBeenCalled();
  });

  it.each(["src/App.vue", "src/App.svelte", "src/page.astro", "scripts/build.mjs"])(
    "lints %s",
    async (file) => {
      await runQuickLintOnFile(ROOT, file);
      expect(runUserCommand).toHaveBeenCalledTimes(1);
    }
  );

  it("returns null for a warnings-only run so warnings never block a write", async () => {
    runUserCommand.mockResolvedValue({
      code: 0,
      stdout: "  3:1  warning  Unexpected console statement  no-console",
      stderr: ""
    });
    expect(await runQuickLintOnFile(ROOT, "src/app.ts")).toBeNull();
  });

  it("returns the output when eslint reports errors", async () => {
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: "  1:1  error  Parsing error: Unexpected token",
      stderr: ""
    });
    expect(await runQuickLintOnFile(ROOT, "src/app.ts")).toContain("error");
  });
});

describe("a failing test run", () => {
  async function testProject(): Promise<string> {
    const root = await makeTempDir("mokun-lint-tests-");
    await mkdir(path.join(root, "node_modules", ".bin"), { recursive: true });
    await writeFile(
      path.join(root, "node_modules", ".bin", "fixture-runner"),
      "#!/bin/sh\n",
      "utf8"
    );
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "fixture-app", scripts: { test: "fixture-runner" } }),
      "utf8"
    );
    return root;
  }

  it("keeps the end of a long log, where the verdict is, and excerpts it", async () => {
    const passed = Array.from({ length: 300 }, (_, i) => ` PASS  src/units/unit-${i}.spec.ts`);
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: [...passed, "", "Error: connect ECONNREFUSED 127.0.0.1:5432"].join("\n"),
      stderr: ""
    });

    const result = await runProjectTests(await testProject());

    expect(result.success).toBe(false);
    expect(result.output.endsWith("ECONNREFUSED 127.0.0.1:5432")).toBe(true);
    expect(result.output.length).toBeLessThan(2_600);
    expect(result.evidence?.endsWith("ECONNREFUSED 127.0.0.1:5432")).toBe(true);
    expect(result.evidence).not.toContain("\n");
  });

  it("carries no excerpt when the run passed", async () => {
    runUserCommand.mockResolvedValue({ code: 0, stdout: "all green", stderr: "" });
    const result = await runProjectTests(await testProject());
    expect(result).toMatchObject({ success: true, output: "all green" });
    expect(result.evidence).toBeUndefined();
  });

  it("marks a runner that could not start as unavailable, not as a failure", async () => {
    runUserCommand.mockResolvedValue(null);
    const result = await runProjectTests(await testProject());
    expect(result).toMatchObject({
      success: true,
      skipped: true,
      unavailable: true,
      skipReason: "npm-test unavailable"
    });
  });
});

describe("tools that are not installed", () => {
  it("skips eslint as unavailable when no binary resolves, without spawning", async () => {
    const result = await runEslint(await projectWithBins(), ["src/app.ts"]);
    expect(result).toMatchObject({ success: true, skipped: true, unavailable: true });
    expect(runUserCommand).not.toHaveBeenCalled();
  });

  it("skips the test script when its program is not installed", async () => {
    const root = await makeTempDir("mokun-lint-nobin-");
    await mkdir(path.join(root, "node_modules"), { recursive: true });
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { test: "vitest-missing-tool run --passWithNoTests" } }),
      "utf8"
    );
    const result = await runProjectTests(root);
    expect(result).toMatchObject({ success: true, skipped: true });
    expect(result.skipReason).toContain("vitest-missing-tool is not installed");
    expect(runUserCommand).not.toHaveBeenCalled();
  });

  it("treats the shell's command-not-found status as not checked, a real failure as a failure", async () => {
    const root = await makeTempDir("mokun-lint-127-");
    await mkdir(path.join(root, "node_modules", ".bin"), { recursive: true });
    await writeFile(path.join(root, "node_modules", ".bin", "runner"), "#!/bin/sh\n", "utf8");
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { test: "runner && runner" } }),
      "utf8"
    );
    runUserCommand.mockResolvedValue({ code: 127, stdout: "", stderr: "sh: 1: vitest: not found" });
    expect(await runProjectTests(root)).toMatchObject({
      success: true,
      skipped: true,
      unavailable: true
    });
    runUserCommand.mockResolvedValue({ code: 1, stdout: "1 failed", stderr: "" });
    expect(await runProjectTests(root)).toMatchObject({ success: false });
  });
});

describe("the package audit", () => {
  async function packageWith(manifest: object, withModules: boolean): Promise<string> {
    const root = await makeTempDir("mokun-lint-audit-");
    await writeFile(path.join(root, "package.json"), JSON.stringify(manifest), "utf8");
    if (withModules) await mkdir(path.join(root, "node_modules"), { recursive: true });
    return root;
  }

  it("audits a package that declares dependencies, whichever libraries they are", async () => {
    const root = await packageWith(
      { name: "rechnung", type: "module", dependencies: { dayjs: "^1.11.23" } },
      true
    );
    runUserCommand.mockResolvedValue({ code: 0, stdout: auditReport(0), stderr: "" });
    const result = await runPackageAudit(root);
    expect(result).toMatchObject({ check: "audit", success: true });
    expect(result.skipped).toBeUndefined();
    expect(runUserCommand).toHaveBeenCalled();
  });

  const manifest = { name: "rechnung", dependencies: { dayjs: "^1.11.23" } };
  const auditReport = (high: number): string =>
    JSON.stringify({ metadata: { vulnerabilities: { high, critical: 0 } } });

  it("does not count a run without a report as a pass or a finding", async () => {
    const root = await packageWith(manifest, true);
    runUserCommand.mockResolvedValue({
      code: 1,
      stdout: JSON.stringify({ error: { code: "ENOLOCK", summary: "needs a lockfile" } }),
      stderr: ""
    });
    const result = await runPackageAudit(root);
    expect(result).toMatchObject({ success: true, skipped: true, unavailable: true });
    expect(result.skipReason).toContain("ENOLOCK");
  });

  it("fails on high advisories the report counts", async () => {
    const root = await packageWith(manifest, true);
    runUserCommand.mockResolvedValue({ code: 1, stdout: auditReport(2), stderr: "" });
    expect(await runPackageAudit(root)).toMatchObject({ success: false });
  });

  async function yarnProject(version: string, code: number, stdout: string): Promise<string> {
    const root = await packageWith(manifest, true);
    await writeFile(path.join(root, "yarn.lock"), "", "utf8");
    runUserCommand.mockImplementation(async (_command: string, args: string[]) =>
      args[0] === "--version"
        ? { code: 0, stdout: `${version}\n`, stderr: "" }
        : { code, stdout, stderr: "" }
    );
    return root;
  }

  it("reads Yarn 1's summary, not its severity bit mask", async () => {
    const summary = JSON.stringify({
      type: "auditSummary",
      data: { vulnerabilities: { low: 3, high: 0, critical: 0 } }
    });
    const result = await runPackageAudit(await yarnProject("1.22.22", 2, summary));
    expect(result).toMatchObject({ success: true });
    expect(result.skipped).toBeUndefined();
    expect(runUserCommand.mock.calls.at(-1)?.[1]).toEqual(["audit", "--level", "high", "--json"]);
  });

  it("asks later Yarn through `yarn npm audit`", async () => {
    const advisory = JSON.stringify({ value: "leftpad", children: { Severity: "critical" } });
    const result = await runPackageAudit(await yarnProject("4.5.0", 1, advisory));
    expect(result).toMatchObject({ success: false });
    expect(runUserCommand.mock.calls.at(-1)?.[1]?.slice(0, 2)).toEqual(["npm", "audit"]);
  });

  it("leaves a later Yarn run that could not reach the registry unchecked", async () => {
    const root = await yarnProject("4.5.0", 1, "");
    expect(await runPackageAudit(root)).toMatchObject({ skipped: true, unavailable: true });
  });

  it("marks a package without dependencies as having nothing to audit", async () => {
    const root = await packageWith({ name: "rechnung", scripts: { test: "node --test" } }, false);
    const result = await runPackageAudit(root);
    expect(result).toMatchObject({ skipped: true, notApplicable: true });
    expect(runUserCommand).not.toHaveBeenCalled();
  });
});

describe("typecheck without a tsconfig", () => {
  it("has nothing to check for JavaScript, but leaves TypeScript open", async () => {
    const root = await makeTempDir("mokun-lint-tsc-");
    expect(await runTypecheck(root, ["src/server.js"])).toMatchObject({
      skipped: true,
      notApplicable: true
    });
    const typescript = await runTypecheck(root, ["src/app.ts"]);
    expect(typescript.skipped).toBe(true);
    expect(typescript.notApplicable).toBeUndefined();
    expect((await runTypecheck(root)).notApplicable).toBeUndefined();
  });
});

describe("typecheck with a tsconfig", () => {
  it("reports unavailable instead of fetching TypeScript when none is installed", async () => {
    const root = await makeTempDir("mokun-lint-tsc-");
    await writeFile(path.join(root, "tsconfig.json"), "{}", "utf8");
    runUserCommand.mockClear();
    expect(await runTypecheck(root, ["src/app.ts"])).toMatchObject({
      skipped: true,
      skipReason: expect.stringContaining("unavailable")
    });
    expect(runUserCommand).not.toHaveBeenCalled();
  });
});

describe("typecheck of a solution tsconfig", () => {
  it("builds the referenced projects instead of passing on an empty file list", async () => {
    const root = await projectWithBins("tsc");
    await writeFile(
      path.join(root, "tsconfig.json"),
      '{ "files": [], "references": [{ "path": "./app" }] }',
      "utf8"
    );
    runUserCommand.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === "--showConfig") {
        return {
          code: 0,
          stdout: '{"compilerOptions":{},"references":[{"path":"./app"}]}',
          stderr: ""
        };
      }
      return args[0] === "-b"
        ? { code: 1, stdout: "app/a.ts(1,7): error TS2322: bad type", stderr: "" }
        : { code: 0, stdout: "", stderr: "" };
    });
    const result = await runTypecheck(root, ["app/a.ts"]);
    expect(result.success).toBe(false);
    expect(result.output).toContain("TS2322");
  });
});

describe("tests scoped to the files a caller named", () => {
  async function pytestProject(): Promise<string> {
    const root = await makeTempDir("mokun-lint-pytest-");
    const bin = path.join(root, ".venv", "bin");
    await mkdir(bin, { recursive: true });
    await writeFile(path.join(bin, "pytest"), "#!/bin/sh\n", { mode: 0o755 });
    await mkdir(path.join(root, "tests"), { recursive: true });
    await writeFile(path.join(root, "pyproject.toml"), "[tool.pytest.ini_options]\n", "utf8");
    await writeFile(path.join(root, "tests", "test_calc.py"), "", "utf8");
    await writeFile(path.join(root, "tests", "test_other.py"), "", "utf8");
    return root;
  }

  const lastRunArgs = (): string[] => runUserCommand.mock.calls.at(-1)?.[1] as string[];

  it("runs only the related tests and says which scope ran", async () => {
    runUserCommand.mockResolvedValue({ code: 0, stdout: "1 passed", stderr: "" });
    const result = await runProjectTests(await pytestProject(), ["src/calc.py"]);
    expect(lastRunArgs()).toEqual(["-q", "tests/test_calc.py"]);
    expect(result).toMatchObject({ success: true });
    expect(result.output).toBe("pytest-related (affected tests)\n1 passed");
  });

  it("runs a named test file itself", async () => {
    await runProjectTests(await pytestProject(), ["tests/test_other.py"]);
    expect(lastRunArgs()).toEqual(["-q", "tests/test_other.py"]);
  });

  it("runs the whole suite when no paths are named", async () => {
    runUserCommand.mockResolvedValue({ code: 0, stdout: "all", stderr: "" });
    const result = await runProjectTests(await pytestProject());
    expect(lastRunArgs()).not.toContain("tests/test_calc.py");
    expect(result.output).toBe("all");
  });

  it("counts a pytest run that collected nothing as no tests, not a failure", async () => {
    runUserCommand.mockResolvedValue({ code: 5, stdout: "no tests ran", stderr: "" });
    const result = await runProjectTests(await pytestProject());
    expect(result).toMatchObject({ success: true, skipped: true, notApplicable: true });
  });

  it("does not run pytest through a virtualenv that lacks it", async () => {
    const root = await makeTempDir("mokun-lint-nopytest-");
    const bin = path.join(root, ".venv", "bin");
    await mkdir(bin, { recursive: true });
    await writeFile(path.join(bin, "python"), "#!/bin/sh\n", { mode: 0o755 });
    await writeFile(path.join(root, "pyproject.toml"), "[project]\n", "utf8");
    const result = await runProjectTests(root);
    expect(result).toMatchObject({ success: true, skipped: true });
    expect(runUserCommand).not.toHaveBeenCalled();
  });

  it("does not narrow tests by lint paths that were not requested", async () => {
    runUserCommand.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
    const root = await pytestProject();
    await runProjectChecks({ workspaceRoot: root, paths: ["src/calc.py"], includeAudit: false });
    const testCall = runUserCommand.mock.calls.at(-1);
    expect(testCall?.[1]).not.toContain("tests/test_calc.py");
    await runProjectChecks({
      workspaceRoot: root,
      paths: ["src/calc.py"],
      testPaths: ["src/calc.py"],
      includeAudit: false
    });
    expect(lastRunArgs()).toEqual(["-q", "tests/test_calc.py"]);
  });
});
