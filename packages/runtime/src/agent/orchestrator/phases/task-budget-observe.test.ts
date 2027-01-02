import { describe, expect, it } from "vitest";

import { createTaskBudgetState } from "../task-budget.js";
import { applyTaskBudgetObservation } from "./task-budget-observe.js";

interface Sent {
  taskBudget?: unknown;
  usageTurn?: Record<string, unknown>;
}

function observe(turn: { usage?: Record<string, number>; streamedTokens: number }): Sent {
  const sent: Sent[] = [];
  const host = {
    id: "main",
    eventEmitter: { emit: (event: Sent) => sent.push(event) },
    gateway: {},
    history: { getLastProviderPromptTokens: () => 1200 },
    submitInput: { traceSubmitId: "submit-1" }
  };
  const tctx = {
    taskBudgetObservedThisTurn: false,
    turnStart: 0,
    role: "main",
    selectedModel: "sample-model",
    lastProviderUsage: turn.usage,
    loopCtx: { taskBudget: createTaskBudgetState() },
    streamHandler: { getCompletionTokenCount: () => turn.streamedTokens }
  };
  applyTaskBudgetObservation(host as never, tctx as never);
  return sent[0]!;
}

describe("usage of one request", () => {
  it("enters what the host reported", () => {
    const sent = observe({
      usage: { promptTokens: 1200, completionTokens: 30 },
      streamedTokens: 0
    });
    expect(sent.usageTurn).toMatchObject({ submitId: "submit-1", promptTokens: 1200 });
  });

  it("enters an answer without numbers, so the sum is known to be incomplete", () => {
    expect(observe({ streamedTokens: 12 }).usageTurn).toEqual({ submitId: "submit-1" });
  });

  it("leaves out a request nobody answered", () => {
    const sent = observe({ streamedTokens: 0 });
    expect(sent.usageTurn).toBeUndefined();
    expect(sent.taskBudget).toBeDefined();
  });
});
