import { describe, expect, it, vi } from "vitest";
import { endSessionState } from "../utils/session-end.js";
import { SessionSearchService } from "./session-search.js";
import { promptWithInput } from "../utils/piped-input.js";

describe("SessionSearchService", () => {
  it("does not surface semantic-only related hits for single keyword searches", async () => {
    const service = new SessionSearchService({
      listSessions: () => [
        { id: "toucan", title: "Toucan photos", messageCount: 1 },
        { id: "deck", title: "Example deck builder", messageCount: 1 }
      ],
      loadSession: (id) => ({
        messages: [
          {
            role: "user",
            text: id === "toucan" ? "Show me toucan images" : "Please build a slide deck."
          }
        ]
      }),
      embed: async (texts) => texts.map(() => [1, 0])
    });

    const hits = await service.search("toucan");

    expect(hits.map((hit) => hit.sessionId)).toEqual(["toucan"]);
    expect(hits.every((hit) => hit.matchType === "lexical")).toBe(true);
  });

  it("names the message a passage is from, and none for a tool's output", async () => {
    const service = new SessionSearchService({
      listSessions: () => [
        { id: "said", title: "Harbour", messageCount: 2 },
        { id: "printed", title: "Pier", messageCount: 1 }
      ],
      loadSession: (id) => ({
        messages:
          id === "said"
            ? [
                { id: "m1", role: "user", text: "How deep is the basin?" },
                { id: "m2", role: "assistant", text: "The quay wall is nine metres deep." }
              ]
            : [{ id: "t1", role: "tool", text: "quay wall: 9" }]
      }),
      embed: async (texts) => texts.map((text) => (/quay|berth/.test(text) ? [1, 0] : [0, 1]))
    });
    const places = async (query: string) =>
      (await service.search(query)).map((hit) => [hit.sessionId, hit.matchType, hit.messageId]);

    expect(await places("quay")).toEqual([
      ["said", "lexical", "m2"],
      ["printed", "lexical", undefined]
    ]);
    expect(await places("berth height")).toEqual([["said", "semantic", "m2"]]);
  });

  it("finds a chat whose message holds every query word apart, behind a chat that holds the phrase", async () => {
    const texts: Record<string, string> = {
      scattered: "For the launch we still need a price list; the German one comes later.",
      phrase: "Here is the german price list you asked for.",
      partial: "The price went up again."
    };
    const service = new SessionSearchService({
      listSessions: () =>
        Object.keys(texts).map((id) => ({ id, title: `Chat ${id}`, messageCount: 1 })),
      loadSession: (id) => ({ messages: [{ role: "user", text: texts[id]! }] }),
      embed: async () => null
    });

    const hits = await service.search("german price list");

    expect(hits.map((hit) => hit.sessionId)).toEqual(["phrase", "scattered"]);
    expect(hits[1]?.snippet).toContain("German");
  });

  it("reads only what the user and the assistant wrote when asked for the conversation", async () => {
    const service = new SessionSearchService({
      listSessions: () => [{ id: "build", title: "Build log", messageCount: 2 }],
      loadSession: () => ({
        messages: [
          { role: "user", text: "Please run the build." },
          { role: "tool", text: "warning: harbor-token expires soon" }
        ]
      }),
      embed: async () => null
    });

    expect((await service.search("harbor-token")).map((hit) => hit.sessionId)).toEqual(["build"]);
    expect(await service.search("harbor-token", 15, { conversationOnly: true })).toEqual([]);
  });

  it("keeps semantic related hits for multi-word queries when similarity is strong", async () => {
    const service = new SessionSearchService({
      listSessions: () => [
        { id: "food", title: "Dinner planning", messageCount: 1 },
        { id: "code", title: "Swift UI polish", messageCount: 1 }
      ],
      loadSession: (id) => ({
        messages: [
          {
            role: "assistant",
            text:
              id === "food"
                ? "We discussed plant-based restaurants."
                : "We adjusted sidebar spacing."
          }
        ]
      }),
      embed: async (texts) =>
        texts.map((text) =>
          text.includes("plant-based dining") || text.includes("plant-based") ? [1, 0] : [0, 1]
        )
    });

    const hits = await service.search("plant-based dining");

    expect(hits[0]?.sessionId).toBe("food");
    expect(hits[0]?.matchType).toBe("semantic");
  });

  it("answers from what is indexed so far while a long refresh carries on", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => undefined;
      const slow = new Promise<void>((resolve) => (release = resolve));
      const service = new SessionSearchService({
        listSessions: () => [
          { id: "bread", title: "Kitchen", messageCount: 1 },
          { id: "bikes", title: "Harbour street workshop", messageCount: 1 }
        ],
        loadSession: (id) => ({ messages: [{ role: "assistant", text: `Notes on ${id}.` }] }),
        embed: async (texts) => {
          if (texts[0]?.includes("bikes")) await slow;
          return texts.map(() => [1, 0]);
        }
      });

      const first = service.search("harbour street");
      await vi.advanceTimersByTimeAsync(5_000);
      expect((await first).map((hit) => [hit.sessionId, hit.matchType])).toEqual([
        ["bread", "semantic"],
        ["bikes", "lexical"]
      ]);

      release();
      const second = await service.search("harbour street");
      expect(second.every((hit) => hit.matchType === "semantic")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters weak semantic similarities", async () => {
    const service = new SessionSearchService({
      listSessions: () => [{ id: "weak", title: "Unrelated chat", messageCount: 1 }],
      loadSession: () => ({ messages: [{ role: "assistant", text: "A barely related note." }] }),
      embed: async (texts) =>
        texts.map((text) => (text.includes("garden benches") ? [1, 0] : [0.5, 0.866]))
    });

    await expect(service.search("garden benches")).resolves.toEqual([]);
  });

  it("drops an ended session's transcript text and keeps the others", () => {
    const loads: string[] = [];
    const service = new SessionSearchService({
      listSessions: () => [],
      loadSession: (id) => {
        loads.push(id);
        return { messages: [{ role: "assistant", text: `Notes of ${id}` }] };
      },
      embed: async () => null
    });
    const ended = { id: "ended-chat", title: "Ended", messageCount: 1 };
    const kept = { id: "kept-chat", title: "Kept", messageCount: 1 };

    service.previewOf(ended);
    service.previewOf(kept);
    service.previewOf(ended);
    expect(loads).toEqual(["ended-chat", "kept-chat"]);

    endSessionState("ended-chat");
    service.previewOf(ended);
    service.previewOf(kept);

    expect(loads).toEqual(["ended-chat", "kept-chat", "ended-chat"]);
    service.dispose();
  });

  it("shows piped input without the marks the model reads it by", async () => {
    const chat = { id: "boats", title: "Harbour", messageCount: 1 };
    const service = new SessionSearchService({
      listSessions: () => [chat],
      loadSession: () => ({
        messages: [{ role: "user", text: promptWithInput("Count the ferries", "one ferry") }]
      }),
      embed: async () => null
    });
    const [hit] = await service.search("ferries");
    expect(hit?.snippet).toBe("Count the ferries one ferry");
    expect(service.previewOf(chat)).not.toContain("stdin");
    service.dispose();
  });
});
