import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { workspaceProjectVerify } from "./project-verifier.js";

interface VerifyResult {
  requested_checks?: string[];
  checks: Array<{ check: string; success: boolean; skipped?: boolean; output: string }>;
}

async function verifyStatic(files: Record<string, string>): Promise<VerifyResult> {
  const root = await makeTempDir("mokun-verify-applicability-");
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), content, "utf8");
  }
  const raw = await workspaceProjectVerify({
    workspaceRoot: root,
    profile: "full",
    includeTests: false,
    includeAudit: false,
    includeQualityScan: false
  });
  return JSON.parse(raw) as VerifyResult;
}

describe("profile=full requests only the checks that apply", () => {
  it("does not request web_smoke for a Python and Markdown project", async () => {
    const result = await verifyStatic({
      "app/main.py": "def main():\n    return 1\n",
      "docs/guide.md": "# Guide\n\nUsage notes.\n",
      "README.md": "# Fixture project\n"
    });
    expect(result.requested_checks).toBeDefined();
    expect(result.requested_checks).not.toContain("web_smoke");
    expect(result.checks.some((c) => c.check === "workspace_web_smoke")).toBe(false);
    expect(result.checks.some((c) => c.output.includes("No index.html found"))).toBe(false);
  });

  it("still requests web_smoke when the project has an HTML entry", async () => {
    const result = await verifyStatic({
      "index.html": "<!doctype html><html><body><h1>Fixture</h1></body></html>\n"
    });
    expect(result.requested_checks).toContain("web_smoke");
    const smoke = result.checks.find((c) => c.check === "workspace_web_smoke");
    expect(smoke).toBeDefined();
    expect(smoke!.output).not.toContain("No index.html found");
  });

  it("finds an HTML entry in a nested app folder", async () => {
    const result = await verifyStatic({
      "web/index.html": "<!doctype html><html><body>Nested</body></html>\n"
    });
    expect(result.requested_checks).toContain("web_smoke");
  });
});
