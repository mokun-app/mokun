import { describe, expect, it, vi } from "vitest";
import {
  decayDialectLatchAfterCompaction,
  resetSubmitScopedState
} from "./reset-submit-scoped-state.js";
import { DialectLatchState } from "./host-dialect-state.js";
import { SubmitCounterState } from "./host-submit-counters-state.js";
import type { SubmitResetHost } from "./reset-submit-scoped-state.js";
import { hostStub } from "./host-stub-test-support.js";
import { testAttempt } from "./recovery/recovery-budget-test-support.js";

describe("resetSubmitScopedState (L1 / M4)", () => {
  it("clears permission ids and transport latches for a fresh submit", () => {
    const clearPendingPermissionCallIds = vi.fn();
    const loopGuardReset = vi.fn();
    const unresolved = new Set(["x"]);
    const subAgentFiles = new Set(["src/created-last-submit.ts"]);

    const dialect = new DialectLatchState();
    dialect.adoptInband("xml");
    dialect.adoptStructuredTools("k");
    dialect.countCleanSubmit();
    dialect.countCleanSubmit();
    const submitCounters = new SubmitCounterState();
    submitCounters.noteLoopRecovery(2);
    for (let i = 0; i < 3; i++) submitCounters.countStreamRepetition();
    submitCounters.armRepetitionSampling();
    submitCounters.noteWebCollectionFallback();
    submitCounters.noteMalformedToolJson(4);
    const host = hostStub<SubmitResetHost>({
      submitCounters,
      dialect,
      unresolvedPartialDeliverables: unresolved,
      _filesCreatedBySubAgents: subAgentFiles,
      loopGuard: { reset: loopGuardReset },
      clearPendingPermissionCallIds
    });

    resetSubmitScopedState(host);

    expect(host.submitCounters.loopRecoveryCount).toBe(0);
    expect(host.submitCounters.streamRepetitionStrikes).toBe(0);
    expect(host.submitCounters.repetitionRecoverySamplingPending).toBe(false);
    expect(host.dialect.structuredToolFallbackActive).toBe(true);
    expect(host.dialect.inbandDialectActive).toEqual("xml");
    expect(host.dialect.structuredToolModeInstructionInjected).toBe(true);
    expect(host.dialect.structuredToolModeInstructionKey).toBe("k");
    expect(host.submitCounters.malformedToolJsonStrikes).toBe(0);
    expect(host.dialect.dialectLatchCleanSubmits).toBe(0);
    expect(unresolved.size).toBe(0);
    expect(subAgentFiles.size).toBe(0);
    expect(clearPendingPermissionCallIds).toHaveBeenCalledOnce();
    expect(loopGuardReset).toHaveBeenCalledOnce();
  });
});

// Exercise both public lifecycle paths on the real host; no reset-shaped bag.
describe("shared submit lifecycle reset", () => {
  it("clears recovery state after cancellation before the next submit", async () => {
    const { AgentOrchestrator } = await import("./orchestrator.js");
    const host = new AgentOrchestrator({
      gateway: {} as import("../../models/provider-types.js").ProviderGateway,
      systemPrompt: "unchanged system",
      tools: [],
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" })
    });
    const dirty = () => {
      host.submitCounters.noteLoopRecovery(3);
      host.submitCounters.noteWebCollectionFallback();
      for (let i = 0; i < 4; i++) host.submitCounters.countStreamRepetition();
      host.dialect.adoptInband("xml");
      host.dialect.adoptStructuredTools("repair");
      host.submitCounters.noteMalformedToolJson(6);
      host.pendingPermissionCallIds.add("abandoned");
    };
    const expectClean = () => {
      expect(host.submitCounters.loopRecoveryCount).toBe(0);
      expect(host.submitCounters.webCollectionBrowserFallbackNotified).toBe(false);
      expect(host.submitCounters.streamRepetitionStrikes).toBe(0);
      expect(host.dialect.structuredToolFallbackActive).toBe(true);
      expect(host.dialect.inbandDialectActive).toBe("xml");
      expect(host.dialect.structuredToolModeInstructionInjected).toBe(true);
      expect(host.dialect.structuredToolModeInstructionKey).toBe("repair");
      expect(host.submitCounters.malformedToolJsonStrikes).toBe(0);
      expect(host.pendingPermissionCallIds.size).toBe(0);
    };
    dirty();
    host.cancel();
    resetSubmitScopedState(host);
    expectClean();
    resetSubmitScopedState(host);
    expectClean();
  });

  it("opens a submit through ONE owner: budgets, spine and counters in one call", async () => {
    const { AgentOrchestrator } = await import("./orchestrator.js");
    const host = new AgentOrchestrator({
      gateway: {} as import("../../models/provider-types.js").ProviderGateway,
      systemPrompt: "unchanged system",
      tools: [],
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" })
    });
    host.beginSpineSubmit();
    const input = testAttempt({
      kind: "loop_recovery",
      subject: "x",
      causeCode: "x",
      budgetKey: "loop_global",
      cause: "x",
      remedy: "x",
      scope: "submit"
    });
    host.recordRecovery(input, 1);
    expect(host.recordRecovery(input, 1).allowed).toBe(false);
    host.submitCounters.noteLoopRecovery(3);
    host.submitCounters.noteMalformedToolJson(2);
    for (let i = 0; i < 4; i++) host.submitCounters.countProvenanceNearMiss();
    host.beginSpineSubmit();
    expect(host.recordRecovery(input, 1).allowed).toBe(true);
    expect(host.submitCounters.loopRecoveryCount).toBe(0);
    expect(host.submitCounters.malformedToolJsonStrikes).toBe(0);
    expect(host.submitCounters.provenanceNearMissCount).toBe(0);
  });
});

describe("session dialect latch", () => {
  it("resets only when the lifecycle owner explicitly requests it", () => {
    const host = { dialect: new DialectLatchState() };
    host.dialect.adoptInband("xml");
    host.dialect.adoptStructuredTools("workspace_read");
    host.dialect.countCleanSubmit();
    host.dialect.countCleanSubmit();
    resetSubmitScopedState({
      ...host,
      submitCounters: new SubmitCounterState(),
      unresolvedPartialDeliverables: { clear: () => undefined },
      _filesCreatedBySubAgents: { clear: () => undefined },
      loopGuard: { reset: () => undefined },
      clearPendingPermissionCallIds: () => undefined
    });
    expect(host.dialect.structuredToolFallbackActive).toBe(true);
    expect(host.dialect.inbandDialectActive).toBe("xml");
    host.dialect.reset();
    expect(host.dialect.structuredToolFallbackActive).toBe(false);
    expect(host.dialect.inbandDialectActive).toBeUndefined();
    expect(host.dialect.structuredToolModeInstructionInjected).toBe(false);
    expect(host.dialect.structuredToolModeInstructionKey).toBe("");
    expect(host.dialect.dialectLatchCleanSubmits).toBe(0);
  });

  it("decays only at a compaction after three consecutive clean submits", () => {
    const host = { dialect: new DialectLatchState() };
    host.dialect.adoptInband("xml");
    host.dialect.adoptStructuredTools("tools");
    expect(decayDialectLatchAfterCompaction(host)).toBe(false);
    expect(host.dialect.structuredToolFallbackActive).toBe(true);
    expect(host.dialect.structuredToolModeInstructionInjected).toBe(false);
    host.dialect.countCleanSubmit();
    host.dialect.countCleanSubmit();
    expect(decayDialectLatchAfterCompaction(host)).toBe(false);
    expect(host.dialect.inbandDialectActive).toBe("xml");
    host.dialect.countCleanSubmit();
    expect(decayDialectLatchAfterCompaction(host)).toBe(true);
    expect(host.dialect.structuredToolFallbackActive).toBe(false);
    expect(host.dialect.inbandDialectActive).toBeUndefined();
    expect(host.dialect.dialectLatchCleanSubmits).toBe(0);
  });

  it("counts only consecutive submits with no malformed tool JSON", () => {
    const dialect = new DialectLatchState();
    dialect.adoptInband("xml");
    dialect.adoptStructuredTools("");
    const host = hostStub<SubmitResetHost>({
      dialect,
      submitCounters: new SubmitCounterState(),
      unresolvedPartialDeliverables: { clear: () => undefined },
      _filesCreatedBySubAgents: { clear: () => undefined },
      loopGuard: { reset: () => undefined },
      clearPendingPermissionCallIds: () => undefined
    });
    resetSubmitScopedState(host);
    expect(host.dialect.dialectLatchCleanSubmits).toBe(1);
    resetSubmitScopedState(host);
    expect(host.dialect.dialectLatchCleanSubmits).toBe(2);
    resetSubmitScopedState(host);
    expect(host.dialect.dialectLatchCleanSubmits).toBe(3);
    host.submitCounters.noteMalformedToolJson(1);
    resetSubmitScopedState(host);
    expect(host.dialect.dialectLatchCleanSubmits).toBe(0);
  });
});
