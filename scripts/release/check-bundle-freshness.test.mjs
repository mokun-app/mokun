import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import {
  auditViolations,
  buildLiveAuditStage,
  checkTierCompleteness,
  comparePinDrift
} from "./check-bundle-freshness.mjs";
import { compareBundleLockManifest, repoRoot } from "../lib/bundle-dep-registry.mjs";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("check-bundle-freshness", () => {
  const root = repoRoot(import.meta.url);

  it("detects a staging lock that predates or outlives runtime dependencies", () => {
    const lock = {
      packages: {
        "node_modules/@mokun/runtime": {
          dependencies: { "@mokun/core": "0.1.0", ajv: "8.0.0", gone: "1.0.0" }
        },
        "node_modules/ajv": { version: "8.0.0" },
        "node_modules/gone": { version: "1.0.0" }
      }
    };
    const errors = compareBundleLockManifest(
      { dependencies: { "@mokun/core": "0.1.0", ajv: "8.0.0", "new-dep": "1.0.0" } },
      lock
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^new-dep: declared in .* but missing from/);
    expect(errors[1]).toMatch(/^gone: in .* but no longer declared/);
    expect(
      compareBundleLockManifest({ dependencies: { ajv: "8.0.0", gone: "1.0.0" } }, lock)
    ).toEqual([]);
  });

  it("detects pin drift against staging lock versions", () => {
    const errors = comparePinDrift(
      { packages: { exceljs: { version: "4.4.0", integrity: null, tier: "A" } } },
      { exceljs: "4.3.0" }
    );
    expect(errors.some((e) => e.includes("exceljs"))).toBe(true);
  });

  it("fails tier completeness for unknown bundled packages", () => {
    const dir = makeTempDirSync("mokun-tier-");
    try {
      mkdirSync(path.join(dir, "scripts"), { recursive: true });
      mkdirSync(path.join(dir, "packages/runtime"), { recursive: true });
      writeFileSync(
        path.join(dir, "scripts/bundle-dep-tiers.json"),
        JSON.stringify({ packages: [{ name: "ajv", tier: "C" }] })
      );
      writeFileSync(
        path.join(dir, "packages/runtime/package.json"),
        JSON.stringify({ dependencies: { ajv: "1.0.0", "missing-tier-pkg": "1.0.0" } })
      );
      writeFileSync(
        path.join(dir, "scripts/bundle-package-lock.json"),
        JSON.stringify({
          packages: {
            "node_modules/ajv": { version: "1.0.0" },
            "node_modules/missing-tier-pkg": { version: "1.0.0" }
          }
        })
      );
      const errors = checkTierCompleteness(dir);
      expect(errors.some((e) => e.includes("missing-tier-pkg"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags high/critical direct CVE advisories", () => {
    const direct = new Set(["exceljs"]);
    const auditJson = {
      advisories: {
        1: {
          severity: "high",
          title: "test advisory",
          module_name: "exceljs",
          via: [{ name: "exceljs" }]
        }
      }
    };
    const { high, critical } = auditViolations(auditJson, direct);
    expect(high.length + critical.length).toBeGreaterThan(0);
  });

  it("reports prod dependency count from audit metadata for the dead-audit sanity", () => {
    const { prodDependencyCount } = auditViolations(
      { advisories: {}, metadata: { dependencies: { prod: 438 } } },
      new Set()
    );
    expect(prodDependencyCount).toBe(438);
    expect(auditViolations({ advisories: {} }, new Set()).prodDependencyCount).toBeNull();
  });

  it("builds a live audit stage from the staging lock without workspace links", () => {
    const dir = makeTempDirSync("mokun-live-stage-");
    try {
      mkdirSync(path.join(dir, "scripts"), { recursive: true });
      writeFileSync(
        path.join(dir, "scripts/bundle-package-lock.json"),
        JSON.stringify({
          lockfileVersion: 3,
          packages: {
            "": {
              name: "@mokun/host",
              dependencies: {
                "@mokun/runtime": "file:packages/runtime",
                exceljs: "4.4.0"
              },
              optionalDependencies: { playwright: "1.62.1" }
            },
            "node_modules/@mokun/runtime": { resolved: "file:packages/runtime", version: "0.1.0" },
            "node_modules/exceljs": { version: "4.4.0", integrity: "sha512-x" },
            "node_modules/playwright": { version: "1.62.1", optional: true },
            "node_modules/some-dev-only": { version: "9.9.9", dev: true }
          }
        })
      );
      writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ overrides: { exceljs: { uuid: "9.0.0" } } })
      );
      const stage = buildLiveAuditStage(dir);
      try {
        const pkg = JSON.parse(readFileSync(path.join(stage, "package.json"), "utf8"));
        // the monorepo's overrides reach the audited tree like the shipped one
        expect(pkg.overrides).toEqual({ exceljs: { uuid: "9.0.0" } });
        // file: links dropped, root deps kept, hoisted non-root non-dev kept,
        // dev-only entries excluded
        expect(pkg.dependencies).toEqual({
          exceljs: "4.4.0",
          playwright: "1.62.1"
        });
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("normalizes npm audit v2 vulnerabilities with string and object via entries", () => {
    const result = auditViolations(
      {
        auditReportVersion: 2,
        vulnerabilities: {
          direct: {
            name: "direct",
            severity: "critical",
            isDirect: true,
            via: ["advisory-name"]
          },
          transitive: {
            name: "transitive",
            severity: "high",
            isDirect: false,
            via: [{ source: 42, title: "transitive advisory", severity: "high" }]
          }
        }
      },
      new Set(["direct"])
    );
    expect(result.critical).toHaveLength(1);
    expect(result.transitive).toEqual(["transitive: high (transitive advisory)"]);
  });

  it("rejects unknown or malformed audit reports instead of treating them as clean", () => {
    expect(() => auditViolations({}, new Set())).toThrow(/unknown|incomplete/i);
    expect(() =>
      auditViolations({ auditReportVersion: 2, vulnerabilities: [] }, new Set())
    ).toThrow(/vulnerabilities/);
  });

  it.each([
    { auditReportVersion: 2, vulnerabilities: { broken: {} } },
    { auditReportVersion: 2, vulnerabilities: { broken: { severity: "unknown" } } },
    { auditReportVersion: 99, advisories: {} },
    { auditReportVersion: "2", advisories: {} },
    { advisories: { broken: {} } },
    { advisories: { broken: { severity: "high" } } }
  ])("fails closed for incomplete entries and unsupported versions: %j", (report) => {
    expect(() => auditViolations(report, new Set())).toThrow();
  });

  it.each([
    { auditReportVersion: 2, vulnerabilities: {} },
    { auditReportVersion: 1, advisories: {} },
    { advisories: {} }
  ])("accepts empty reports in supported formats: %j", (report) => {
    expect(auditViolations(report, new Set())).toEqual({
      high: [],
      critical: [],
      transitive: [],
      prodDependencyCount: null
    });
  });

  it("keeps fixture classification identical to normal parsing", () => {
    const report = {
      auditReportVersion: 2,
      vulnerabilities: {
        example: { name: "example", severity: "high", isDirect: false, via: ["root"] }
      }
    };
    expect(auditViolations(report, new Set(), { auditFixture: "fixture" })).toEqual(
      auditViolations(report, new Set())
    );
  });

  it("passes tier completeness for the committed registry", () => {
    expect(checkTierCompleteness(root)).toEqual([]);
  });
});
