import { describe, expect, it } from "vitest";

import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import {
  buildExploreRecoveryMode,
  buildFailureRecoveryMode,
  buildProviderRetryRecoveryMode,
  buildStreamRetryRecoveryMode,
  buildToolCycleRecoveryMode,
  buildTransportRetryRecoveryMode,
  isTransientRecoveryMode,
  resolveRecoveryArmPrecedence
} from "../../policy/recovery/recovery-mode.js";
import {
  defaultTaskHarnessContext,
  type ServingClass
} from "../../task-harness/task-harness-types.js";

function contextFor(servingClass: ServingClass): LoopTurnContext {
  return new LoopTurnContext({ taskHarness: { ...defaultTaskHarnessContext(), servingClass } });
}

const REGIMES: ServingClass[] = ["local_fragile", "hosted"];

describe("RecoveryMode arm precedence (transient transport/stream modes)", () => {
  it("classifies only transport/stream-shape modes as transient", () => {
    expect(isTransientRecoveryMode("stream_retry")).toBe(true);
    expect(isTransientRecoveryMode("provider_retry")).toBe(true);
    expect(isTransientRecoveryMode("transport_retry")).toBe(true);
    expect(isTransientRecoveryMode("failure_recovery")).toBe(false);
    expect(isTransientRecoveryMode("verification_blocked")).toBe(false);
  });

  it.each(REGIMES)("a substantive contract supersedes an active stream retry (%s)", (regime) => {
    const ctx = contextFor(regime);
    expect(ctx.armRecoveryMode(buildStreamRetryRecoveryMode("empty response")).outcome).toBe(
      "armed"
    );
    const failure = ctx.armRecoveryMode(buildFailureRecoveryMode("three batches failed"));
    expect(failure.outcome).toBe("armed");
    expect(ctx.activeRecoveryMode?.kind).toBe("failure_recovery");
  });

  it.each(REGIMES)("provider/transport retries never silence tool_cycle (%s)", (regime) => {
    for (const transient of [
      buildProviderRetryRecoveryMode("provider rejected the request"),
      buildTransportRetryRecoveryMode("transport dropped")
    ]) {
      const ctx = contextFor(regime);
      expect(ctx.armRecoveryMode(transient).outcome).toBe("armed");
      const cycle = ctx.armRecoveryMode(
        buildToolCycleRecoveryMode("workspace_read x4", ["workspace_read"], true)
      );
      expect(cycle.outcome).toBe("armed");
      expect(ctx.activeRecoveryMode?.kind).toBe("tool_cycle");
    }
  });

  it("after arm + a well-formed turn, other kinds arm (fragile explore stall)", () => {
    const ctx = contextFor("local_fragile");
    ctx.armRecoveryMode(buildStreamRetryRecoveryMode("malformed tool JSON"));
    // stream-turn.ts clears a transient mode that survived a well-formed turn.
    ctx.clearRecoveryMode();
    const explore = ctx.armRecoveryMode(buildExploreRecoveryMode(6, "change"));
    expect(explore.outcome).toBe("armed");
    expect(ctx.activeRecoveryMode?.kind).toBe("explore_exhausted");
  });

  it("a transient mode does not displace a standing substantive contract", () => {
    const failure = buildFailureRecoveryMode("failing");
    expect(resolveRecoveryArmPrecedence(failure, "stream_retry")).toBe("active_contract_stands");
    const ctx = contextFor("local_fragile");
    ctx.armRecoveryMode(failure);
    expect(ctx.armRecoveryMode(buildStreamRetryRecoveryMode("empty")).outcome).toBe("skipped");
    expect(ctx.activeRecoveryMode?.kind).toBe("failure_recovery");
  });
});
