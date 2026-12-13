import { describe, expect, it } from "vitest";
import { keepQueryRelevantMemories } from "./memory-context-injector.js";

describe("keepQueryRelevantMemories", () => {
  const indie = { id: "indie", category: "preference" };
  const durrenmatt = { id: "durrenmatt", category: "preference" };
  const fact = { id: "stack", category: "architecture" };

  it("drops baseline preferences that this query did not hit", () => {
    const kept = keepQueryRelevantMemories([indie, durrenmatt, fact], {
      pendingQuery: "snes battle canvas",
      queryHitIds: new Set(["indie"]),
      semanticIds: new Set()
    });
    expect(kept.map((m) => m.id)).toEqual(["indie", "stack"]);
  });

  it("keeps a preference the semantic pass already selected", () => {
    const kept = keepQueryRelevantMemories([durrenmatt], {
      pendingQuery: "write the scene",
      queryHitIds: new Set(),
      semanticIds: new Set(["durrenmatt"])
    });
    expect(kept).toEqual([durrenmatt]);
  });

  it("keeps the confidence baseline when there is no query", () => {
    const kept = keepQueryRelevantMemories([durrenmatt], { queryHitIds: new Set() });
    expect(kept).toEqual([durrenmatt]);
  });
});
