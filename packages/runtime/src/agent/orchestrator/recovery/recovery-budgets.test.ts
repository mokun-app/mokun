import { describe, expect, it, vi } from "vitest";

import {
  RECOVERY_BUDGETS,
  subAgentRefundKeys,
  toolBatchRefundKeys,
  withLimit
} from "../../turn/run/recovery-budgets.js";
import { MAX_RECOVERY_LIMIT } from "../phases/complete-turn.js";
import { spendRecovery, type RecoveryIncident } from "../../turn/run/recovery-engine.js";

interface Declared {
  budgetKey?: string;
  keyPrefix?: string;
  limit?: number;
  ceiling?: { budgetKey: string; limit?: number };
  openWorkStalledLimit?: number;
  absoluteLimit?: number;
  totalLimit?: number;
  singleSteerLimit?: number;
}

const entries: [string, Declared][] = Object.entries(RECOVERY_BUDGETS);

describe("recovery budget table", () => {
  it("declares every key once", () => {
    const keys = entries.flatMap(([, budget]) => [
      ...(budget.budgetKey ? [budget.budgetKey] : []),
      ...(budget.keyPrefix ? [budget.keyPrefix] : []),
      ...(budget.ceiling ? [budget.ceiling.budgetKey] : [])
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [name, budget] of entries) {
      expect(Boolean(budget.budgetKey) !== Boolean(budget.keyPrefix), name).toBe(true);
    }
  });

  it("keeps every static limit a positive integer within the retry bound", () => {
    for (const [name, budget] of entries) {
      const limits = [
        budget.limit,
        budget.ceiling?.limit,
        budget.openWorkStalledLimit,
        budget.absoluteLimit,
        budget.totalLimit,
        budget.singleSteerLimit
      ].filter((limit) => limit !== undefined);
      for (const limit of limits) {
        expect(Number.isInteger(limit) && limit > 0, name).toBe(true);
        expect(limit, name).toBeLessThanOrEqual(MAX_RECOVERY_LIMIT);
      }
    }
  });

  it("leaves only the serving-class and provider budgets without a limit", () => {
    expect(
      entries.filter(([, budget]) => budget.limit === undefined).map(([name]) => name)
    ).toEqual([
      "reasoningOnly",
      "transportStream",
      "failingBatches",
      "writeChurn",
      "subAgentReasoningOnly",
      "subAgentExploreOnly"
    ]);
  });

  it("pins every static key and limit", () => {
    const pinned = Object.fromEntries(
      entries.map(([name, budget]) => [
        name,
        [
          budget.budgetKey ?? budget.keyPrefix,
          budget.limit,
          budget.ceiling?.budgetKey,
          budget.ceiling?.limit,
          budget.openWorkStalledLimit,
          budget.absoluteLimit,
          budget.totalLimit,
          budget.singleSteerLimit
        ].filter((value) => value !== undefined)
      ])
    );
    expect(pinned).toStrictEqual({
      reasoningOnly: ["reasoning_only", "reasoning_only:ceiling"],
      emptyResponse: ["empty_response", 2],
      streamRepetition: ["stream_repetition", 3, "stream_repetition:ceiling", 6],
      transportStream: ["transport_stream"],
      loopGlobal: ["loop_global", 3],
      identicalToolCallWarn: ["identical_tool_call_warn", 4],
      observationStalled: ["observation_stalled", 4],
      webCollectionSwitch: ["web_collection_switch", 1],
      webCollectionDetour: ["web_collection_detour", 2],
      toolRefresh: ["tool_refresh_global", 4],
      failingBatches: ["loop_global:failures_total", "loop_global:failures_absolute"],
      refusedBatch: ["pre_guard_rejected_batch", 16],
      mcpDown: ["mcp_infrastructure_down", 2],
      writeChurn: ["write_churn"],
      exploreExhaustedSteer: ["explore_exhausted_steer", 2, "explore_exhausted_steer:total", 6],
      tabularBulkRead: ["tabular_bulk_read", 1, "tabular_bulk_read:total", 4],
      malformedToolJson: ["malformed_tool_json", 4],
      truncatedWrite: ["truncated_write", 2, "truncated_write:ceiling", 6],
      truncatedAnswer: ["truncated_answer", 3],
      steeringEcho: ["steering_echo", 2],
      fabricatedToolResult: ["fabricated_tool_result", 6],
      streamWritePath: ["stream_write_path", 4],
      tabularReadRedirect: ["tabular_read_redirect", 2],
      providerPayload: ["provider_payload", 2],
      providerOutputCap: ["provider_output_cap", 2],
      providerContentInspection: ["provider_content_inspection", 2],
      systemPlacement: ["system_placement", 1],
      visionServing: ["vision_serving", 1],
      imageTooLarge: ["image_too_large", 1],
      compaction: ["compaction", 3],
      compactionPreflight: ["compaction:preflight", 2],
      compactionHardCut: ["compaction:hard-cut", 1],
      textOnlyToolPlan: ["text_only_tool_plan", 1],
      attachmentEvidenceUnread: ["attachment_evidence_unread", 1],
      finalTurnGate: ["final_turn_gate", 3, 1],
      stopHook: ["stop_hook", 3],
      affectedTests: ["affected_tests", 3],
      projectCompile: ["stack_runnable_preflight", 3],
      deliverableFidelity: ["deliverable_fidelity", 2],
      qaGate: ["qa_global", 2, 1, 5, 6],
      rollback: ["rollback", 3],
      subAgentMalformedCall: [
        "sub_agent:malformed_call",
        4,
        "sub_agent:malformed_call:ceiling",
        12
      ],
      subAgentReasoningOnly: ["sub_agent:reasoning_only"],
      subAgentEmptyResponse: ["sub_agent:empty_response", 2],
      subAgentFailedTurns: ["sub_agent:failed_turns", 2],
      subAgentExploreOnly: ["sub_agent:explore_only"],
      subAgentNarratedPlan: ["sub_agent:narrated_plan", 2],
      subAgentStopHook: ["sub_agent:stop_hook", 3]
    });
  });

  it("gives back exactly the in-a-row windows after a tool batch", () => {
    expect(toolBatchRefundKeys()).toEqual([
      "reasoning_only",
      "empty_response",
      "stream_repetition",
      "transport_stream"
    ]);
  });

  it("gives a sub-agent run's budgets back by what its turn did", () => {
    expect(subAgentRefundKeys("toolTurn")).toEqual([
      "transport_stream",
      "sub_agent:reasoning_only",
      "sub_agent:empty_response"
    ]);
    expect(subAgentRefundKeys("executedBatch")).toEqual([
      "sub_agent:malformed_call",
      "sub_agent:failed_turns"
    ]);
    expect(subAgentRefundKeys("actingTurn")).toEqual(["sub_agent:explore_only"]);
  });

  it("spends the declared key, limit and ceiling in one attempt", () => {
    const recordRecovery = vi.fn();
    const incident: RecoveryIncident = {
      kind: "loop_recovery",
      subject: "s",
      causeCode: "c",
      cause: "because",
      remedy: "act"
    };
    spendRecovery({ recordRecovery }, RECOVERY_BUDGETS.steeringEcho, incident);
    spendRecovery({ recordRecovery }, withLimit(RECOVERY_BUDGETS.streamRepetition, 3), incident);
    expect(recordRecovery.mock.calls).toStrictEqual([
      [{ ...incident, budgetKey: "steering_echo", scope: "submit" }, 2],
      [
        { ...incident, budgetKey: "stream_repetition", scope: "submit" },
        3,
        { budgetKey: "stream_repetition:ceiling", limit: 6 }
      ]
    ]);
  });
});
