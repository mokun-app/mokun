import { describe, expect, it } from "vitest";

import { chatAgentSeedOf } from "./chat-seed.js";

describe("chatAgentSeedOf", () => {
  it("takes the first real user message and the tools in first-use order", () => {
    const seed = chatAgentSeedOf([
      { role: "system", text: "notice" },
      { role: "user", text: "from a peer", fromSession: { sessionId: "x" } },
      { role: "user", text: "  " },
      { role: "user", text: "Summarize my inbox daily" },
      { role: "assistant", text: "", toolCalls: [{ function: { name: "web_search" } }] },
      { role: "tool", text: "r", toolName: "web_search" },
      { role: "tool", text: "r", toolName: "workspace_read" },
      { role: "user", text: "later message" }
    ]);
    expect(seed).toEqual({
      firstUserMessage: "Summarize my inbox daily",
      toolNames: ["web_search", "workspace_read"]
    });
  });

  it("is empty for a chat without a user message", () => {
    expect(chatAgentSeedOf([{ role: "system", text: "hi" }])).toEqual({ toolNames: [] });
  });
});
