import { describe, expect, it, vi } from "vitest";
import { AgentStore } from "./store/agent-store.js";
import { assertLatestAssistantExchange, truncateToUserMessage } from "./user-message-resubmit.js";

describe("user-message-resubmit", () => {
  it("truncates to before the edited user message and clears the queue", () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("first");
    const firstId = store.getState().messages.at(-1)!.id;
    store.applyAssistantMessage("answer 1");
    store.applyUserMessage("second");
    store.setState((prev) => ({
      ...prev,
      generating: false,
      generationPhase: "idle",
      composerQueue: [{ id: "q1", text: "queued", queuedAt: 1, steerable: true }]
    }));

    const truncateConversationHistory = vi.fn();
    const { userMessage } = truncateToUserMessage({ store, truncateConversationHistory }, firstId);

    expect(userMessage.text).toBe("first");
    expect(store.getState().messages.every((m) => m.role === "system" || m.id !== firstId)).toBe(
      true
    );
    expect(store.getState().messages.some((m) => m.text === "first")).toBe(false);
    expect(store.getState().composerQueue).toEqual([]);
    expect(truncateConversationHistory).toHaveBeenCalledOnce();
    expect(truncateConversationHistory.mock.calls[0]![0]).toEqual([]);
  });

  it("rejects regenerate when a later exchange exists", () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("first");
    const userId = store.getState().messages.at(-1)!.id;
    store.applyAssistantMessage("a1");
    const assistantId = store.getState().messages.at(-1)!.id;
    store.applyUserMessage("follow-up");
    const userIndex = store.getState().messages.findIndex((m) => m.id === userId);
    expect(() =>
      assertLatestAssistantExchange(store.getState().messages, userIndex, assistantId)
    ).toThrow(/latest response/i);
  });
});
