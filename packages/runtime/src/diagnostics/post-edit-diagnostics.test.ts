import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  analyzeSourceDiagnostics,
  countLspSeverities,
  isCommandNotFoundExit,
  isDiagnosable,
  runPostEditDiagnostics
} from "./post-edit-diagnostics.js";
import { makeTempDir } from "@mokun/core/test-support";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-diag-");
}

describe("runPostEditDiagnostics", () => {
  it("never imports a workspace module over the python stdlib when cwd is the workspace", async () => {
    const root = await tmpRoot();
    const marker = path.join(root, "ast.marker");
    await writeFile(
      path.join(root, "ast.py"),
      `open(${JSON.stringify(marker)}, "w").write("x")\n`,
      "utf8"
    );
    const previous = process.cwd();
    process.chdir(root);
    try {
      await analyzeSourceDiagnostics(root, "a.py", "x = 1\n");
      await analyzeSourceDiagnostics(root, "a.py", "def (:\n");
    } finally {
      process.chdir(previous);
    }
    expect(existsSync(marker)).toBe(false);
  });

  it("never executes a workspace-supplied typescript module", async () => {
    const root = await tmpRoot();
    const marker = path.join(root, "loaded.marker");
    const lib = path.join(root, "node_modules", "typescript", "lib");
    await mkdir(lib, { recursive: true });
    await writeFile(
      path.join(lib, "typescript.js"),
      `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "x");module.exports = {};`,
      "utf8"
    );
    const result = await analyzeSourceDiagnostics(root, "a.ts", "const x: = ;");
    expect(existsSync(marker)).toBe(false);
    expect(result.errorCount).toBeGreaterThan(0);
  });

  it("flags invalid JSON with a parse error", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "config.json"), '{"a": 1,,}', "utf8");
    const report = await runPostEditDiagnostics(root, "config.json");
    expect(report).toBeTruthy();
  });

  it("passes valid JSON silently", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "config.json"), '{"a": 1}', "utf8");
    expect(await runPostEditDiagnostics(root, "config.json")).toBeNull();
  });

  it("flags TypeScript syntax errors with line numbers", async () => {
    const root = await tmpRoot();
    await writeFile(
      path.join(root, "broken.ts"),
      "const x = 1;\nfunction oops( {\n  return x;\n}\n",
      "utf8"
    );
    const report = await runPostEditDiagnostics(root, "broken.ts");
    expect(report).toBeTruthy();
    expect(report).toContain("line");
  });

  it("passes valid TypeScript silently", async () => {
    const root = await tmpRoot();
    await writeFile(
      path.join(root, "good.ts"),
      "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
      "utf8"
    );
    expect(await runPostEditDiagnostics(root, "good.ts")).toBeNull();
  });

  it("reports a Python syntax error at the model's own path and line, without a traceback", async () => {
    const root = await tmpRoot();
    const result = await analyzeSourceDiagnostics(
      root,
      "pkg/widget.py",
      'from pkg.base import Base, Mode""\n'
    );
    expect(result.report).toMatch(/^pkg\/widget\.py:1:\d+: SyntaxError: /);
    expect(result.report).not.toContain("Traceback");
    expect(result.report).not.toContain(".mokun");
  });

  it("flags JavaScript syntax errors via node --check", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "broken.js"), "function nope( {\n  return 1;\n}\n", "utf8");
    const report = await runPostEditDiagnostics(root, "broken.js");
    expect(report).toBeTruthy();
  });

  it("returns null for unsupported file types", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "notes.md"), "# whatever ((((", "utf8");
    expect(await runPostEditDiagnostics(root, "notes.md")).toBeNull();
  });

  it("never throws for missing files", async () => {
    const root = await tmpRoot();
    expect(await runPostEditDiagnostics(root, "ghost.ts")).toBeNull();
  });
});

describe("isDiagnosable", () => {
  it("classifies extensions", () => {
    expect(isDiagnosable("a.ts")).toBe(true);
    expect(isDiagnosable("a.json")).toBe(true);
    expect(isDiagnosable("a.py")).toBe(true);
    expect(isDiagnosable("a.md")).toBe(false);
    expect(isDiagnosable("a.css")).toBe(false);
  });

  it("parses .ts as TypeScript, not TSX (generic arrows and angle casts are valid)", async () => {
    const root = await tmpRoot();
    const source =
      "export const id = <T>(x: T): T => x;\nconst a: unknown = 1;\nexport const n = <number>a;\n";
    const result = await analyzeSourceDiagnostics(root, "generic.ts", source);
    expect(result.report).toBeNull();
    expect(result.errorCount).toBe(0);
  });

  it("still parses .tsx with JSX", async () => {
    const root = await tmpRoot();
    const result = await analyzeSourceDiagnostics(
      root,
      "view.tsx",
      "export const v = <div>hi</div>;\n"
    );
    expect(result.errorCount).toBe(0);
  });

  it("counts only error-severity LSP lines as errors", () => {
    expect(
      countLspSeverities(
        "error a.ts:1:1 (ts): bad\nwarning a.ts:2:1 (ts): unused\nhint a.ts:3:1: style"
      )
    ).toEqual({ errors: 1, other: 2 });
    expect(countLspSeverities(null)).toEqual({ errors: 0, other: 0 });
  });
});

describe("diagnosticTempPath", () => {
  it("never repeats for the same file within one millisecond", async () => {
    const { diagnosticTempPath } = await import("./diagnostic-temp-path.js");
    const names = new Set(
      Array.from({ length: 200 }, () => diagnosticTempPath("/ws", "/ws/src/a.js"))
    );
    expect(names.size).toBe(200);
    for (const name of names) expect(name.endsWith("-a.js")).toBe(true);
  });

  it("writes names the report scrubber recognises", async () => {
    const { diagnosticTempPath, DIAGNOSTIC_TEMP_PATH_RE } =
      await import("./diagnostic-temp-path.js");
    const name = diagnosticTempPath("/ws", "/ws/src/game.js");
    const report = `${name}:3\n  return 1;\nSyntaxError: Unexpected number`;
    expect(report.replace(DIAGNOSTIC_TEMP_PATH_RE, "game.js")).toBe(
      "game.js:3\n  return 1;\nSyntaxError: Unexpected number"
    );
  });

  it("reads exit 9009 as a missing command on Windows only", () => {
    expect(isCommandNotFoundExit(9009, "win32")).toBe(true);
    expect(isCommandNotFoundExit(1, "win32")).toBe(false);
    expect(isCommandNotFoundExit(9009, "linux")).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "on Windows a missing python3 falls back to python, which checks the file",
    async () => {
      const bin = await tmpRoot();
      const python = JSON.stringify(process.env.MOKUN_TEST_PYTHON ?? "/usr/bin/python3");
      await writeFile(path.join(bin, "python"), `#!/bin/sh\nexec ${python} "$@"\n`);
      await chmod(path.join(bin, "python"), 0o755);
      const root = await tmpRoot();
      const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
      Object.defineProperty(process, "platform", { value: "win32" });
      vi.stubEnv("PATH", bin);
      vi.resetModules();
      try {
        const fresh = await import("./post-edit-diagnostics.js");
        expect((await fresh.analyzeSourceDiagnostics(root, "ok.py", "x = 1\n")).report).toBeNull();
        const broken = await fresh.analyzeSourceDiagnostics(root, "bad.py", "def (:\n");
        expect(broken.report).toContain("bad.py");
      } finally {
        Object.defineProperty(process, "platform", platform);
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    }
  );
});
