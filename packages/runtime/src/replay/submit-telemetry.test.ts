import { describe, expect, it } from "vitest";

import { aggregateSubmitTelemetry, meanTelemetry, medianTelemetry } from "./submit-telemetry.js";
import type { ReplayTraceEventV1 } from "./types.js";

function policy(
  partial: Partial<Extract<ReplayTraceEventV1, { type: "policy_decision" }>> &
    Pick<Extract<ReplayTraceEventV1, { type: "policy_decision" }>, "decision" | "layer">
): ReplayTraceEventV1 {
  return {
    type: "policy_decision",
    sequence: 0,
    recordedAt: "now",
    submitId: "s1",
    callId: "c1",
    toolName: "workspace_read",
    ...partial
  };
}

function write(
  sequence: number,
  tailClass: "steering" | "context" | "attachment",
  tokens: number,
  bytes: number,
  controlKey = "control"
): ReplayTraceEventV1 {
  return {
    type: "run_control",
    sequence,
    recordedAt: "now",
    submitId: "s1",
    action: "write",
    controlKey,
    tailClass,
    tokens,
    bytes
  };
}

describe("aggregateSubmitTelemetry", () => {
  it("counts guard fires by id+tier, recoveries, steering tail, surface grows, permissions, verify rounds", () => {
    const events: ReplayTraceEventV1[] = [
      {
        type: "context",
        sequence: 1,
        recordedAt: "now",
        submitId: "s1",
        toolSchemaHash: "hash-a"
      },
      write(1.1, "steering", 10, 40),
      {
        type: "context",
        sequence: 2,
        recordedAt: "now",
        submitId: "s1",
        toolSchemaHash: "hash-b"
      },
      write(2.1, "steering", 20, 80),
      policy({
        sequence: 3,
        layer: "guard",
        decision: "steer",
        guardId: "read_thrash"
      }),
      policy({
        sequence: 4,
        layer: "guard",
        decision: "steer",
        guardId: "read_thrash",
        // A second steering call: interventions are per call, not per turn.
        callId: "c2"
      }),
      policy({
        sequence: 5,
        layer: "permission",
        decision: "ask"
      }),
      {
        type: "recovery",
        sequence: 6,
        recordedAt: "now",
        submitId: "s1",
        event: {
          kind: "verify_nudge",
          subject: "qa",
          causeCode: "done_gate",
          budgetKey: "verify",
          scopeId: "s1",
          attempt: 1,
          cause: "c",
          remedy: "r",
          scope: "submit",
          allowed: true,
          limit: 3
        }
      },
      {
        type: "state_transition",
        sequence: 7,
        recordedAt: "now",
        submitId: "s1",
        agentId: "a1",
        from: "verifying",
        to: "completing",
        valid: true,
        reason: "verification_evidence:gates_ran"
      },
      {
        type: "tool_call",
        sequence: 10,
        recordedAt: "now",
        submitId: "s1",
        callId: "tc1",
        toolName: "workspace_replace",
        rawArguments: "{}",
        mode: "pure"
      },
      policy({
        sequence: 11,
        layer: "guard",
        decision: "steer",
        guardId: "edit_recovery_match_miss",
        toolName: "workspace_replace"
      }),
      {
        type: "prefix_stability",
        sequence: 8,
        recordedAt: "now",
        submitId: "s1",
        turn: 4,
        reusePercent: 90,
        commonPrefixBytes: 1000,
        turnClass: "KALT"
      },
      {
        type: "run_finish",
        sequence: 9,
        recordedAt: "now",
        submitId: "s1",
        outcome: "completed"
      }
    ];

    const summary = aggregateSubmitTelemetry(events);
    expect(summary.submitId).toBe("s1");
    expect(summary.outcome).toBe("completed");
    expect(summary.guardInterventions).toBe(3);
    expect(summary.guardFires).toEqual([
      { guardId: "read_thrash", tier: "steer", count: 2 },
      { guardId: "edit_recovery_match_miss", tier: "steer", count: 1 }
    ]);
    expect(summary.recoveryEventsAllowed).toBe(1);
    expect(summary.recoveryEventsByKind).toEqual([{ kind: "verify_nudge", count: 1 }]);
    expect(summary.steeringTokensWritten).toBe(10 + 20);
    expect(summary.contextTokensWritten).toBe(0);
    expect(summary.toolSurfaceGrowEvents).toBe(1);
    expect(summary.permissionPrompts).toBe(1);
    expect(summary.turnsToDone).toBe(4);
    expect(summary.verifyRounds).toBe(2);
    expect(summary.editToolCalls).toBe(1);
    expect(summary.editRecoveryInterventions).toBe(1);
  });

  it("takes the run outcome from the caller while run_finish is not recorded yet", () => {
    const events: ReplayTraceEventV1[] = [
      policy({ decision: "steer", layer: "guard", guardId: "read_thrash" })
    ];
    expect(aggregateSubmitTelemetry(events).outcome).toBeUndefined();
    expect(aggregateSubmitTelemetry(events, "blocked").outcome).toBe("blocked");

    const finished: ReplayTraceEventV1[] = [
      ...events,
      { type: "run_finish", sequence: 3, recordedAt: "now", submitId: "s1", outcome: "completed" }
    ];
    expect(aggregateSubmitTelemetry(finished, "blocked").outcome).toBe("completed");
  });

  it("splits incident steering from derived context blocks by the class recorded at write", () => {
    const events: ReplayTraceEventV1[] = [
      write(1, "steering", 12, 48),
      write(2, "context", 30, 120),
      write(3, "context", 9, 36),
      { type: "run_finish", sequence: 4, recordedAt: "now", submitId: "s1", outcome: "completed" }
    ];
    const summary = aggregateSubmitTelemetry(events);
    expect(summary.steeringTokensWritten).toBe(12);
    expect(summary.contextTokensWritten).toBe(39);
    expect(summary.tailBytesWritten).toBe(204);
  });

  it("does not read the system prompt or re-served history as steering", () => {
    const events: ReplayTraceEventV1[] = Array.from({ length: 6 }, (_, turn) => ({
      type: "context" as const,
      sequence: turn,
      recordedAt: "now",
      submitId: "s1",
      toolSchemaHash: "hash-a"
    }));
    const summary = aggregateSubmitTelemetry(events);
    expect(summary.steeringTokensWritten).toBe(0);
    expect(summary.tailBytesWritten).toBe(0);
  });

  it("keeps verification recoveries distinct by subject and budget while preserving kind totals", () => {
    const recovery = (
      sequence: number,
      subject: string,
      budgetKey: string,
      allowed: boolean
    ): ReplayTraceEventV1 => ({
      type: "recovery",
      sequence,
      recordedAt: "now",
      submitId: "s1",
      event: {
        kind: "verify_nudge",
        subject,
        causeCode: "verification_incomplete",
        budgetKey,
        scopeId: "s1",
        attempt: allowed ? 1 : 3,
        cause: "verification remains incomplete",
        remedy: "satisfy verification evidence",
        scope: "submit",
        allowed,
        limit: 2
      }
    });

    const summary = aggregateSubmitTelemetry([
      recovery(1, "final_auto_verify", "qa:final_auto_verify", true),
      recovery(2, "strict_done", "qa:strict_done", true),
      recovery(3, "strict_done", "qa:strict_done", false)
    ]);

    expect(summary.recoveryEventsAllowed).toBe(2);
    expect(summary.recoveryEventsByKind).toEqual([{ kind: "verify_nudge", count: 2 }]);
    expect(summary.recoveryBreakdown).toEqual([
      {
        kind: "verify_nudge",
        subject: "final_auto_verify",
        causeCode: "verification_incomplete",
        budgetKey: "qa:final_auto_verify",
        count: 1,
        allowedCount: 1,
        deniedCount: 0
      },
      {
        kind: "verify_nudge",
        subject: "strict_done",
        causeCode: "verification_incomplete",
        budgetKey: "qa:strict_done",
        count: 2,
        allowedCount: 1,
        deniedCount: 1
      }
    ]);
  });

  it("accounts attachment identity bytes as context and control lifecycle without body text", () => {
    const attachment =
      "[ATTACHMENT_EVIDENCE]\n- (document) `sales.csv` → path=`uploads/a/sales.csv` [tabular]";
    const events: ReplayTraceEventV1[] = [
      write(1, "attachment", 20, Buffer.byteLength(attachment), "attachment-evidence:0"),
      {
        type: "run_control",
        sequence: 2,
        recordedAt: "now",
        submitId: "s1",
        action: "render",
        controlKey: "attachment-evidence:0",
        bytes: Buffer.byteLength(attachment),
        delivered: true
      },
      {
        type: "run_control",
        sequence: 3,
        recordedAt: "now",
        submitId: "s1",
        action: "defer_bytes",
        controlKey: "verification",
        bytes: 40,
        delivered: false,
        reason: "ephemeral_tail_byte_budget"
      }
    ];

    const summary = aggregateSubmitTelemetry(events);
    expect(summary.steeringTokensWritten).toBe(0);
    expect(summary.contextTokensWritten).toBeGreaterThan(0);
    expect(summary.tailBytesWritten).toBe(Buffer.byteLength(attachment));
    expect(summary.attachmentIdentityBytesWritten).toBe(Buffer.byteLength(attachment));
    expect(summary.runControlsRendered).toBe(1);
    expect(summary.runControlsDeferred).toBe(1);
  });

  it("ignores submit_telemetry rows when re-aggregating", () => {
    const events: ReplayTraceEventV1[] = [
      {
        type: "submit_telemetry",
        sequence: 1,
        recordedAt: "now",
        submitId: "s1",
        summary: {
          guardInterventions: 99,
          guardFires: [],
          recoveryEventsAllowed: 0,
          recoveryEventsByKind: [],
          steeringTokensWritten: 0,
          contextTokensWritten: 0,
          toolSurfaceGrowEvents: 0,
          permissionPrompts: 0,
          turnsToDone: 0,
          verifyRounds: 0,
          editToolCalls: 0,
          editRecoveryInterventions: 0
        }
      },
      {
        type: "run_finish",
        sequence: 2,
        recordedAt: "now",
        submitId: "s1",
        outcome: "completed"
      }
    ];
    expect(aggregateSubmitTelemetry(events).guardInterventions).toBe(0);
  });

  it("merges bootstrap_timing into the submit summary", () => {
    const events: ReplayTraceEventV1[] = [
      {
        type: "bootstrap_timing",
        sequence: 1,
        recordedAt: "now",
        submitId: "s1",
        timing: {
          totalMs: 120,
          phases: [{ phase: "task_harness", ms: 80 }],
          cacheHits: ["workspace_scan"]
        }
      },
      {
        type: "run_finish",
        sequence: 2,
        recordedAt: "now",
        submitId: "s1",
        outcome: "completed"
      }
    ];
    const summary = aggregateSubmitTelemetry(events);
    expect(summary.bootstrap?.totalMs).toBe(120);
    expect(summary.bootstrap?.cacheHits).toContain("workspace_scan");
  });

  it("counts a decision + block pair for one guard and call as a single intervention", () => {
    // applyPolicyGuard emits both rows for a blocking verdict; before the
    // dedupe this doubled guardInterventions and split guardFires across tiers.
    const events: ReplayTraceEventV1[] = [
      policy({
        sequence: 20,
        layer: "guard",
        decision: "recoverable_block",
        guardId: "verify_thrash_read_first"
      }),
      policy({
        sequence: 21,
        layer: "guard",
        decision: "block",
        guardId: "verify_thrash_read_first"
      }),
      // A DIFFERENT guard on the same call is a separate intervention.
      policy({
        sequence: 22,
        layer: "guard",
        decision: "steer",
        guardId: "modified_read_loop"
      })
    ];
    const summary = aggregateSubmitTelemetry(events);
    expect(summary.guardInterventions).toBe(2);
    // countByKey sorts equal counts by key: modified_read_loop < verify_thrash_read_first
    expect(summary.guardFires).toEqual([
      { guardId: "modified_read_loop", tier: "steer", count: 1 },
      { guardId: "verify_thrash_read_first", tier: "recoverable_block", count: 1 }
    ]);
  });

  it("counts a reused call id on a later turn as its own intervention", () => {
    // LM Studio names calls `lmstudio_tool_${index}`, so turn 2 reuses turn 1's id.
    const turnBlock = (sequence: number): ReplayTraceEventV1[] => [
      { type: "context", sequence, recordedAt: "now", submitId: "s1" },
      policy({
        sequence: sequence + 1,
        callId: "lmstudio_tool_0",
        layer: "guard",
        decision: "recoverable_block",
        guardId: "verify_thrash_read_first"
      }),
      policy({
        sequence: sequence + 2,
        callId: "lmstudio_tool_0",
        layer: "guard",
        decision: "block",
        guardId: "verify_thrash_read_first"
      }),
      {
        type: "tool_result",
        sequence: sequence + 3,
        recordedAt: "now",
        callId: "lmstudio_tool_0",
        toolName: "workspace_read",
        output: "blocked",
        outputHash: "h"
      }
    ];
    const summary = aggregateSubmitTelemetry([...turnBlock(1), ...turnBlock(10)]);
    expect(summary.guardInterventions).toBe(2);
    expect(summary.guardFires).toEqual([
      { guardId: "verify_thrash_read_first", tier: "recoverable_block", count: 2 }
    ]);
  });

  it("attributes a sub-agent guard block to its guard id, one row per blocked call", () => {
    const subAgentBlock = (sequence: number, guardId?: string): ReplayTraceEventV1 =>
      policy({
        sequence,
        callId: "sub_call_0",
        agentId: "agent-1",
        layer: "guard",
        decision: "block",
        ...(guardId ? { guardId } : {})
      });
    const summary = aggregateSubmitTelemetry([
      subAgentBlock(1, "path_boundary"),
      { type: "context", sequence: 2, recordedAt: "now", submitId: "s1" },
      subAgentBlock(3, "path_boundary")
    ]);
    expect(summary.guardFires).toEqual([{ guardId: "path_boundary", tier: "block", count: 2 }]);
  });
});

describe("telemetry stats helpers", () => {
  it("computes median and mean", () => {
    expect(medianTelemetry([3, 1, 2])).toBe(2);
    expect(meanTelemetry([2, 4])).toBe(3);
    expect(medianTelemetry([])).toBe(0);
  });
});
