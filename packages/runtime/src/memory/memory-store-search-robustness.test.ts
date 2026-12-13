import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryStore } from "./memory-store.js";
import { searchMemories } from "./memory-store-search.js";

const WS = "ws-search";

function openPair(): { store: MemoryStore; raw: DatabaseSync } {
  const dbPath = join(makeTempDirSync("mokun-mem-search-"), "memories.db");
  return { store: new MemoryStore({ dbPath }), raw: new DatabaseSync(dbPath) };
}

function remember(store: MemoryStore, topic: string, content: string, tags: string[] = []) {
  return store.create({
    workspaceHash: WS,
    sessionId: "s",
    category: "fact",
    topic,
    content,
    source: "user",
    tags
  });
}

describe("LIKE fallback search", () => {
  it("treats % and _ in the term as literal characters", () => {
    const { store, raw } = openPair();
    remember(store, "growth", "Signups grew 100% last quarter");
    remember(store, "other-growth", "Signups grew 1000 last quarter");
    remember(store, "naming", "The auth_module owns login");
    remember(store, "naming-two", "The authXmodule owns nothing");

    const topics = (term: string) =>
      searchMemories(raw, false, { workspaceHash: WS, searchTerm: term })
        .map((record) => record.topic)
        .sort();

    expect(topics("100%")).toEqual(["growth"]);
    expect(topics("auth_module")).toEqual(["naming"]);
  });

  it("matches nothing for a blank term instead of everything", () => {
    const { store, raw } = openPair();
    remember(store, "anything", "some content");
    expect(searchMemories(raw, false, { workspaceHash: WS, searchTerm: "" })).toEqual([]);
    expect(searchMemories(raw, false, { workspaceHash: WS, searchTerm: "   " })).toEqual([]);
  });
});

describe("listByTags", () => {
  it("skips a row whose tags column is not valid JSON instead of failing the query", () => {
    const { store, raw } = openPair();
    const good = remember(store, "good", "tagged properly", ["alpha"]);
    const broken = remember(store, "broken", "tags got corrupted", ["alpha"]);
    raw.prepare("UPDATE memories SET tags = ? WHERE id = ?").run("{not json", broken.id);

    expect(store.listByTags(WS, ["alpha"]).map((record) => record.id)).toEqual([good.id]);
  });
});
