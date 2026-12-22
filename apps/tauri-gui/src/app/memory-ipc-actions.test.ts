import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { memoryActionsFor } from "./memory-ipc-actions.js";

function store() {
  const calls: string[] = [];
  const chatStore = {
    executeRaw: vi.fn(async (method: string) => {
      calls.push(method);
      if (method === "getMemoryStats") {
        return { kind: "ok", result: { byCategory: { fact: 3 } } };
      }
      if (method === "listMemories") return { kind: "ok", result: { memories: [], total: 0 } };
      return { kind: "ok", result: { success: true } };
    })
  } as unknown as ChatStore;
  return { calls, actions: memoryActionsFor(chatStore) };
}

const statsCalls = (calls: string[]): number =>
  calls.filter((call) => call === "getMemoryStats").length;

describe("memoryActionsFor", () => {
  it("fetches the store counts once for a run of searches, again after a change", async () => {
    const { calls, actions } = store();
    expect((await actions.list("")).byCategory).toEqual({ fact: 3 });
    await actions.list("a");
    await actions.list("ab");
    expect(statsCalls(calls)).toBe(1);

    await actions.remove("m1");
    await actions.list("ab");
    expect(statsCalls(calls)).toBe(2);

    // An unfiltered list (mount, refresh) always refreshes them.
    await actions.list("");
    expect(statsCalls(calls)).toBe(3);

    await actions.save("m1", { topic: "t", content: "c", tags: [] });
    await actions.list("x");
    expect(statsCalls(calls)).toBe(4);
  });

  it("stores a hand-written memory through createMemory and refreshes the counts afterwards", async () => {
    const { calls, actions } = store();
    await actions.list("");

    const saved = await actions.add({
      category: "decision",
      topic: "Release day",
      content: "We release on Thursdays.",
      tags: ["release"]
    });
    await actions.list("release");

    expect(saved).toBe(true);
    expect(calls).toContain("createMemory");
    expect(statsCalls(calls)).toBe(2);
  });

  it("reports a failed export when the runtime sends no document", async () => {
    const { calls, actions } = store();

    expect(await actions.exportMarkdown()).toBe(false);
    expect(calls).toContain("exportMemories");
  });
});
