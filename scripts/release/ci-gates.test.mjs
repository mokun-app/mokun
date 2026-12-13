import { describe, expect, it } from "vitest";
import { buildCiGates, summarizeCiGates } from "./ci-gates.mjs";
import { makeTempDir } from "@mokun/core/test-support";

describe("ci-gates", () => {
  it("fails when a required gate is not pass", () => {
    const gates = buildCiGates({
      env: {
        MOKUN_CHECK_PASSED: "true",
        MOKUN_BUILD_PASSED: "true",
        MOKUN_SWIFT_MACOS_PASSED: "false",
        MOKUN_SWIFT_GUIKIT_PASSED: "true",
        MOKUN_SWIFT_COMPANION_PASSED: "true",
        MOKUN_QUALITY_ARTIFACT_PASSED: "true"
      }
    });
    const summary = summarizeCiGates(gates);
    expect(summary.pass).toBe(false);
    expect(summary.blockingFailures.some((line) => line.includes("macOS Mokun"))).toBe(true);
  });

  it("marks observe-only gates as not required", () => {
    const gates = buildCiGates({
      env: {
        MOKUN_CHECK_PASSED: "true",
        MOKUN_BUILD_PASSED: "true",
        MOKUN_SWIFT_MACOS_PASSED: "true",
        MOKUN_SWIFT_GUIKIT_PASSED: "true",
        MOKUN_SWIFT_COMPANION_PASSED: "true",
        MOKUN_QUALITY_ARTIFACT_PASSED: "true",
        MOKUN_BUNDLE_FRESHNESS_PASSED: "true"
      },
      candidate: "candidate",
      results: Object.fromEntries(
        [
          "node-check",
          "node-build",
          "swift-macos",
          "swift-gui-kit",
          "swift-companion",
          "quality-artifact",
          "bundle-freshness",
          "signing-config"
        ].map((id) => [
          id,
          {
            candidate: "candidate",
            command: id.startsWith("swift-")
              ? ["bash", "scripts/release/swift-ci.sh"]
              : ["npm", "run", "release:prepare"],
            exitCode: 0,
            finishedAt: "2026-09-09T00:00:00Z"
          }
        ])
      ),
      qualityEvidence: {
        typesAndLint: { explicitAny: { product: 141 } },
        errors: { unexplainedEmptyCatches: { product: 14 } },
        testsAndCoverage: { coverage: { status: "unknown" } },
        unknown: [{ id: "flake-rate", reason: "not measured" }]
      }
    });
    const observe = gates.filter((gate) => !gate.required);
    expect(observe.length).toBeGreaterThanOrEqual(3);
    expect(observe.every((gate) => gate.required === false)).toBe(true);
    expect(summarizeCiGates(gates).pass).toBe(true);
  });
});

describe("CI producer evidence", () => {
  it("never accepts an advance true flag without a matching producer", () => {
    const gate = buildCiGates({ env: { MOKUN_CHECK_PASSED: "true" } }).find(
      (g) => g.id === "node-check"
    );
    expect(gate.status).toBe("unknown");
  });
  it.each([
    { candidate: "old", exitCode: 0 },
    { candidate: "current", exitCode: 1 },
    { candidate: "current", exitCode: null, signal: "SIGTERM" }
  ])("rejects stale, failed, and interrupted producers: %j", (result) => {
    const gate = buildCiGates({
      candidate: "current",
      env: { MOKUN_CHECK_PASSED: "true" },
      results: {
        "node-check": {
          command: ["npm", "run", "check"],
          finishedAt: "2026-09-09T00:00:00Z",
          ...result
        }
      }
    }).find((g) => g.id === "node-check");
    expect(gate.status).not.toBe("pass");
  });
});

it("records actual exit codes and invalidates receipts when source changes", async () => {
  const { writeFile, rm } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const path = await import("node:path");
  const { runGateProducer, writeCiGatesArtifact } = await import("./ci-gates.mjs");
  const root = await makeTempDir("mokun-gate-receipt-");
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    await writeFile(path.join(root, ".gitignore"), "artifacts/\n");
    execFileSync("git", ["add", ".gitignore"], { cwd: root });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--quiet",
        "-m",
        "fixture"
      ],
      { cwd: root }
    );
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { check: 'node -e "process.exit(0)"' } })
    );
    await expect(
      runGateProducer(root, ["node-check"], [process.execPath, "-e", "process.exit(0)"])
    ).rejects.toThrow(/mismatched/);
    expect(await runGateProducer(root, ["node-check"], ["npm", "run", "check"])).toBe(0);
    const status = async () =>
      (await writeCiGatesArtifact({ workspaceRoot: root, env: {} })).gates.find(
        (gate) => gate.id === "node-check"
      ).status;
    expect(await status()).toBe("pass");
    await writeFile(path.join(root, "source.ts"), "export const changed = true;\n");
    expect(await status()).toBe("unknown");
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { check: 'node -e "process.exit(2)"' } })
    );
    expect(await runGateProducer(root, ["node-check"], ["npm", "run", "check"])).toBe(2);
    expect(await status()).toBe("fail");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("derives the readiness checklist from actual gate receipts", async () => {
  const { readinessChecklist } = await import("./write-beta-readiness-artifact.mjs");
  expect(readinessChecklist({ gates: [] }).every((item) => !item.pass)).toBe(true);
  const gates = [
    "node-check",
    "node-build",
    "swift-macos",
    "swift-gui-kit",
    "swift-companion",
    "bundle-freshness",
    "signing-config"
  ].map((id) => ({ id, status: "pass" }));
  expect(readinessChecklist({ gates }).map((item) => item.pass)).toEqual([true, true, true, true]);
});
