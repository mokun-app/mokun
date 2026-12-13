/**
 * Act-First Phase 10 — composition golden for hosted brownfield polish
 * (user polish → continue-until-done) plus the dual-soak contrast:
 * empty-folder greenfield still bootstraps; local-fragile prefix rules stay
 * owned by prefix-reuse / prepare-tools.monotonic (run those in the same soak).
 *
 * One *class*, not a product fixture: existing vanilla tree + polish language.
 * Do not encode a specific app, file, or model name as logic.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LoopTurnContext } from "../orchestrator/loop-turn-context.js";
import { filterRegularToolCalls } from "../orchestrator/tool-call-pre-guards.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { decideOpenWorkYield, shouldAcceptOpenWorkBySteer } from "../done-arbitration.js";
import { buildOpenWorkRecoveryMode } from "../orchestrator/recovery-mode.js";
import { getGuardDefinition } from "../policy/guard-registry.js";
import {
  applyThrashBumpToStrictness,
  resolveEffectiveGuardTier,
  resolveHarnessContextStrictness
} from "../harness-strictness.js";
import { ThrashStrictnessAccumulator } from "../thrash-strictness-accumulator.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const POLISH = "please use the impeccable skill to refine and fix and enhance the design";
const UNTIL_DONE =
  "please fix and implement all open slices, dont come back to me in between, just continue until done";

const HOSTED = {
  providerUrl: "https://api.edenai.run/v3",
  reliabilityTier: "capable" as const
};

const LOCAL_CAPABLE = {
  providerUrl: "http://127.0.0.1:1234",
  reliabilityTier: "capable" as const
};

const LOCAL_FRAGILE = {
  providerUrl: "http://127.0.0.1:1234",
  reliabilityTier: "fragile" as const
};

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function existingVanillaTree(): Promise<string> {
  const root = await makeTempDir("mokun-act-first-replay-");
  tmpDirs.push(root);
  await mkdir(path.join(root, "js"), { recursive: true });
  await mkdir(path.join(root, "css"), { recursive: true });
  await writeFile(
    path.join(root, "package.json"),
    JSON.stringify({ name: "vanilla-app" }) + "\n",
    "utf8"
  );
  await writeFile(path.join(root, "index.html"), "<!doctype html><title>app</title>\n", "utf8");
  await writeFile(path.join(root, "js/app.js"), "export {}\n", "utf8");
  await writeFile(path.join(root, "js/utils.js"), "export {}\n", "utf8");
  await writeFile(path.join(root, "css/styles.css"), "body{}\n", "utf8");
  await writeFile(path.join(root, "server.js"), "export {}\n", "utf8");
  return root;
}

function history(contents: string[]): ProviderMessage[] {
  return contents.map((content, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content
  }));
}

interface InterruptSnapshot {
  slicePlan: number;
  sliceQualityScan: number;
  greenfieldBootstrap: number;
  openWorkAcceptBySteer: number;
}

function snapshotInterrupts(ctx: LoopTurnContext): InterruptSnapshot {
  const slices = ctx.plan.slicePlanState?.slices ?? [];
  return {
    slicePlan: slices.length > 0 ? 1 : 0,
    sliceQualityScan: slices.some((s) =>
      s.requiredHarnessChecks?.includes("workspace_quality_scan")
    )
      ? 1
      : 0,
    greenfieldBootstrap: ctx.activeRecoveryMode?.kind === "greenfield_bootstrap" ? 1 : 0,
    openWorkAcceptBySteer: shouldAcceptOpenWorkBySteer({
      actClass: ctx.taskHarness.actClass,
      mode: buildOpenWorkRecoveryMode(["finish remaining polish"])
    })
      ? 1
      : 0
  };
}

/**
 * Bootstrap-forcing fails open in both regimes: however far the thrash bump
 * raised the scaffold tier, a hand-written manifest still runs — it carries a
 * steer, never a refusal (hand-written manifests stay legal).
 */
async function expectManifestWritePassesUnsteered(
  ctx: LoopTurnContext,
  workspaceRoot: string
): Promise<void> {
  const toolMessages: string[] = [];
  const steerNotes: string[] = [];
  const result = await filterRegularToolCalls({
    regularCalls: [
      {
        id: "manifest",
        type: "function",
        function: {
          name: "workspace_create",
          arguments: JSON.stringify({ path: "package.json", content: "{}" })
        }
      }
    ],
    spawnCallCount: 0,
    role: "main",
    loopCtx: ctx,
    preferredEditFormat: "replace",
    workspaceRoot,
    policyEngine: new HarnessPolicyEngine(),
    sink: {
      addToolMessage: (_id, content) => toolMessages.push(content),
      addSystemMessage: () => undefined,
      emitToolCall: () => undefined,
      emitToolResult: () => undefined,
      addSteerNote: (_id, note) => steerNotes.push(note),
      addStructuredControl: () => undefined,
      recordTurnFailed: () => undefined
    }
  });
  expect(result.regularCalls.map((tc) => tc.id)).toEqual(["manifest"]);
  expect(result.shouldContinueLoop).toBe(false);
  expect(toolMessages).toEqual([]);
  // A hand-written manifest is an ordinary action: the scaffold guidance lives
  // in the submit-start layer block / thrash RecoveryMode, never a call-time steer.
  expect(steerNotes).toEqual([]);
}

const ZERO_INTERRUPTS: InterruptSnapshot = {
  slicePlan: 0,
  sliceQualityScan: 0,
  greenfieldBootstrap: 0,
  openWorkAcceptBySteer: 0
};

describe("act-first replay golden (Phase 10)", () => {
  it("hosted brownfield polish then until-done does not arm the retired interrupt class", async () => {
    const workspaceRoot = await existingVanillaTree();
    const messages: string[] = [];

    const polish = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => history([POLISH]),
      addSystemMessage: (content) => messages.push(content),
      ...HOSTED
    });

    expect(polish.taskHarness.occupancy).toBe("existing");
    expect(polish.taskHarness.actClass).toBe("bounded_act");
    expect(polish.taskHarness.servingClass).toBe("hosted");
    expect(polish.taskHarness.greenfield).toBe(false);
    expect(snapshotInterrupts(polish)).toEqual(ZERO_INTERRUPTS);
    expect(messages.join("\n")).not.toContain("verify_before_edit");
    expect(messages.join("\n")).not.toContain("SLICE PLAN");
    expect(messages.join("\n")).not.toContain("GREENFIELD STACK BOOTSTRAP");
    expect(
      resolveEffectiveGuardTier({
        definition: getGuardDefinition("explore_budget"),
        servingClass: polish.taskHarness.servingClass
      })
    ).toBeNull();

    const untilDone = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => history([POLISH, "Working on the design.", UNTIL_DONE]),
      addSystemMessage: () => undefined,
      // Until-done wording is the multilingual overlay's; the replay pins it
      // the language-free way (composer chip / slash command).
      goalRequested: true,
      ...HOSTED
    });

    expect(untilDone.taskHarness.actClass).toBe("until_done");
    expect(untilDone.taskHarness.occupancy).toBe("existing");
    expect(snapshotInterrupts(untilDone)).toEqual(ZERO_INTERRUPTS);
    expect(
      decideOpenWorkYield({
        actClass: untilDone.taskHarness.actClass,
        mode: buildOpenWorkRecoveryMode(["wire the remaining polish"]),
        recoveryAllowed: true
      })
    ).toBe("retry_turn");
    expect(
      shouldAcceptOpenWorkBySteer({
        actClass: untilDone.taskHarness.actClass,
        mode: buildOpenWorkRecoveryMode(["wire the remaining polish"])
      })
    ).toBe(false);
  });

  it("empty folder + build a vanilla app still bootstraps", async () => {
    const workspaceRoot = await makeTempDir("mokun-act-first-greenfield-");
    tmpDirs.push(workspaceRoot);
    const messages: string[] = [];
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () =>
        history(["Build a vanilla HTML/CSS/JS app from scratch in this empty folder"]),
      addSystemMessage: (content) => messages.push(content),
      ...LOCAL_FRAGILE
    });

    expect(ctx.taskHarness.occupancy).toBe("empty");
    expect(ctx.taskHarness.actClass).toBe("greenfield_build");
    expect(ctx.taskHarness.servingClass).toBe("local_fragile");
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("steer");
    expect(ctx.harnessStrictness.forceToolOnSubmit).toBe(false);
    // Catalog offered stack-free; no bootstrap mandate without thrash evidence.
    expect(ctx.activeRecoveryMode?.kind).not.toBe("greenfield_bootstrap");
    expect(messages.join("\n")).toContain("workspace_bootstrap_stack");
    expect(snapshotInterrupts(ctx).greenfieldBootstrap).toBe(0);
    expect(ctx.steering.forceToolChoiceRequiredNextTurn).toBe(false);
  });

  it("fragile greenfield thrash bump arms recovery but never intercepts a hand-written manifest", async () => {
    const workspaceRoot = await makeTempDir("mokun-act-first-fragile-thrash-");
    tmpDirs.push(workspaceRoot);
    const acc = new ThrashStrictnessAccumulator();
    acc.recordNpmViewShell();
    acc.recordNpmViewShell();
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () =>
        history(["Build a vanilla HTML/CSS/JS app from scratch in this empty folder"]),
      addSystemMessage: () => undefined,
      thrashStrictnessAccumulator: acc,
      ...LOCAL_FRAGILE
    });

    expect(ctx.thrashBumpActive).toBe(true);
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("steer");
    expect(ctx.harnessStrictness.forceToolOnSubmit).toBe(true);
    expect(ctx.steering.forceToolChoiceRequiredNextTurn).toBe(true);
    // Thrash evidence from earlier submits is what arms the bootstrap mode.
    expect(ctx.activeRecoveryMode?.kind).toBe("greenfield_bootstrap");
    await expectManifestWritePassesUnsteered(ctx, workspaceRoot);
  });
});

describe("greenfield strictness replay matrix (Phase 8)", () => {
  it("local_capable empty greenfield steers without force-tool submit", async () => {
    const workspaceRoot = await makeTempDir("mokun-act-first-capable-gf-");
    tmpDirs.push(workspaceRoot);
    const messages: string[] = [];
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () =>
        history(["Build a vanilla HTML/CSS/JS app from scratch in this empty folder"]),
      addSystemMessage: (content) => messages.push(content),
      ...LOCAL_CAPABLE
    });

    expect(ctx.taskHarness.servingClass).toBe("local_capable");
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("steer");
    expect(ctx.harnessStrictness.forceToolOnSubmit).toBe(false);
    expect(ctx.steering.forceToolChoiceRequiredNextTurn).toBe(false);
    expect(ctx.activeRecoveryMode?.kind).not.toBe("greenfield_bootstrap");
    expect(messages.join("\n")).not.toContain("hand-writing package.json");
  });

  it("hosted empty greenfield skips bootstrap recovery rails", async () => {
    const workspaceRoot = await makeTempDir("mokun-act-first-hosted-gf-");
    tmpDirs.push(workspaceRoot);
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () =>
        history(["Build a vanilla HTML/CSS/JS app from scratch in this empty folder"]),
      addSystemMessage: () => undefined,
      ...HOSTED
    });

    expect(ctx.taskHarness.servingClass).toBe("hosted");
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("off");
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("off");
    expect(ctx.activeRecoveryMode).toBeNull();
    expect(snapshotInterrupts(ctx).greenfieldBootstrap).toBe(0);
  });

  it("thrash bump on capable greenfield arms submit-start bootstrap recovery", async () => {
    const workspaceRoot = await makeTempDir("mokun-act-first-thrash-gf-");
    tmpDirs.push(workspaceRoot);
    const acc = new ThrashStrictnessAccumulator();
    acc.noteAbortedNodeInitOnDisk();
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () =>
        history(["Build a vanilla HTML/CSS/JS app from scratch in this empty folder"]),
      addSystemMessage: () => undefined,
      thrashStrictnessAccumulator: acc,
      ...LOCAL_CAPABLE
    });

    expect(ctx.thrashBumpActive).toBe(true);
    expect(ctx.harnessStrictness.bootstrapRecovery).toBe("steer");
    expect(ctx.harnessStrictness.forceToolOnSubmit).toBe(true);
    expect(ctx.steering.forceToolChoiceRequiredNextTurn).toBe(true);
    const base = resolveHarnessContextStrictness({
      servingClass: "local_capable",
      actClass: "greenfield_build",
      greenfield: true,
      largeTask: false,
      occupancy: "empty"
    });
    expect(applyThrashBumpToStrictness(base, true)).toEqual(ctx.harnessStrictness);
    await expectManifestWritePassesUnsteered(ctx, workspaceRoot);
  });

  it("hosted brownfield polish keeps explore budget off until escalation", async () => {
    const workspaceRoot = await existingVanillaTree();
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => history([POLISH]),
      addSystemMessage: () => undefined,
      ...HOSTED
    });
    expect(
      resolveEffectiveGuardTier({
        definition: getGuardDefinition("explore_budget"),
        servingClass: ctx.taskHarness.servingClass
      })
    ).toBeNull();
  });
});
