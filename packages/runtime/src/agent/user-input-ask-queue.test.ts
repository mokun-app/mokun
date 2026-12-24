import { describe, expect, it } from "vitest";

import { AgentStore } from "./store/agent-store.js";
import type { PendingUserInputStep } from "./store/agent-store-types.js";
import { handleInteractionAction } from "../ipc/processors/interaction-processor.js";
import {
  answeredUserInputStep,
  cancelAllUserInputAsks,
  completeUserInputAsk,
  parkUserInputAsk,
  pendingUserInputQueueDepth
} from "./user-input-ask-queue.js";

function step(id: string, question: string): PendingUserInputStep {
  return { id, question, options: [{ id: "yes", label: "Yes" }], allowFreeform: true };
}

async function resolveUserInput(store: AgentStore, params: Record<string, unknown>) {
  const deps = { store, workspaceRoot: "/tmp/ws" } as unknown as Parameters<
    typeof handleInteractionAction
  >[0]["deps"];
  return handleInteractionAction({ deps }, "resolveUserInput", params);
}

describe("user-input-ask-queue", () => {
  it("lets the person go back, change an answer and send all at the end", async () => {
    const store = new AgentStore();
    const asked = parkUserInputAsk(store, {
      id: "setup",
      steps: [step("format", "PDF?"), step("cover", "With a cover?")]
    });
    await resolveUserInput(store, { id: "setup", answer: "Yes", optionId: "yes", then: "next" });
    expect(store.getState().pendingUserInput?.stepIndex).toBe(1);

    await resolveUserInput(store, { id: "setup", back: true });
    const back = store.getState().pendingUserInput;
    expect(back?.stepIndex).toBe(0);
    expect(back && answeredUserInputStep(back)).toMatchObject({ answer: "Yes", optionId: "yes" });

    await resolveUserInput(store, { id: "setup", answer: "Word instead", then: "next" });
    const refused = await resolveUserInput(store, {
      id: "setup",
      answer: "No cover",
      then: "next"
    });
    expect(refused).toMatchObject({ result: { success: true } });
    expect(store.getState().pendingUserInput?.stepIndex).toBe(1);

    await resolveUserInput(store, { id: "setup", answer: "No cover", then: "submit" });
    await expect(asked).resolves.toEqual({
      answers: [
        { stepId: "format", answer: "Word instead" },
        { stepId: "cover", answer: "No cover" }
      ]
    });
  });

  it("refuses to send while a step is unanswered and shows that step", async () => {
    const store = new AgentStore();
    parkUserInputAsk(store, {
      id: "setup",
      steps: [step("format", "PDF?"), step("cover", "With a cover?")]
    });
    const result = await resolveUserInput(store, {
      id: "setup",
      answer: "Yes",
      optionId: "yes",
      then: "submit"
    });
    expect(result).toMatchObject({ result: { success: false } });
    expect(store.getState().pendingUserInput?.stepIndex).toBe(1);
  });

  it("serializes colliding questions instead of overwriting the slot", async () => {
    const store = new AgentStore();
    const consent = parkUserInputAsk(store, { id: "consent", steps: [step("s", "Allow hooks?")] });
    const elicit = parkUserInputAsk(store, { id: "elicit", steps: [step("s", "Server asks")] });

    expect(store.getState().pendingUserInput?.id).toBe("consent");
    expect(pendingUserInputQueueDepth(store)).toBe(2);

    await resolveUserInput(store, { id: "consent", answer: "Yes", optionId: "yes" });
    await expect(consent).resolves.toEqual({
      answers: [{ stepId: "s", answer: "Yes", optionId: "yes" }]
    });
    expect(store.getState().pendingUserInput?.id).toBe("elicit");
    expect(store.getState().pendingUserInput?.question).toBe("Server asks");

    await resolveUserInput(store, { id: "elicit", cancelled: true });
    await expect(elicit).resolves.toBeNull();
    expect(store.getState().pendingUserInput).toBeUndefined();
    expect(pendingUserInputQueueDepth(store)).toBe(0);
  });

  it("mirrors multiSelect and resolves ticked options through the answer path", async () => {
    const store = new AgentStore();
    const ask = parkUserInputAsk(store, {
      id: "colours",
      steps: [
        {
          id: "pick",
          question: "Which colours?",
          options: [
            { id: "red", label: "Red" },
            { id: "blue", label: "Blue" }
          ],
          allowFreeform: true,
          multiSelect: true
        }
      ]
    });
    expect(store.getState().pendingUserInput?.multiSelect).toBe(true);

    const empty = await resolveUserInput(store, { id: "colours", optionIds: ["nope"] });
    expect(empty).toEqual({
      handled: true,
      result: { success: false, reason: "select at least one option or type an answer" }
    });
    expect(store.getState().pendingUserInput?.id).toBe("colours");

    await resolveUserInput(store, {
      id: "colours",
      answer: "Red, Blue, teal",
      optionIds: ["red", "blue"],
      customText: "teal"
    });
    await expect(ask).resolves.toEqual({
      answers: [
        {
          stepId: "pick",
          answer: "Red, Blue; teal",
          optionIds: ["red", "blue"],
          customText: "teal"
        }
      ]
    });
  });

  it("rejects an answer naming a question that is no longer visible", async () => {
    const store = new AgentStore();
    const first = parkUserInputAsk(store, { id: "q1", steps: [step("s", "First?")] });
    const second = parkUserInputAsk(store, { id: "q2", steps: [step("s", "Second?")] });
    await resolveUserInput(store, { id: "q1", answer: "a" });
    await first;

    // A late click still addressed to q1 must not land on q2.
    const stale = await resolveUserInput(store, { id: "q1", answer: "late" });
    expect(stale).toEqual({
      handled: true,
      result: { success: false, reason: "stale user input" }
    });
    expect(store.getState().pendingUserInput?.id).toBe("q2");

    // Legacy clients without an id still answer the visible question.
    await resolveUserInput(store, { answer: "b" });
    await expect(second).resolves.toEqual({ answers: [{ stepId: "s", answer: "b" }] });
  });

  it("keeps the id stable across the steps of one questionnaire", async () => {
    const store = new AgentStore();
    const pending = parkUserInputAsk(store, {
      id: "form",
      steps: [step("a", "A?"), step("b", "B?")]
    });
    await resolveUserInput(store, { id: "form", answer: "1" });
    expect(store.getState().pendingUserInput).toMatchObject({
      id: "form",
      stepIndex: 1,
      question: "B?"
    });
    await resolveUserInput(store, { id: "form", answer: "2" });
    await expect(pending).resolves.toEqual({
      answers: [
        { stepId: "a", answer: "1" },
        { stepId: "b", answer: "2" }
      ]
    });
  });

  it("mints a distinct wire id when two parked questions share a request id", async () => {
    const store = new AgentStore();
    const first = parkUserInputAsk(store, { id: "stack-clarify", steps: [step("s", "One?")] });
    const second = parkUserInputAsk(store, { id: "stack-clarify", steps: [step("s", "Two?")] });
    expect(completeUserInputAsk(store, "stack-clarify", null)).toBe(true);
    await expect(first).resolves.toBeNull();
    expect(store.getState().pendingUserInput?.id).toBe("stack-clarify#2");
    expect(completeUserInputAsk(store, "stack-clarify", null)).toBe(false);
    expect(completeUserInputAsk(store, "stack-clarify#2", null)).toBe(true);
    await expect(second).resolves.toBeNull();
  });

  it("cancels every parked question on stop and never approves a displaced one", async () => {
    const store = new AgentStore();
    const a = parkUserInputAsk(store, { id: "a", steps: [step("s", "A?")] });
    const b = parkUserInputAsk(store, { id: "b", steps: [step("s", "B?")] });
    const c = parkUserInputAsk(store, { id: "c", steps: [step("s", "C?")] });
    cancelAllUserInputAsks(store);
    await expect(Promise.all([a, b, c])).resolves.toEqual([null, null, null]);
    expect(store.getState().pendingUserInput).toBeUndefined();
    expect(pendingUserInputQueueDepth(store)).toBe(0);
  });

  it("resolves null without parking when the request has no steps", async () => {
    const store = new AgentStore();
    await expect(parkUserInputAsk(store, { id: "empty", steps: [] })).resolves.toBeNull();
    expect(store.getState().pendingUserInput).toBeUndefined();
  });
});
