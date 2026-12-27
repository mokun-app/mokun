import { describe, expect, it } from "vitest";

import type { SessionData } from "./session-data.js";
import { SessionStoreTranscriptCache } from "./session-store-transcript-cache.js";

describe("restored transcripts from the cache", () => {
  it("hands out a stored legacy turn migrated, on the first read and on reuse", () => {
    const call = (id: string) => ({
      id,
      type: "function",
      function: { name: "read_file", arguments: '{"path":"reeds.txt"}' }
    });
    const row = (toolCallId: string) => ({
      role: "tool",
      text: "reed count",
      toolName: "read_file",
      toolCallId,
      createdAt: 3
    });
    const messages = [
      { role: "user", text: "count the reeds", createdAt: 1 },
      { role: "assistant", text: "", createdAt: 2, toolCalls: [call("c1"), call("c2")] },
      row("c1"),
      row("c2"),
      { role: "assistant", text: "Twelve.", createdAt: 4 }
    ] as SessionData["messages"];
    const cache = new SessionStoreTranscriptCache();
    const read = () =>
      cache.loadRestored(
        "reeds",
        () => ({ signature: "1", bytes: 100 }),
        "older",
        () => ({ messages }) as SessionData
      );

    const first = read();

    expect(first?.[2]?.presentation?.title).toBeTruthy();
    expect(first?.[4]?.turnPresentation?.steps).toHaveLength(2);
    expect(first?.[4]?.turnPresentation?.groups).toBeDefined();
    expect(read()).toBe(first);
  });
});
