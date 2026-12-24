import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { workspacePackageSecurityCheck } from "./workspace-package-security-check.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("workspace-package-security-check", () => {
  it("skips when no package.json", () => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    const raw = workspacePackageSecurityCheck(root);
    const parsed = JSON.parse(raw) as { success: boolean };
    expect(parsed.success).toBe(true);
  });

  it("warns about a missing lockfile without failing the check", () => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { lodash: "4.17.21" } }, null, 2)
    );
    const parsed = JSON.parse(workspacePackageSecurityCheck(root)) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string }>;
    };
    expect(parsed.success).toBe(true);
    expect(parsed.findings).toEqual([
      expect.objectContaining({ rule: "missing-lockfile", severity: "warning" })
    ]);
  });

  it.each(["npm-shrinkwrap.json", "bun.lock", "bun.lockb"])("reads %s as a lockfile", (name) => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { a: "1.0.0" } })
    );
    writeFileSync(path.join(root, name), "");
    const parsed = JSON.parse(workspacePackageSecurityCheck(root)) as { findings: unknown[] };
    expect(parsed.findings).toEqual([]);
  });

  it("warns about a dependency name that resembles a squat without failing the check", () => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { typescripts: "1.0.0" } })
    );
    writeFileSync(path.join(root, "package-lock.json"), "{}");
    const parsed = JSON.parse(workspacePackageSecurityCheck(root)) as {
      success: boolean;
      findings: Array<{ rule: string; severity: string }>;
    };
    expect(parsed.success).toBe(true);
    expect(parsed.findings).toEqual([
      expect.objectContaining({ rule: "typosquat-risk", severity: "warning" })
    ]);
  });

  it("leaves version ranges alone", () => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { lodash: "^4.17.21" } }, null, 2)
    );
    writeFileSync(path.join(root, "package-lock.json"), "{}");
    const raw = workspacePackageSecurityCheck(root);
    const parsed = JSON.parse(raw) as { success: boolean; findings: Array<{ rule: string }> };
    expect(parsed.success).toBe(true);
    expect(parsed.findings).toEqual([]);
  });

  it("errors on suspicious lifecycle scripts", () => {
    const root = makeTempDirSync("mokun-pkg-sec-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify(
        {
          scripts: {
            postinstall: "node setup_bun.js"
          }
        },
        null,
        2
      )
    );
    writeFileSync(path.join(root, "package-lock.json"), "{}");
    const raw = workspacePackageSecurityCheck(root);
    const parsed = JSON.parse(raw) as { success: boolean; findings: Array<{ rule: string }> };
    expect(parsed.success).toBe(false);
    expect(parsed.findings.some((f) => f.rule === "suspicious-lifecycle-script")).toBe(true);
  });
});
