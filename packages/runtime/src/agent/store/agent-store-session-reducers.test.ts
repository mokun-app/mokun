import { describe, expect, it } from "vitest";

import { AgentStore } from "./agent-store.js";
import { withSessionThinkingState } from "./agent-store-session-reducers.js";

describe("withSessionThinkingState", () => {
  it("sets the chat's level, returns the same state for the same level and clears on undefined", () => {
    const base = new AgentStore({ sessionId: "s" }).getState();
    const high = withSessionThinkingState(base, "high");
    expect(high.chatThinkingMode).toBe("high");
    expect(withSessionThinkingState(high, "high")).toBe(high);
    expect(withSessionThinkingState(base, undefined)).toBe(base);
    expect("chatThinkingMode" in withSessionThinkingState(high, undefined)).toBe(false);
  });
});
