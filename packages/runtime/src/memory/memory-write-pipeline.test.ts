import { afterEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { MemoryService } from "./memory-service.js";

const WS = "pipeline-ws";

function makeService(): MemoryService {
  return new MemoryService({ dbPath: join(makeTempDirSync("mokun-memory-pipeline-"), "mem.db") });
}

const base = {
  workspaceHash: WS,
  sessionId: "s",
  category: "preference",
  topic: "editor"
} as const;

describe("createMemory supersession", () => {
  const services: MemoryService[] = [];
  afterEach(() => services.splice(0));

  it("keeps a user-written memory when a model write states full confidence", () => {
    const svc = makeService();
    services.push(svc);
    const user = svc.create({
      ...base,
      content: "Prefers Helix with a dark theme.",
      source: "user"
    });
    const agent = svc.create({
      ...base,
      content: "Uses Zed on a laptop display.",
      source: "agent-tool",
      confidence: 1.0
    });
    expect(agent.superseded).toBeUndefined();
    expect(svc.getById(user.record.id)?.state).toBe("live");
    expect(agent.record.confidence).toBeLessThan(1);
  });

  it("still lets a newer agent write retire an older agent memory", () => {
    const svc = makeService();
    services.push(svc);
    const first = svc.create({
      ...base,
      content: "Prefers Helix with a dark theme.",
      source: "agent-tool",
      confidence: 0.7
    });
    const second = svc.create({
      ...base,
      content: "Uses Zed on a laptop display.",
      source: "agent-tool",
      confidence: 0.9
    });
    expect(second.superseded).toEqual([first.record.id]);
    expect(svc.getById(first.record.id)?.state).toBe("superseded");
  });

  it("lets a user write retire an agent memory", () => {
    const svc = makeService();
    services.push(svc);
    const agent = svc.create({
      ...base,
      content: "Prefers Helix with a dark theme.",
      confidence: 0.9
    });
    const user = svc.create({ ...base, content: "Uses Zed on a laptop display.", source: "user" });
    expect(user.superseded).toEqual([agent.record.id]);
  });
});

describe("createWithSemanticDedup under concurrency", () => {
  /** An embedder whose answer arrives a few ticks late, like a model queue. */
  const lateProvider: EmbeddingProvider = {
    id: "late-embed",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => {},
    embed: async (texts) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return texts.map(() => [1, 0]);
    }
  };

  it("stores one record when the same fact is saved twice at once", async () => {
    const svc = new MemoryService({
      dbPath: join(makeTempDirSync("mokun-memory-pipeline-"), "mem.db"),
      embeddingProvider: lateProvider
    });
    const fact = { ...base, content: "The team meets on Tuesdays at ten." };

    const [first, second] = await Promise.all([
      svc.createWithSemanticDedup({ ...fact, topic: "meeting-day" }),
      svc.createWithSemanticDedup({ ...fact, topic: "weekly-meeting" })
    ]);

    expect(first.confirmedExisting || second.confirmedExisting).toBe(true);
    const live = svc
      .getStore()
      .getAllForWorkspace(WS)
      .filter((m) => m.state === "live");
    expect(live).toHaveLength(1);
  });
});
