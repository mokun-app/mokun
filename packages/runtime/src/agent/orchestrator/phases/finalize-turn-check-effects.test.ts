/** The ordered effects of the done-check and final-verification gates, per branch. */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

const h = vi.hoisted(() => ({ compile: "", report: null as unknown }));

vi.mock("../../../sandbox/run-user-command.js", () => ({
  runUserCommandDetailed: async () => ({
    result: {
      code: 1,
      stdout:
        "FAIL src/total.ts > adds up\n  at sum (src/total.ts:3:9)\n  at spec (src/total.test.ts:8:3)",
      stderr: ""
    },
    timedOut: false
  }),
  runWithUserCommandAbort: (_signal: unknown, run: () => unknown) => run()
}));
vi.mock("../../../tools/runnable-preflight.js", () => ({
  detectWorkspaceManifest: () => "package.json",
  workspaceRunnablePreflight: async () => h.compile
}));
vi.mock("../../../tools/project-test-affected.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveAffectedTestCommand: async () => ({
    command: "vitest",
    args: ["related"],
    label: "vitest-related",
    scope: "affected"
  })
}));
vi.mock("../../verification-router.js", () => ({
  buildOutstandingVerificationPlan: async () => ({ autoChecks: ["workspace_verify_project"] }),
  sliceRequiresBrowserVerification: () => false
}));
vi.mock("../../harness-auto-verify.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runHarnessAutoVerification: async () => h.report
}));

const { runDoneAttemptChecksGate } = await import("./finalize-turn-done-checks.js");
const { runFinalVerificationTier } = await import("./finalize-turn-final-verification.js");
const { DRAFT, effectWorld } = await import("./finalize-turn-effects-test-support.js");

type World = ReturnType<typeof effectWorld>;

const PASSING = JSON.stringify({ success: true, summary: "ok" });
const BROKEN = JSON.stringify({
  success: false,
  summary: "tsc",
  findings: [{ message: "src/total.ts(1,1): error TS1005" }]
});

async function world(files: string[], streaming = false) {
  const workspaceRoot = await makeTempDir("mokun-gate-effects-");
  return effectWorld({ workspaceRoot, files, streaming });
}

const stopped = (blockedBy: string) => [
  expect.stringMatching(/^history assistant: /),
  "commit latch cleared",
  "trace verification_evidence:opt_out:harness_stop",
  "output restored",
  expect.stringMatching(/^turn_ended draft×1: .* \[unverified\]$/),
  `phase blocked ${blockedBy}`,
  "=> complete"
];

const takenBack = (code: string) => [
  `trace turn_discarded ${code}`,
  `draft discarded ${code} (visible)`,
  "output restored"
];

describe.each([
  {
    check: "project compile floor",
    compile: BROKEN,
    key: "stack_runnable_preflight",
    control: "project-compile",
    code: "project_compile_failed",
    phases: ["phase verifying project_compile", "phase verifying stack_runnable_preflight_baseline"]
  },
  {
    check: "affected tests",
    compile: PASSING,
    key: "affected_tests",
    control: "affected-tests",
    code: "affected_tests_failed",
    phases: ["phase verifying affected_tests", "phase verifying affected_tests_baseline"]
  }
])("done-check gate effects: $check", ({ compile, key, control, code, phases }) => {
  beforeEach(() => {
    h.compile = compile;
  });

  const step = (run: World) => run.effectsOf(() => runDoneAttemptChecksGate(run.gate));
  /** The gate's own effects, behind the check run that led to them. */
  const gateEffects = async (run: World) => {
    const lines = await step(run);
    return lines.slice(lines.indexOf(phases[1]!) + 1);
  };
  const steered = (attempt: number) => [
    `spend ${key} ${attempt}/3`,
    "arm verification_blocked",
    `control ${control} one-shot with-predicate`
  ];

  it("steers, then takes the draft back", async () => {
    const run = await world(["src/total.ts"]);
    const lines = await step(run);
    expect(lines).toEqual(expect.arrayContaining(phases));
    expect(lines.slice(lines.indexOf(phases[1]!) + 1)).toEqual([
      ...steered(1),
      ...takenBack(code),
      `=> retry ${key}`
    ]);
  });

  it("steers, then keeps a watched draft", async () => {
    const run = await world(["src/total.ts"], true);
    expect(await gateEffects(run)).toEqual([
      ...steered(1),
      `turn_ended draft×1: ${DRAFT}`,
      "commit latch cleared",
      `=> retry ${key}`
    ]);
  });

  it("stops without taking the draft back and prints it once, inside the stop", async () => {
    const run = await world(["src/total.ts"], true);
    const file = path.join(run.host.workspaceRoot, "src/total.ts");
    await mkdir(path.dirname(file), { recursive: true });
    // Every attempt changes the file and stays red.
    for (const attempt of [1, 2, 3]) {
      await writeFile(file, `export const attempt = ${attempt};\n`);
      await step(run);
    }
    await writeFile(file, "export const attempt = 4;\n");
    run.loopCtx.output.setAwaitingClientCommit(true);
    expect(await gateEffects(run)).toEqual([`denied ${key} 4/3`, ...stopped(key)]);
  });
});

describe("done-check gate effects when only tests changed", () => {
  it("delivers with a note and spends nothing", async () => {
    h.compile = PASSING;
    const run = await world(["src/total.test.ts"]);
    const lines = await run.effectsOf(() => runDoneAttemptChecksGate(run.gate));
    expect(lines.filter((line) => /^(spend|denied|control|arm) /.test(line))).toEqual([]);
    expect(lines.slice(-9)).toEqual([
      "draft discarded  (visible)",
      "output restored",
      expect.stringMatching(/^history system: /),
      "open work accepted",
      "trace verification_evidence:opt_out:structural_gates_only",
      "output restored",
      expect.stringMatching(/^turn_ended draft×1: /),
      "phase completing open_work_accepted_budget_spent",
      "=> complete"
    ]);
  });
});

describe("final verification gate effects", () => {
  const CHECK = "workspace_verify_project";
  const failed = (extra = {}) => ({
    milestone: "final",
    allPassed: false,
    message: "details",
    results: [
      { check: CHECK, success: false, summary: "boom", findings: [{ message: "x" }], ...extra }
    ]
  });

  beforeEach(() => {
    h.report = failed();
  });

  async function verification(streaming = false) {
    const run = await world(["src/total.ts"], streaming);
    run.loopCtx.resolveDoneGateEvidenceTier = async () => "major";
    run.loopCtx.resolveDoneGateEvidenceTierSync = () => "major";
    const gate = async () => {
      const lines = await run.effectsOf(() => runFinalVerificationTier(run.gate));
      return lines.slice(lines.indexOf("phase verifying qa_gate") + 1);
    };
    return { ...run, step: gate };
  }

  const steered = (attempt: number) => [
    `spend qa_global:final_auto_verify ${attempt}/2`,
    "arm verification_blocked",
    "control auto-verify with-predicate",
    "verified state cleared"
  ];

  it("arms, steers, clears the verified state, then takes the draft back", async () => {
    const run = await verification();
    expect(await run.step()).toEqual([
      ...steered(1),
      ...takenBack("verification_incomplete"),
      "=> retry qa_global:final_auto_verify"
    ]);
  });

  it("does the same around a watched draft, which stays", async () => {
    const run = await verification(true);
    expect(await run.step()).toEqual([
      ...steered(1),
      `turn_ended draft×1: ${DRAFT}`,
      "commit latch cleared",
      "=> retry qa_global:final_auto_verify"
    ]);
  });

  it("retires its control once the failed check passes", async () => {
    const run = await verification();
    await run.step();
    const entry = run.host.activeRunControls.get("auto-verify");
    expect(entry?.isResolved?.({} as never)).toBe(false);
    run.loopCtx.evidenceLedger.append({
      checkId: CHECK,
      checkVersion: "1",
      subject: [],
      outcome: "pass",
      summary: "green",
      identity: { epoch: "workspace", subjectHashes: {}, checkArgsHash: "spec" }
    });
    expect(entry?.isResolved?.({} as never)).toBe(true);
  });

  it("publishes the draft in a stop on the first attempt", async () => {
    const run = await verification(true);
    // Other subjects already used up the cross-subject cap.
    run.loopCtx.qaNudgeAbsoluteCounts.set("open_work", 6);
    expect(await run.step()).toEqual([
      "denied qa_global:final_auto_verify 1/2",
      ...stopped("qa_exhausted_status")
    ]);
  });

  it("drops the draft from a stop of a later attempt", async () => {
    const run = await verification();
    await run.step();
    await run.step();
    const lines = await run.step();
    expect(lines).toEqual([
      "denied qa_global:final_auto_verify 3/2",
      expect.stringMatching(/^history assistant: /),
      "commit latch cleared",
      "trace verification_evidence:opt_out:harness_stop",
      "output restored",
      expect.stringMatching(/^turn_ended draft×0: /),
      "phase blocked qa_exhausted_status",
      "=> complete"
    ]);
  });

  it("delivers unchecked parts with a note and spends nothing", async () => {
    h.report = failed({ notChecked: [{ check: "test", reason: "no runner installed" }] });
    const run = await verification();
    expect(await run.step()).toEqual([
      "open work note held",
      "trace turn_discarded undefined",
      "draft discarded  (visible)",
      "output restored",
      expect.stringMatching(/^history system: /),
      "open work accepted",
      "output restored",
      "=> null"
    ]);
  });
});
