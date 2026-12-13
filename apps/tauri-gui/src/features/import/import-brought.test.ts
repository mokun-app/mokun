import { describe, expect, it } from "vitest";
import { mergeBrought } from "./import-brought.js";
import type { ImportKept } from "./use-import-flow.js";

const kept = (over: Partial<ImportKept> = {}): ImportKept => ({
  app: "chatgpt",
  profile: true,
  more: false,
  learningChats: 0,
  committed: {
    batchId: "b1",
    counts: { memories: 5, projects: 3, files: 2, chats: 0 },
    generalMemoryInactive: false,
    learning: false
  },
  ...over
});

describe("mergeBrought", () => {
  it("sums several imports and names each app once", () => {
    const first = mergeBrought(null, kept());
    const second = mergeBrought(first, kept({ app: "claude", profile: false, learningChats: 12 }));
    const third = mergeBrought(second, kept());
    expect(third).toMatchObject({
      apps: ["chatgpt", "claude"],
      profile: true,
      memories: 15,
      projects: 9,
      learningChats: 12
    });
  });
});
