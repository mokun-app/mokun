import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { renderSessionMessage } from "../session-messages.js";
import { lastUserAuthoredText, lastUserMessageText } from "./tool-call-parsing.js";

describe("lastUserAuthoredText", () => {
  const fromPeer = renderSessionMessage("Bump the schema version.", {
    sessionId: "sess-peer",
    hop: 1
  });

  it("is the latest user message when the user wrote it", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Fix the flaky retry test" },
      { role: "assistant", content: "On it." },
      { role: "user", content: "Also check the timeout" }
    ];

    expect(lastUserAuthoredText(history)).toBe("Also check the timeout");
  });

  it("sets no brief when another session's message is the latest user message", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Fix the flaky retry test" },
      { role: "assistant", content: "Done." },
      { role: "user", content: fromPeer }
    ];

    expect(lastUserAuthoredText(history)).toBe("");
    // Retrieval-style readers still see the text — it informs.
    expect(lastUserMessageText(history)).toBe(fromPeer);
  });
});
