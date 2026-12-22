import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { MemoryContextInjector } from "./memory-context-injector.js";
import { buildMemoryIndex, renderMemoryIndexDelta } from "./memory-index.js";
import { commitPreparedMemoryInjectionToHistory } from "../agent/orchestrator/memory-history-commit.js";
import type { MemoryCategory, MemoryRecord } from "./types.js";

const WS = "ws-index";

const TOPICS: ReadonlyArray<readonly [MemoryCategory, string]> = [
  ["decision", "cache backend"],
  ["decision", "package manager"],
  ["decision", "release day"],
  ["fact", "billing provider"],
  ["fact", "staging host name"],
  ["fact", "invoice numbering"],
  ["convention", "commit subjects"],
  ["convention", "branch names"],
  ["context", "shop relaunch"],
  ["context", "warehouse move"],
  ["project-structure", "api folder"],
  ["preference", "short answers"]
];

function makeService(): MemoryService {
  const svc = new MemoryService({
    dbPath: join(makeTempDirSync("mokun-mem-index-"), "memories.db")
  });
  svc.embeddings.setEnabled(false);
  return svc;
}

function save(svc: MemoryService, category: MemoryCategory, topic: string): MemoryRecord {
  return svc.getStore().create({
    workspaceHash: WS,
    sessionId: "s1",
    category,
    topic,
    content: `Invented note about ${topic} for the index test.`
  });
}

function seedAll(svc: MemoryService): MemoryRecord[] {
  return TOPICS.map(([category, topic]) => save(svc, category, topic));
}

/** A conversation's history as the commit sees it: notices in the order they were written. */
function conversation(svc: MemoryService) {
  const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
  const history: string[] = [];
  const submit = async (query: string): Promise<string[]> => {
    const before = history.length;
    await injector.prepareSubmit({ query });
    commitPreparedMemoryInjectionToHistory({
      memoryInjector: injector,
      addSystemNoticeOnce: (content, options) => {
        const stated = options?.latestOnly ? history.at(-1) === content : history.includes(content);
        if (stated) return false;
        history.push(content);
        return true;
      },
      hasSystemNotice: (content) => history.includes(content)
    });
    return history.slice(before);
  };
  return { history, submit };
}

describe("buildMemoryIndex", () => {
  it("lists every topic by category in an order that does not depend on the records' order", () => {
    const svc = makeService();
    const records = seedAll(svc);

    const index = buildMemoryIndex(records, 500);
    const reversed = buildMemoryIndex([...records].reverse(), 500);

    expect(index.text).toContain("decision: cache backend · package manager · release day");
    expect(index.text).toContain("fact: billing provider · invoice numbering · staging host name");
    expect(index.entries.size).toBe(TOPICS.length);
    expect(index.stored.size).toBe(TOPICS.length);
    expect(reversed.text).toBe(index.text);
  });

  it("keeps what a person wrote when the budget cuts the list, and counts the rest", () => {
    const svc = makeService();
    const records = seedAll(svc);
    const own = svc.getStore().create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "office door code policy",
      content: "Invented note the user typed in.",
      source: "user"
    });

    const index = buildMemoryIndex([...records, own], 60);

    expect(index.text).toContain("office door code policy");
    expect(index.entries.size).toBeLessThan(TOPICS.length + 1);
    expect(index.stored.size).toBe(TOPICS.length + 1);
    expect(index.text).toMatch(/\(\d+ more are stored and not listed\.\)$/);
  });

  it("lists a topic once when two memories share it", () => {
    const svc = makeService();
    const records = [save(svc, "fact", "billing provider"), save(svc, "fact", "billing provider")];

    expect(buildMemoryIndex(records, 500).entries.size).toBe(1);
  });
});

describe("renderMemoryIndexDelta", () => {
  it("names what was added and what is gone, and nothing when the index is unchanged", () => {
    const svc = makeService();
    const records = seedAll(svc);
    const before = buildMemoryIndex(records, 500);
    const after = buildMemoryIndex(
      [
        ...records.filter((r) => r.topic !== "warehouse move"),
        save(svc, "decision", "search engine")
      ],
      500
    );

    const delta = renderMemoryIndexDelta(before.entries, after);

    expect(delta?.text).toContain("+ decision: search engine");
    expect(delta?.text).toContain("- context: warehouse move");
    expect(delta?.entries.size).toBe(TOPICS.length);
    expect(renderMemoryIndexDelta(before.entries, before)).toBeUndefined();
  });

  it("does not call a note gone that the budget only pushed out of the listing", () => {
    const svc = makeService();
    const records = seedAll(svc);
    const tight = buildMemoryIndex(records, 60);
    const strong = svc.getStore().create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "office door code policy",
      content: "Invented note the user typed in.",
      source: "user"
    });
    const after = buildMemoryIndex([...records, strong], 60);
    const pushedOut = [...tight.entries.keys()].filter((key) => !after.entries.has(key));

    const delta = renderMemoryIndexDelta(tight.entries, after);

    expect(pushedOut.length).toBeGreaterThan(0);
    expect(delta?.text).toContain("+ fact: office door code policy");
    expect(delta?.text).not.toContain("\n- ");
    for (const key of pushedOut) expect(delta?.entries.has(key)).toBe(true);
  });
});

describe("the index in a conversation's history", () => {
  it("is not written while a request can show everything stored", async () => {
    const svc = makeService();
    TOPICS.slice(0, 4).forEach(([category, topic]) => save(svc, category, topic));
    const { submit } = conversation(svc);

    const written = await submit("what is our cache backend?");

    expect(written.some((notice) => notice.includes("Project Knowledge index"))).toBe(false);
  });

  it("is written once, ahead of the request's notes, and not again for the next request", async () => {
    const svc = makeService();
    seedAll(svc);
    const { submit } = conversation(svc);

    const first = await submit("what is our cache backend?");
    const second = await submit("and the staging host name?");

    expect(first[0]).toContain("## Project Knowledge index\n");
    expect(first[0]).toContain("shop relaunch");
    expect(first[1]).toContain("## Project Knowledge (from persistent memory)");
    expect(second.some((notice) => notice.includes("Project Knowledge index"))).toBe(false);
  });

  it("adds only the change after a save and after a delete", async () => {
    const svc = makeService();
    const records = seedAll(svc);
    const { submit } = conversation(svc);
    await submit("what is our cache backend?");

    save(svc, "decision", "search engine");
    svc.softDelete(records.find((r) => r.topic === "warehouse move")!.id);
    const written = await submit("anything new?");

    const delta = written.find((notice) => notice.includes("Project Knowledge index, changed"));
    expect(delta).toContain("+ decision: search engine");
    expect(delta).toContain("- context: warehouse move");
    expect(delta).not.toContain("cache backend");
  });

  it("writes the whole index again when a compaction folded it away", async () => {
    const svc = makeService();
    seedAll(svc);
    const { history, submit } = conversation(svc);
    await submit("what is our cache backend?");
    save(svc, "decision", "search engine");

    history.length = 0;
    const written = await submit("what is our cache backend?");

    expect(written[0]).toContain("## Project Knowledge index\n");
    expect(written[0]).toContain("search engine");
  });

  it("tells a change again when the same change comes back", async () => {
    const svc = makeService();
    seedAll(svc);
    const { submit } = conversation(svc);
    await submit("what is our cache backend?");

    const first = save(svc, "decision", "search engine");
    const added = await submit("anything new?");
    svc.softDelete(first.id);
    const removed = await submit("and now?");
    save(svc, "decision", "search engine");
    const addedAgain = await submit("and now?");

    const deltaOf = (written: string[]): string | undefined =>
      written.find((notice) => notice.includes("Project Knowledge index, changed"));
    expect(deltaOf(added)).toContain("+ decision: search engine");
    expect(deltaOf(removed)).toContain("- decision: search engine");
    expect(deltaOf(addedAgain)).toBe(deltaOf(added));
  });

  it("keeps the index current when the workspace shrinks to what a request shows, and when it is cleared", async () => {
    const svc = makeService();
    const records = seedAll(svc);
    const { submit } = conversation(svc);
    await submit("what is our cache backend?");

    for (const record of records.slice(0, 4)) svc.softDelete(record.id);
    const shrunk = await submit("what is left?");
    for (const record of records.slice(4)) svc.softDelete(record.id);
    const cleared = await submit("and now?");

    expect(shrunk.join("\n")).toContain(
      "- decision: cache backend · package manager · release day"
    );
    expect(cleared.join("\n")).toContain("- preference: short answers");
    expect(cleared.some((notice) => notice.includes("(from persistent memory)"))).toBe(false);
  });

  it("gives a small workspace no index, and none after its first delta-free submits", async () => {
    const svc = makeService();
    TOPICS.slice(0, 4).forEach(([category, topic]) => save(svc, category, topic));
    const { submit } = conversation(svc);
    await submit("what is our cache backend?");

    save(svc, "decision", "search engine");
    const written = await submit("anything new?");

    expect(written.some((notice) => notice.includes("Project Knowledge index"))).toBe(false);
  });
});
