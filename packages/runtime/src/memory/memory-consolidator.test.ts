/**
 * Consolidation tests — clustering via injected fake embeddings, rewriting
 * via a fake gateway; no real model anywhere.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { MemoryConsolidator } from "./memory-consolidator.js";
import type { EmbeddingKind, EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";

const WS = "consolidate-test-ws";
const SESSION = "consolidate-test-session";

let testDbDir: string;

beforeEach(() => {
  testDbDir = makeTempDirSync("mokun-consolidate-test-");
});

/** "auth" texts share one axis (cluster), "style" texts another. */
function vectorFor(text: string): number[] {
  const t = text.toLowerCase();
  if (t.includes("login") || t.includes("auth") || t.includes("session")) return [1, 0, 0];
  if (t.includes("css") || t.includes("tailwind")) return [0, 1, 0];
  return [0, 0, 1];
}

class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly id = "test-embed";
  readonly dimensions = 3;
  isReady(): boolean {
    return true;
  }
  async warmup(): Promise<void> {}
  async embed(texts: string[], _kind: EmbeddingKind = "document"): Promise<number[][]> {
    return texts.map(vectorFor);
  }
}

function makeService() {
  const dbPath = join(testDbDir, `mem-${Math.random().toString(36).slice(2)}.db`);
  return new MemoryService({ dbPath, embeddingProvider: new FakeEmbeddingProvider() });
}

function fakeGateway(reply: string): {
  gateway: { streamChatCompletion: () => AsyncGenerator<{ choices: [] }> };
  calls: () => number;
} {
  let calls = 0;
  return {
    gateway: {
      streamChatCompletion: () => {
        calls++;
        return (async function* () {
          yield { choices: [{ index: 0, delta: { content: reply } }] } as never;
        })();
      }
    },
    calls: () => calls
  };
}

function seedAuthCluster(
  svc: MemoryService,
  source: "agent-tool" | "user" | "manual" = "agent-tool"
): void {
  const facts = [
    ["login route", "the login route is /api/login"],
    ["session storage", "auth sessions are stored in redis"],
    ["auth timeout", "login sessions expire after 30 minutes"]
  ] as const;
  for (const [topic, content] of facts) {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic,
      content,
      confidence: 0.6,
      source
    });
  }
}

const CONSOLIDATED_REPLY = JSON.stringify([
  {
    category: "fact",
    topic: "auth session handling",
    content:
      "The login route is /api/login; auth sessions are stored in redis and expire after 30 minutes."
  }
]);

describe("MemoryConsolidator", () => {
  it("rewrites a related cluster into one denser memory and retires the originals", async () => {
    const svc = makeService();
    seedAuthCluster(svc);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "tailwind only",
      content: "use tailwind css classes",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const { gateway, calls } = fakeGateway(CONSOLIDATED_REPLY);
    const consolidator = new MemoryConsolidator({
      gateway,
      memoryService: svc,
      getModelId: () => "test-model",
      minIntervalMs: 0
    });

    const retired = await consolidator.run(WS);
    expect(retired).toBe(3);
    expect(calls()).toBe(1);

    const live = svc.list({ workspaceHash: WS, minConfidence: 0 }).results;
    expect(live).toHaveLength(2);
    const consolidated = live.find((m) => m.tags.includes("consolidated"));
    expect(consolidated?.topic).toBe("auth session handling");
    // A rewrite must not fabricate certainty: capped at the strongest member.
    expect(consolidated?.confidence).toBe(0.6);
    // The unrelated convention memory is untouched.
    expect(live.some((m) => m.topic === "tailwind only")).toBe(true);
  });

  it("inherits the newest cluster createdAt so a rewrite is not dated today", async () => {
    const svc = makeService();
    const oldest = Date.UTC(2025, 5, 1);
    const newest = Date.UTC(2026, 2, 12);
    const facts = [
      ["login route", "the login route is /api/login", oldest],
      ["session storage", "auth sessions are stored in redis", oldest + 1],
      ["auth timeout", "login sessions expire after 30 minutes", newest]
    ] as const;
    for (const [topic, content, createdAt] of facts) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic,
        content,
        confidence: 0.6,
        source: "agent-tool",
        createdAt
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 25));

    const { gateway } = fakeGateway(CONSOLIDATED_REPLY);
    const consolidator = new MemoryConsolidator({
      gateway,
      memoryService: svc,
      getModelId: () => "test-model",
      minIntervalMs: 0
    });
    expect(await consolidator.run(WS)).toBe(3);
    const consolidated = svc
      .list({ workspaceHash: WS, minConfidence: 0 })
      .results.find((m) => m.tags.includes("consolidated"));
    expect(consolidated?.createdAt).toBe(newest);
    expect(consolidated?.createdAt).toBeLessThan(Date.now() - 1000);
  });

  it.each(["user", "manual"] as const)("never rewrites %s-sourced memories", async (source) => {
    const svc = makeService();
    seedAuthCluster(svc, source);
    await new Promise((resolve) => setTimeout(resolve, 25));

    const { gateway, calls } = fakeGateway(CONSOLIDATED_REPLY);
    const consolidator = new MemoryConsolidator({
      gateway,
      memoryService: svc,
      getModelId: () => "test-model",
      minIntervalMs: 0
    });

    expect(await consolidator.run(WS)).toBe(0);
    expect(calls()).toBe(0);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).results).toHaveLength(3);
  });

  it("changes nothing when the model says the facts are distinct", async () => {
    const svc = makeService();
    seedAuthCluster(svc);
    await new Promise((resolve) => setTimeout(resolve, 25));

    const { gateway } = fakeGateway("[]");
    const consolidator = new MemoryConsolidator({
      gateway,
      memoryService: svc,
      getModelId: () => "test-model",
      minIntervalMs: 0
    });

    expect(await consolidator.run(WS)).toBe(0);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).results).toHaveLength(3);
  });

  it("throttles passes to the configured interval", async () => {
    const svc = makeService();
    seedAuthCluster(svc);
    await new Promise((resolve) => setTimeout(resolve, 25));

    const { gateway, calls } = fakeGateway(CONSOLIDATED_REPLY);
    const consolidator = new MemoryConsolidator({
      gateway,
      memoryService: svc,
      getModelId: () => "test-model",
      minIntervalMs: 60_000
    });

    expect(await consolidator.run(WS)).toBe(3);
    // The pass duration feeds the model's learned deadline.
    expect(
      resolveDeadline(
        opClass("generate", "memory-consolidation", "test-model"),
        failOpenBounds(60_000)
      )
    ).toMatchObject({ backoff: 0 });
    // Immediately again — throttled, no second model call.
    expect(await consolidator.run(WS)).toBe(0);
    expect(calls()).toBe(1);
  });
});

/** Memories whose vectors are given directly, as angles in a plane. */
function seedAngles(svc: MemoryService, angles: number[]): void {
  const store = svc.getStore();
  angles.forEach((degrees, index) => {
    const record = store.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: `m${index + 1}`,
      content: `fact number ${index + 1}`,
      confidence: 0.6,
      source: "agent-observation"
    });
    const radians = (degrees * Math.PI) / 180;
    store.storeEmbedding(record.id, "test-embed", [Math.cos(radians), Math.sin(radians), 0]);
  });
}

/** Topics of the cluster the model was asked to rewrite, in prompt order. */
function promptedTopics(prompts: string[]): string[] {
  return [...(prompts[0] ?? "").matchAll(/^\d+\. \[fact\] \(\S+\) (m\d+):/gm)].map((m) => m[1]!);
}

function recordingConsolidator(svc: MemoryService, minIntervalMs = 0) {
  const prompts: string[] = [];
  const consolidator = new MemoryConsolidator({
    gateway: {
      streamChatCompletion: (request: { messages: Array<{ content?: unknown }> }) => {
        prompts.push(String(request.messages[1]!.content));
        return (async function* () {})() as never;
      }
    },
    memoryService: svc,
    getModelId: () => "test-model",
    minIntervalMs
  });
  return { consolidator, prompts };
}

describe("MemoryConsolidator cluster scan", () => {
  // Related means a cosine of at least 0.73, an angle of at most about 43 degrees.

  it("lets a sub-threshold seed leave its neighbours free for the cluster they belong to", async () => {
    const svc = makeService();
    // m1 reaches only m2 (a pair, too small); m2 reaches m1 and m3. Had m1 claimed
    // m2 while it was only a candidate, m3 would have no cluster left to join.
    seedAngles(svc, [0, 40, 80]);
    const { consolidator, prompts } = recordingConsolidator(svc);

    await consolidator.run(WS);

    expect(promptedTopics(prompts)).toEqual(["m2", "m1", "m3"]);
  });

  it("caps a cluster at six and leaves the rest for later seeds", async () => {
    const svc = makeService();
    seedAngles(svc, [0, 2, 4, 6, 8, 10, 12, 14]);
    const { consolidator, prompts } = recordingConsolidator(svc);

    await consolidator.run(WS);

    expect(promptedTopics(prompts)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
  });

  it("picks the larger of two clusters and never reuses a claimed member", async () => {
    const svc = makeService();
    // m1..m3 sit around 0 degrees, m4..m8 around 100; m3 and m4 are 50 apart.
    seedAngles(svc, [0, 5, 10, 100, 104, 108, 112, 116]);
    const { consolidator, prompts } = recordingConsolidator(svc);

    await consolidator.run(WS);

    expect(promptedTopics(prompts)).toEqual(["m4", "m5", "m6", "m7", "m8"]);
  });

  it("finds nothing among unrelated memories", async () => {
    const svc = makeService();
    seedAngles(svc, [0, 50, 100, 150]);
    const { consolidator, prompts } = recordingConsolidator(svc);

    expect(await consolidator.run(WS)).toBe(0);
    expect(prompts).toHaveLength(0);
  });

  it("scans once per interval even when it finds no cluster", async () => {
    const svc = makeService();
    seedAngles(svc, [0, 50, 100, 150]);
    const load = vi.spyOn(svc.getStore(), "loadEmbeddingsForWorkspaces");
    const { consolidator } = recordingConsolidator(svc, 60_000);

    await consolidator.run(WS);
    await consolidator.run(WS);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not start a second scan while one is running", async () => {
    const svc = makeService();
    seedAngles(svc, [0, 50, 100, 150]);
    const load = vi.spyOn(svc.getStore(), "loadEmbeddingsForWorkspaces");
    const { consolidator } = recordingConsolidator(svc, 0);

    await Promise.all([consolidator.run(WS), consolidator.run(WS)]);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("lets timers run while it scans a large store", async () => {
    const svc = makeService();
    const store = svc.getStore();
    const dimensions = 768;
    let state = 3;
    const next = (): number => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32 - 0.5;
    };
    for (let i = 0; i < 400; i++) {
      const record = store.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic: `m${i}`,
        content: `fact number ${i}`,
        confidence: 0.6,
        source: "agent-observation"
      });
      store.storeEmbedding(record.id, "test-embed", Array.from({ length: dimensions }, next));
    }
    const { consolidator, prompts } = recordingConsolidator(svc);
    let ticks = 0;
    const ticker = setInterval(() => ticks++, 1);

    await consolidator.run(WS);
    clearInterval(ticker);

    expect(prompts).toHaveLength(0); // random 768-d vectors are unrelated
    expect(ticks).toBeGreaterThan(1);
  });
});
