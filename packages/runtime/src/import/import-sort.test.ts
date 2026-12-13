import { describe, expect, it } from "vitest";

import type { MemoryCandidate } from "./import-bundle.js";
import { mergeExactDuplicates, sortImport } from "./import-sort.js";

function candidate(
  id: string,
  text: string,
  extra: Partial<MemoryCandidate> = {}
): MemoryCandidate {
  return { id, text, flags: { secret: false, past: false }, defaultKeep: true, ...extra };
}

function fakeGateway(reply: string | Error): {
  gateway: { streamChatCompletion: () => AsyncGenerator<never> };
  prompts: string[];
} {
  const prompts: string[] = [];
  return {
    prompts,
    gateway: {
      streamChatCompletion: ((request: { messages: Array<{ content: string }> }) => {
        prompts.push(request.messages[1]!.content);
        return (async function* () {
          if (reply instanceof Error) throw reply;
          yield { choices: [{ index: 0, delta: { content: reply } }] } as never;
        })();
      }) as never
    }
  };
}

const MEMORIES = [
  candidate("m1", "Wants short answers", { date: "2023-03-01" }),
  candidate("m2", "Travelling to Lisbon next week", { date: "2024-01-10" }),
  candidate("m3", "Prefers long answers", { date: "2024-06-01" }),
  candidate("m4", "wants  SHORT answers")
];

describe("sortImport", () => {
  it("categorizes, flags past plans and supersessions and proposes profile and style", async () => {
    const { gateway, prompts } = fakeGateway(
      [
        "1 | preference | superseded:3",
        "2 | context | past",
        "3 | preference | ok",
        "name | Mara",
        "style | length | thorough",
        "style | emoji | maybe",
        "style | language | de"
      ].join("\n")
    );
    const result = await sortImport({
      memories: MEMORIES,
      gateway,
      modelId: "test-model",
      now: new Date("2024-08-01T00:00:00Z")
    });
    expect(result.sorted).toBe(true);
    expect(prompts[0]).toContain("Today is 2024-08-01");
    // The exact duplicate (case and spacing) was merged before the call.
    expect(result.memories.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    const byId = new Map(result.memories.map((m) => [m.id, m]));
    expect(byId.get("m1")).toMatchObject({ flags: { supersededBy: "m3" }, defaultKeep: false });
    expect(byId.get("m2")).toMatchObject({
      category: "context",
      flags: { past: true },
      defaultKeep: false
    });
    expect(byId.get("m3")).toMatchObject({ category: "preference", defaultKeep: true });
    expect(result.profile).toEqual({ preferredName: "Mara" });
    expect(result.style).toEqual({ answerLength: "thorough", answerLanguage: "de" });
  });

  it("returns the candidates unsorted without a model", async () => {
    const result = await sortImport({ memories: MEMORIES });
    expect(result.sorted).toBe(false);
    expect(result.memories.every((m) => m.category === undefined)).toBe(true);
  });

  it("returns them unsorted when the call fails", async () => {
    const { gateway } = fakeGateway(new Error("offline"));
    const result = await sortImport({ memories: MEMORIES, gateway, modelId: "test-model" });
    expect(result.sorted).toBe(false);
    expect(result.memories.length).toBeGreaterThan(0);
    expect(result.profile).toBeUndefined();
  });
});

describe("mergeExactDuplicates", () => {
  it("keeps the newest dated copy of the same text", () => {
    const merged = mergeExactDuplicates([
      candidate("a", "Likes tea", { date: "2023-01-01" }),
      candidate("b", "likes  tea", { date: "2024-01-01" }),
      candidate("c", "Other fact")
    ]);
    expect(merged.map((m) => m.id)).toEqual(["b", "c"]);
  });
});
