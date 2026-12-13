import { describe, expect, it } from "vitest";

import {
  isForeignMemoryWorkspace,
  normalizeMemoryLinkIds,
  selectMemoriesPreferringPrimary,
  MAX_MEMORY_LINKS
} from "./memory-link-scope.js";
import type { MemoryRecord } from "./types.js";

function mem(
  partial: Partial<MemoryRecord> & Pick<MemoryRecord, "id" | "workspaceHash">
): MemoryRecord {
  return {
    sessionId: "s",
    category: "fact",
    topic: partial.topic ?? partial.id,
    content: partial.content ?? `content for ${partial.id}`,
    confidence: partial.confidence ?? 0.8,
    source: "agent-tool",
    lastValidatedAt: 1,
    createdAt: 1,
    supersedes: undefined,
    tags: [],
    sessionIdRef: "s",
    state: "live",
    deletedAt: undefined,
    ...partial
  };
}

describe("normalizeMemoryLinkIds", () => {
  it("dedupes, drops self and default-chat, and caps", () => {
    expect(
      normalizeMemoryLinkIds(
        [
          "a",
          " a ",
          "default-chat",
          "self",
          "b",
          "self",
          ...Array.from({ length: 20 }, (_, i) => `p${i}`)
        ],
        "self"
      )
    ).toEqual(["a", "b", ...Array.from({ length: MAX_MEMORY_LINKS - 2 }, (_, i) => `p${i}`)]);
  });

  it("returns empty for garbage", () => {
    expect(normalizeMemoryLinkIds(null)).toEqual([]);
    expect(normalizeMemoryLinkIds("a")).toEqual([]);
    expect(normalizeMemoryLinkIds([1, "", "  "])).toEqual([]);
  });
});

describe("selectMemoriesPreferringPrimary", () => {
  it("caps linked slots while keeping ranked primary memories", () => {
    const ranked = [
      mem({ id: "l1", workspaceHash: "other", topic: "linked-1" }),
      mem({ id: "p1", workspaceHash: "home", topic: "primary-1" }),
      mem({ id: "l2", workspaceHash: "other", topic: "linked-2" }),
      mem({ id: "l3", workspaceHash: "other", topic: "linked-3" }),
      mem({ id: "l4", workspaceHash: "other", topic: "linked-4" }),
      mem({ id: "p2", workspaceHash: "home", topic: "primary-2" })
    ];

    const { memories } = selectMemoriesPreferringPrimary(ranked, {
      primaryWorkspaceHash: "home",
      maxTokens: 10_000,
      maxResults: 10,
      linkedSlotRatio: 0.3 // floor(10*0.3)=3
    });

    const ids = memories.map((m) => m.id);
    expect(ids).toContain("p1");
    expect(ids).toContain("p2");
    expect(ids.filter((id) => id.startsWith("l"))).toHaveLength(3);
    expect(ids).not.toContain("l4");
  });

  it("treats every workspace but the primary one as foreign", () => {
    expect(isForeignMemoryWorkspace("home", "home")).toBe(false);
    expect(isForeignMemoryWorkspace("other", "home")).toBe(true);
  });
});
