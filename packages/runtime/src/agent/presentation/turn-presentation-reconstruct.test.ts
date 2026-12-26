import { describe, expect, it } from "vitest";

import type { StoreMessage } from "../../contracts/store-message.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { reconstructTurnSteps } from "./turn-presentation-reconstruct.js";

describe("reconstructTurnSteps", () => {
  it("keeps a called-off call cancelled although its envelope reads as an error", () => {
    const presentation = buildToolPresentation({
      toolName: "request_user_input",
      args: { question: "Which format?" },
      phase: "cancelled"
    });
    const messages = [
      { id: "u1", role: "user", text: "Make a deck", createdAt: 1 },
      {
        id: "t1",
        role: "tool",
        text: '{"success":false,"cancelled":true}',
        createdAt: 2,
        toolName: "request_user_input",
        toolCallId: "call-ask",
        isError: true,
        presentation
      }
    ] as StoreMessage[];
    const [step] = reconstructTurnSteps(messages, { start: 1, end: 2 });
    expect(step?.phase).toBe("cancelled");
  });

  it("reads text beside follow-up chips as the answer, narration only before more work", () => {
    const messages = [
      { id: "u1", role: "user", text: "Weather tomorrow?", createdAt: 1 },
      { id: "a1", role: "assistant", text: "Let me look that up.", createdAt: 2 },
      { id: "t1", role: "tool", text: "results", createdAt: 3, toolName: "web_search" },
      { id: "a2", role: "assistant", text: "Tomorrow: rain, 7 °C.", createdAt: 4 },
      { id: "t2", role: "tool", text: "{}", createdAt: 5, toolName: "suggest_followups" }
    ] as StoreMessage[];
    const answers = reconstructTurnSteps(messages, { start: 1, end: 5 })
      .filter((step) => step.kind === "answer")
      .map((step) => step.messageId);
    expect(answers).toEqual(["a1"]);
  });
});
