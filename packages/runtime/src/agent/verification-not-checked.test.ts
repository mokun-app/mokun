import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the spawn plane answers for the project's test command. */
const testCommand: { outcome: { code: number; stdout: string; stderr: string } | null } = {
  outcome: null
};
vi.mock("../platform/run-user-command.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform/run-user-command.js")>()),
  runUserCommandDetailed: async () => ({ result: testCommand.outcome, timedOut: false })
}));
vi.mock("../tools/runnable-gate.js", () => ({ runStackRunnableChecks: async () => [] }));

const { runHarnessAutoVerification } = await import("./harness-auto-verify.js");
const { createQaGateState } = await import("./qa-gate.js");
const { buildStructuredVerificationControl, renderVerificationEnablementControl } =
  await import("./verification-enablement.js");

async function fixtureProject(): Promise<string> {
  const root = await makeTempDir("mokun-not-checked-");
  await mkdir(path.join(root, "node_modules", ".bin"), { recursive: true });
  await writeFile(path.join(root, "node_modules", ".bin", "fixture-runner"), "", "utf8");
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "fixture-app",
      scripts: { test: "fixture-runner" },
      dependencies: { react: "18.0.0" }
    }),
    "utf8"
  );
  await writeFile(path.join(root, "src", "app.ts"), "export const answer = 42;\n", "utf8");
  return root;
}

async function finalVerifyNudge(root: string) {
  const report = await runHarnessAutoVerification({
    workspaceRoot: root,
    changedFiles: ["src/app.ts"],
    state: createQaGateState(),
    milestone: "final",
    registryToolNames: ["workspace_verify_project"],
    explicitChecks: ["workspace_verify_project"]
  });
  const control = buildStructuredVerificationControl({
    report,
    summary: "Final auto-verification found remaining failures."
  });
  return { report, control, text: renderVerificationEnablementControl(control, "local_fragile") };
}

/** A runner log in chronological order: many passed specs first, the verdict last. */
function runnerLog(verdict: string[]): string {
  const passed = Array.from({ length: 120 }, (_, i) => ` PASS  src/widgets/widget-${i}.spec.ts`);
  return [...passed, "", ...verdict].join("\n");
}

beforeEach(() => {
  testCommand.outcome = null;
});

describe("a required check that could not run", () => {
  it("is named in the nudge with its recorded reason, not as a passed spec to focus on", async () => {
    testCommand.outcome = null;
    const { report, control, text } = await finalVerifyNudge(await fixtureProject());

    const result = report.results[0]!;
    expect(result.success).toBe(false);
    expect(result.notChecked).toContainEqual({ check: "test", reason: "npm-test unavailable" });
    expect(result.notChecked).toContainEqual({ check: "typecheck", reason: "no tsconfig.json" });
    expect(control.evidenceLines).toContain(
      "workspace_verify_project: not run — test: npm-test unavailable"
    );
    expect(text).not.toContain("PASS");
    expect(text).not.toContain("Focus path");
    expect(control.targets).toEqual([]);
    expect(control.notChecked).toBe(true);
  });

  it("keeps one fingerprint across reruns so the repeated outcome is recognised as stalled", async () => {
    const root = await fixtureProject();
    const first = await finalVerifyNudge(root);
    const second = await finalVerifyNudge(root);
    expect(second.control.fingerprint.key).toBe(first.control.fingerprint.key);
  });
});

describe("a runner that exited with a failing status", () => {
  it("shows the end of its log, where the verdict is, and no spec as focus", async () => {
    testCommand.outcome = {
      code: 1,
      stdout: runnerLog([
        "Error: connect ECONNREFUSED 127.0.0.1:5432",
        "    at TCPConnectWrapper.afterConnect (node:net:1611:16)",
        "    at Object.connect (fixture-db-client/lib/client.js:132:11)",
        "    at setupDatabase (tests/e2e/global-setup.ts:14:3)",
        "Tests: 1 failed, 120 passed"
      ]),
      stderr: ""
    };
    const { report, control, text } = await finalVerifyNudge(await fixtureProject());

    expect(report.results[0]!.notChecked).toBeUndefined();
    expect(control.evidenceLines.join("\n")).toContain("ECONNREFUSED");
    expect(text).toContain("ECONNREFUSED");
    expect(control.evidenceLines[0]).toMatch(/Tests: 1 failed, 120 passed$/);
    expect(text).not.toContain("Focus path");
    expect(control.targets).toEqual([]);
    expect(control.mode.requiredNextAction).toBe("fix_verification_failures");
  });
});
