import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

vi.mock("./linter-runner.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./linter-runner.js")>()),
  runProjectChecks: async () => [
    {
      check: "typecheck",
      success: true,
      output: "(no output)",
      durationMs: 800
    },
    {
      check: "eslint",
      success: true,
      skipped: true,
      skipReason: "eslint timed out (cut at 12000 ms (prior))",
      cut: "cut at 12000 ms (prior)",
      output: "",
      durationMs: 12_000
    }
  ]
}));
vi.mock("./runnable-gate.js", () => ({ runStackRunnableChecks: async () => [] }));

const { workspaceProjectVerify } = await import("./project-verifier.js");

interface VerifyResult {
  success: boolean;
  partial: boolean;
  summary: string;
  failed_checks: string[];
  skipped_checks: string[];
  checks: Array<{ check: string; skipped?: boolean; cut?: string }>;
}

async function verify(files: Record<string, string>): Promise<VerifyResult> {
  const root = await makeTempDir("mokun-verify-cut-");
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), content, "utf8");
  }
  return JSON.parse(
    await workspaceProjectVerify({
      workspaceRoot: root,
      includeTests: false,
      includeAudit: false,
      includeQualityScan: false
    })
  ) as VerifyResult;
}

describe("a check cut by its deadline", () => {
  it("is reported as not checked, never as a failure", async () => {
    const result = await verify({ "src/ok.ts": "export const ok = 1;\n" });

    expect(result.success).toBe(true);
    expect(result.partial).toBe(false);
    expect(result.failed_checks).not.toContain("eslint");
    expect(result.skipped_checks).toContain("eslint");
    expect(result.summary).toMatch(/not checked/i);
    expect(result.summary).toContain("eslint");
    expect(result.summary).toContain("cut at 12000 ms (prior)");
    expect(result.summary).not.toMatch(/fix errors/i);
    expect(result.checks.find((c) => c.check === "eslint")).toMatchObject({
      skipped: true,
      cut: "cut at 12000 ms (prior)"
    });
  });

  it("does not ask for tooling when the cut is the only thing missing", async () => {
    const result = await verify({
      "package.json": JSON.stringify({ name: "fixture", dependencies: { react: "18.0.0" } }),
      "src/ok.ts": "export const ok = 1;\n"
    });

    expect(result.partial).toBe(true);
    expect(result.success).toBe(false);
    expect(result.summary).toContain("cut by their time limit");
    expect(result.summary).not.toMatch(/install required tooling/i);
    expect(result.failed_checks).toEqual([]);
  });
});
