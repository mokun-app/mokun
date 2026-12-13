import { describe, expect, it } from "vitest";
import { endSessionState } from "../utils/session-end.js";
import { SessionSearchService } from "./session-search.js";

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
});
