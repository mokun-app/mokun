import { describe, expect, it } from "vitest";

import { createInitialAgentState } from "../store/agent-store-initial-state.js";
import type { AgentState } from "../../contracts/agent-state.js";
import {
  anySessionBusy,
  chatStatus,
  sessionActivityOf,
  type SessionActivity
} from "./session-activity.js";

function state(patch: Partial<AgentState>): AgentState {
  return { ...createInitialAgentState(), sessionId: "s1", ...patch };
}

describe("sessionActivityOf — run outcome", () => {
  it("reports the outcome only once the run settled", () => {
    expect(sessionActivityOf(state({ lastRunOutcome: "blocked" })).outcome).toBe("blocked");
    expect(
      sessionActivityOf(state({ lastRunOutcome: "completed", generating: true })).outcome
    ).toBeUndefined();
    // Between the final answer and the settle the run is still loading.
    expect(
      sessionActivityOf(state({ lastRunOutcome: "completed", isLoading: true })).outcome
    ).toBeUndefined();
    expect(sessionActivityOf(state({})).outcome).toBeUndefined();
  });

  it("carries what a pull request waits for the user with", () => {
    const waits = { id: "w1", number: 42, news: "ready" } as const;
    expect(sessionActivityOf(state({ pullRequestWaits: waits })).pullRequest).toEqual(waits);
    expect(sessionActivityOf(state({}))).not.toHaveProperty("pullRequest");
  });

  it("keeps the failure notice beside a failed outcome", () => {
    expect(
      sessionActivityOf(
        state({ generationPhase: "failed", generationNotice: "boom", lastRunOutcome: "failed" })
      )
    ).toEqual({
      status: "failed",
      generating: false,
      phase: "failed",
      pendingPermission: false,
      pendingUserInput: false,
      error: "boom",
      outcome: "failed"
    });
  });
});

describe("sessionActivityOf — status word", () => {
  const failed = { generationPhase: "failed", generationNotice: "boom" } as const;

  it("ranks asks over the spinner over a past failure", () => {
    const pendingPermission = { toolCallId: "t1" } as AgentState["pendingPermission"];
    const pendingUserInput = { id: "q1" } as AgentState["pendingUserInput"];
    expect(sessionActivityOf(state({ generating: true, pendingPermission })).status).toBe(
      "waiting_permission"
    );
    expect(sessionActivityOf(state({ ...failed, pendingUserInput })).status).toBe("waiting_input");
    expect(sessionActivityOf(state({ generating: true })).status).toBe("running");
    expect(sessionActivityOf(state({})).status).toBe("idle");
  });

  it("reads a resubmitted chat as running before its phase is rewritten", () => {
    const activity = sessionActivityOf(state({ ...failed, generating: true }));
    expect(activity.status).toBe("running");
    expect(chatStatus(activity)).toBe("running");
  });

  it("keys a failure on the phase, not on a non-empty notice", () => {
    const activity = sessionActivityOf(state({ generationPhase: "failed", generationNotice: "" }));
    expect(activity.status).toBe("failed");
    expect(activity.error).toBeUndefined();
    expect(chatStatus(activity)).toBe("failed");
  });
});

describe("anySessionBusy", () => {
  const row = (over: Partial<SessionActivity>): SessionActivity => ({
    status: "idle",
    generating: false,
    phase: "idle",
    pendingPermission: false,
    pendingUserInput: false,
    ...over
  });
  it("is true for a running chat or an open ask, false for idle and failed", () => {
    expect(anySessionBusy({})).toBe(false);
    expect(anySessionBusy({ a: row({}), b: row({ status: "failed", phase: "failed" }) })).toBe(
      false
    );
    expect(anySessionBusy({ a: row({}), b: row({ generating: true }) })).toBe(true);
    expect(anySessionBusy({ a: row({ pendingPermission: true }) })).toBe(true);
    expect(anySessionBusy({ a: row({ pendingUserInput: true }) })).toBe(true);
  });
});
