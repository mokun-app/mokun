import { execFileSync } from "node:child_process";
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

describe("a small JavaScript project without tooling", () => {
  async function verifyRepo(
    files: Record<string, string>
  ): Promise<VerifyResult & { success: boolean; partial: boolean; summary: string }> {
    const root = await makeTempDir("mokun-verify-untooled-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await writeFile(path.join(root, rel), content, "utf8");
    }
    return JSON.parse(await workspaceProjectVerify({ workspaceRoot: root }));
  }
  const manifest = (extra = {}): string =>
    JSON.stringify({ name: "garden", scripts: { start: "node server.mjs" }, ...extra });

  it("passes on the syntax check: checks that do not apply are no gap", async () => {
    const result = await verifyRepo({
      "package.json": manifest(),
      "server.mjs": "export const beds = ['north'];\n"
    });
    expect(result.checks.find((c) => c.check === "node-syntax")).toMatchObject({ success: true });
    expect(result).toMatchObject({ success: true, partial: false });
  });

  it("fails on a script node cannot read", async () => {
    const result = await verifyRepo({
      "package.json": manifest(),
      "server.mjs": "export const beds = [;\n"
    });
    expect(result).toMatchObject({ success: false, partial: false });
  });

  it("names TypeScript nothing checked", async () => {
    const result = await verifyRepo({
      "package.json": manifest(),
      "server.ts": "export const beds: string[] = ['north'];\n"
    });
    expect(result).toMatchObject({ success: false, partial: true });
    expect(result.summary).toContain("typecheck (no tsconfig.json)");
  });

  it("leaves the source of a package with dependencies to its own tools", async () => {
    const result = await verifyRepo({
      "package.json": manifest(),
      "app/package.json": manifest({ dependencies: { "ui-kit": "1.0.0" } }),
      "app/view.js": "export const View = () => <p>north</p>;\n"
    });
    expect(result.checks.some((c) => c.check === "node-syntax")).toBe(false);
  });
});
