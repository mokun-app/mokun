import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { PostEditDiagnosticResult } from "./post-edit-diagnostics.js";

const results = new Map<string, PostEditDiagnosticResult>();

vi.mock("./post-edit-diagnostics.js", () => ({
  isDiagnosable: () => true,
  analyzeSourceDiagnostics: async (_root: string, _path: string, text: string) =>
    results.get(text) ?? {
      report: null,
      errorCount: 0,
      warningCount: 0,
      fingerprint: "",
      lspFresh: true
    }
}));

const { CodeRepairSession } = await import("./code-repair-session.js");

function diagnostics(
  errorCount: number,
  lspFresh: boolean,
  syntaxErrorCount = 0
): PostEditDiagnosticResult {
  return {
    report: errorCount > 0 ? `main.go:3:1: error: undefined: x` : null,
    errorCount,
    syntaxErrorCount,
    warningCount: 0,
    fingerprint: errorCount > 0 ? `fp-${errorCount}` : "",
    lspFresh
  };
}

describe("diagnostic rollback requires fresh language-server answers", () => {
  const before = "package main\n";
  const after = "package main\nfunc f() { x }\n";
  let root = "";

  beforeEach(async () => {
    results.clear();
    root = await makeTempDir("mokun-repair-fresh-");
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "main.go"), after, "utf8");
  });

  async function evaluate() {
    const session = new CodeRepairSession();
    return session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: "main.go",
      preWriteContent: before,
      postWriteContent: after
    });
  }

  it("does not roll back when the baseline came from a cold server", async () => {
    results.set(before, diagnostics(0, false));
    results.set(after, diagnostics(2, true));
    const result = await evaluate();
    expect(result.rolledBack).toBe(false);
    expect(result.suffix).toContain("[DIAGNOSTICS]");
    expect(result.suffix).not.toContain("ROLLBACK");
    await expect(readFile(path.join(root, "main.go"), "utf8")).resolves.toBe(after);
  });

  it("does not roll back when the post-write answer is not fresh", async () => {
    results.set(before, diagnostics(0, true));
    results.set(after, diagnostics(1, false));
    expect((await evaluate()).rolledBack).toBe(false);
  });

  it("keeps an edit that only adds type errors and reports the delta", async () => {
    results.set(before, diagnostics(0, true));
    results.set(after, diagnostics(8, true));
    const result = await evaluate();
    expect(result.rolledBack).toBe(false);
    expect(result.suffix).toContain("errors 0 → 8");
    expect(result.suffix).not.toContain("ROLLBACK");
    // One voice for the edit: the delta rides on the fix request, not beside it.
    expect(result.suffix).not.toContain("[DIAGNOSTICS DELTA]");
    expect(result.suffix.match(/\[DIAGNOSTICS\]/g)).toHaveLength(1);
    await expect(readFile(path.join(root, "main.go"), "utf8")).resolves.toBe(after);
  });

  it("rolls back when the edit adds a syntax error", async () => {
    results.set(before, diagnostics(0, true));
    results.set(after, diagnostics(2, true, 2));
    const result = await evaluate();
    expect(result.rolledBack).toBe(true);
    await expect(readFile(path.join(root, "main.go"), "utf8")).resolves.toBe(before);
  });

  it("asks for no fix when the report holds only hints or errors the file already had", async () => {
    results.set(before, diagnostics(2, true));
    results.set(after, {
      report: "error main.go:3:1 undefined: x\nhint main.go:9:2 'y' is declared but never read",
      errorCount: 2,
      syntaxErrorCount: 0,
      warningCount: 0,
      fingerprint: "fp-2",
      lspFresh: true
    });
    expect((await evaluate()).suffix).not.toContain("[DIAGNOSTICS]");
    results.set(before, diagnostics(0, true));
    results.set(after, {
      report: "hint main.go:9:2 'y' is declared but never read",
      errorCount: 0,
      syntaxErrorCount: 0,
      warningCount: 0,
      fingerprint: "",
      lspFresh: true
    });
    expect((await evaluate()).suffix).not.toContain("[DIAGNOSTICS]");
  });

  it("lists only the error lines of a report with new errors", async () => {
    results.set(before, diagnostics(0, true));
    results.set(after, {
      report: "error main.go:3:1 undefined: x\nhint main.go:9:2 'y' is declared but never read",
      errorCount: 1,
      syntaxErrorCount: 0,
      warningCount: 0,
      fingerprint: "fp-1",
      lspFresh: true
    });
    const suffix = (await evaluate()).suffix;
    expect(suffix).toContain("undefined: x");
    expect(suffix).not.toContain("declared but never read");
  });
});
