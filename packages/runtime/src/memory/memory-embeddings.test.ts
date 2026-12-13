/**
 * Semantic memory tests — embedding storage, semantic search, hybrid RRF
 * fusion in recall and injection, and graceful degradation when the embedding
 * model has not finished loading. Uses an injected fake provider; no real model.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { join } from "node:path";

import { MemoryService } from "./memory-service.js";
import { buildMemoryRetrievalQuery, MemoryContextInjector } from "./memory-context-injector.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import { failOpenBounds } from "../utils/deadline.js";
import { EMBED_OVERLAY_DEADLINE_MS } from "../embeddings/embedding-policy.js";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";
import type { EmbeddingKind, EmbeddingProvider } from "../embeddings/embedding-provider.js";

const WS = "embed-test-ws";
const SESSION = "embed-test-session";

let testDbDir: string;

beforeEach(() => {
  testDbDir = makeTempDirSync("mokun-embed-test-");
});

/**
 * Deterministic fake provider: maps known phrases to fixed unit vectors so
 * cosine similarity is predictable. "authentication" topics cluster on one
 * axis, "styling" topics on another. Flip `mode` to simulate a model that has
 * not loaded yet.
 */
/** "auth" texts share one axis, "style" another, "storage" sits between auth and style. */
function vectorFor(text: string): number[] {
  const t = text.toLowerCase();
  if (t.includes("login") || t.includes("auth") || t.includes("sign in")) return [1, 0, 0];
  if (t.includes("style") || t.includes("css") || t.includes("tailwind")) return [0, 1, 0];
  if (t.includes("storage") || t.includes("persist")) return [1, 0.75, 0];
  return [0, 0, 1];
}

class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly id = "test-embed";
  readonly dimensions = 3;
  mode: "ok" | "fail" | "hang" = "ok";
  isReady(): boolean {
    return this.mode === "ok";
  }
  async warmup(): Promise<void> {}
  async embed(texts: string[], _kind: EmbeddingKind = "document"): Promise<number[][]> {
    if (this.mode === "fail") throw new Error("model not loaded");
    if (this.mode === "hang") return new Promise(() => {});
    return texts.map(vectorFor);
  }
}

function makeService(provider: FakeEmbeddingProvider = new FakeEmbeddingProvider()) {
  const dbPath = join(testDbDir, `mem-${Math.random().toString(36).slice(2)}.db`);
  const svc = new MemoryService({ dbPath, embeddingProvider: provider });
  return { svc, provider };
}

describe("MemoryEmbeddingService", () => {
  it("embeds memories on create and finds them semantically", async () => {
    const { svc } = makeService();

    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.9
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "tailwind only",
      content: "use tailwind css classes",
      confidence: 0.9
    });
    // scheduleEmbed is fire-and-forget — let the microtask queue drain.
    await new Promise((resolve) => setTimeout(resolve, 25));

    // "authentication" shares zero tokens with "sign in handler" — lexical
    // search cannot find it, semantic search can.
    const scores = await svc.embeddings.semanticSearch("authentication flow", [WS]);
    expect(scores.size).toBeGreaterThanOrEqual(1);
    const topId = [...scores.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    expect(svc.getById(topId)?.topic).toBe("sign in handler");
  });

  it("backfills memories saved while the model was still loading", async () => {
    const provider = new FakeEmbeddingProvider();
    provider.mode = "fail"; // model not ready yet
    const { svc } = makeService(provider);
    // Memory saved without a vector while the model is still loading.
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    provider.mode = "ok"; // model finished loading
    const backfilled = await svc.embeddings.backfillMissing([WS]);
    expect(backfilled).toBe(1);

    const scores = await svc.embeddings.semanticSearch("auth", [WS]);
    expect(scores.size).toBe(1);
  });

  it("health check reports a model that failed to load", async () => {
    const provider = new FakeEmbeddingProvider();
    provider.mode = "fail";
    const { svc } = makeService(provider);
    const health = await svc.embeddings.healthCheck();
    expect(health.healthy).toBe(false);
    expect(svc.embeddings.getStatus().healthy).toBe(false);
  });
});

describe("hybrid recall (RRF)", () => {
  it("surfaces semantic-only hits that lexical search misses", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    // Zero token overlap with the stored memory.
    const result = await tool.executeHybrid({ query: "authentication" });
    expect(result.success).toBe(true);
    expect(result.memories?.some((m) => m.topic === "sign in handler")).toBe(true);
  });

  it("falls back to the lexical result when the model is unavailable", async () => {
    const provider = new FakeEmbeddingProvider();
    const { svc } = makeService(provider);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    provider.mode = "fail";
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = await tool.executeHybrid({ query: "login" });
    expect(result.success).toBe(true);
    expect(result.memories?.some((m) => m.topic === "login route")).toBe(true);
  });
});

describe("semantic relevance threshold", () => {
  it("returns no semantic hits for an unrelated query instead of top-K junk", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    // "Toukane" maps to the unrelated axis — cosine 0 against the stored
    // memory. The old 0.1 floor returned the nearest memories anyway.
    const scores = await svc.embeddings.semanticSearch("Toukane bird facts", [WS]);
    expect(scores.size).toBe(0);

    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = await tool.executeHybrid({ query: "Toukane bird facts" });
    expect(result.totalCount).toBe(0);
  });
});

describe("write-time semantic dedup", () => {
  it("confirms an existing near-duplicate instead of inserting a copy", async () => {
    const { svc } = makeService();
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.7
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    const before = svc.getById(record.id)!;

    // Paraphrase — zero shared topic string, same embedding cluster.
    const result = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth endpoint",
      content: "the sign in endpoint lives at /api/login",
      confidence: 0.7
    });

    expect(result.confirmedExisting).toBe(true);
    expect(result.record.id).toBe(record.id);
    expect(result.record.confidence).toBeGreaterThan(before.confidence);
    expect(result.record.confidence).toBeLessThanOrEqual(0.95);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0.1 }).results.length).toBe(1);
  });

  it("does not confirm across categories and still inserts", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.7
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const result = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "auth decision",
      content: "we decided the sign in flow uses /api/login",
      confidence: 0.7
    });
    expect(result.confirmedExisting).toBe(false);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0.1 }).results.length).toBe(2);
  });

  it("keeps a same-theme memory and reports it beside the new one", async () => {
    const { svc } = makeService();
    const { record: existing } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "session storage",
      content: "cache storage of user sessions with 30 minute expiry",
      confidence: 0.6
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Fake vectors: storage [1,0.75,0] vs auth axis [1,0,0] → cos 0.8, inside
    // the 0.73–0.91 related band and below the near-duplicate bar. The write
    // is the more confident one, which used to retire the older record.
    const result = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth backend switch",
      content: "the auth backend moved from the cache layer to postgres",
      confidence: 0.7
    });

    expect(result.confirmedExisting).toBe(false);
    expect(result.superseded).toBeUndefined();
    expect(result.contradiction).toBeUndefined();
    expect(result.related?.map((record) => record.id)).toEqual([existing.id]);
    expect(svc.getById(existing.id)?.state).toBe("live");
    expect(svc.list({ workspaceHash: WS, minConfidence: 0.1 }).results.length).toBe(2);
  });

  it("does not let two related saves retire each other in turn", async () => {
    const { svc } = makeService();
    const save = (topic: string, content: string) =>
      svc.createWithSemanticDedup({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic,
        content,
        confidence: 0.9
      });
    const first = await save("session storage", "cache storage of user sessions");
    const second = await save("auth backend", "the auth backend reads from postgres");
    // What a model did on reading "contradiction: review": save the first fact again.
    const again = await save("session storage rule", "storage of user sessions in the cache");

    expect(second.related?.map((record) => record.id)).toEqual([first.record.id]);
    expect(second.superseded).toBeUndefined();
    expect(again.superseded).toBeUndefined();
    for (const id of [first.record.id, second.record.id]) {
      expect(svc.getById(id)?.state, id).toBe("live");
    }
  });

  it("reports no neighbour of another category", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "session storage",
      content: "cache storage of user sessions with 30 minute expiry",
      confidence: 0.6
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    const result = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth backend switch",
      content: "the auth backend moved from the cache layer to postgres",
      confidence: 0.7
    });
    expect(result.related).toBeUndefined();
  });

  it("still replaces a memory saved again under its own topic", async () => {
    const { svc } = makeService();
    const first = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "deploy target",
      content: "tailwind css classes",
      confidence: 0.7
    });
    const second = await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "deploy target",
      content: "the sign in handler lives elsewhere now",
      confidence: 0.7
    });
    expect(second.superseded).toEqual([first.record.id]);
    expect(svc.getById(first.record.id)?.state).toBe("superseded");
  });
});

describe("query-aware injection with semantic fusion", () => {
  it("injects a semantically related memory the lexical pass misses", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.6
    });
    for (let i = 0; i < 3; i++) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "convention",
        topic: `style rule ${i}`,
        content: `tailwind css convention number ${i}`,
        confidence: 0.95
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 25));

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      maxMemories: 2
    });
    // "authentication" has no token overlap with "sign in handler".
    await injector.prepareForSubmit("debug the authentication problem");
    const result = injector.buildInjectionMessage();
    expect(result.systemMessage ?? "").toContain("sign in handler");
  });

  it("does not stall the submit when the model is unavailable", async () => {
    const provider = new FakeEmbeddingProvider();
    provider.mode = "fail";
    const { svc } = makeService(provider);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });

    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const started = Date.now();
    await injector.prepareForSubmit("fix the login route");
    expect(Date.now() - started).toBeLessThan(2_000);
    // Lexical retrieval still works.
    expect(injector.buildInjectionMessage().systemMessage ?? "").toContain("login route");
  });

  it("degrades to lexical when the embed call HANGS (cold/starved model)", async () => {
    const provider = new FakeEmbeddingProvider();
    provider.mode = "hang";
    const { svc } = makeService(provider);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });

    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    vi.useFakeTimers();
    try {
      const pending = injector.prepareForSubmit("fix the login route");
      await vi.advanceTimersByTimeAsync(1_600); // past the 1.5s semantic deadline
      await pending;
      // The cut is remembered: the next submit waits longer than the prior.
      expect(
        resolveDeadline(
          opClass("embed", "memory-submit"),
          failOpenBounds(EMBED_OVERLAY_DEADLINE_MS)
        )
      ).toMatchObject({ ms: 2 * EMBED_OVERLAY_DEADLINE_MS, backoff: 1 });
    } finally {
      vi.useRealTimers();
    }
    expect(injector.buildInjectionMessage().systemMessage ?? "").toContain("login route");
  });
});

describe("buildMemoryRetrievalQuery", () => {
  it("puts the current message first and previous turns newest-first", () => {
    const query = buildMemoryRetrievalQuery("what about the other one?", [
      "older question about css",
      "tell me about the login flow"
    ]);
    expect(query).toBe(
      "what about the other one?\ntell me about the login flow\nolder question about css"
    );
  });

  it("drops empty context and caps long previous messages", () => {
    const query = buildMemoryRetrievalQuery("current", ["", "   ", "x".repeat(500)]);
    expect(query).toBe(`current\n${"x".repeat(300)}`);
  });

  it("retrieves memories for a terse follow-up via the previous turn's context", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    // The current message alone matches nothing; the previous turn does.
    await injector.prepareForSubmit(
      buildMemoryRetrievalQuery("and what about the other one?", [
        "debug the authentication problem"
      ])
    );
    expect(injector.buildInjectionMessage().systemMessage ?? "").toContain("sign in handler");
  });
});

describe("atomic memory submit preparation", () => {
  it("runs semantic search at most once per submit key", async () => {
    const { svc } = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    const spy = vi.spyOn(svc.embeddings, "semanticSearch");
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const query = buildMemoryRetrievalQuery("and the other one?", ["debug authentication"]);
    await injector.prepareSubmit({
      query,
      submitKey: "s1"
    });
    await injector.prepareSubmit({
      query,
      submitKey: "s1"
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(injector.getPreparedQuery()).toBe(query);
  });

  it("performs no retrieval on submit-gated turns", async () => {
    const { svc } = makeService();
    const spy = vi.spyOn(svc.embeddings, "semanticSearch");
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const outcome = await injector.prepareSubmit({
      query: "hi",
      gated: true,
      submitKey: "gated"
    });
    expect(outcome).toBe("gated");
    expect(spy).not.toHaveBeenCalled();
    expect(injector.buildInjectionMessage().memoryCount).toBe(0);
  });

  it("prepares two consecutive submits without cross-submit leakage", async () => {
    const { svc } = makeService();
    const spy = vi.spyOn(svc.embeddings, "semanticSearch");
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    await injector.prepareSubmit({
      query: "first submit about auth",
      submitKey: "a"
    });
    expect(injector.getPreparedQuery()).toBe("first submit about auth");
    await injector.prepareSubmit({
      query: "second submit about css",
      submitKey: "b"
    });
    expect(injector.getPreparedQuery()).toBe("second submit about css");
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("hybrid recall deadline", () => {
  it("returns the lexical result when the embed call hangs", async () => {
    const provider = new FakeEmbeddingProvider();
    const { svc } = makeService(provider);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login route",
      content: "login route is /api/login",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    provider.mode = "hang";
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    vi.useFakeTimers();
    try {
      const pending = tool.executeHybrid({ query: "login" });
      await vi.advanceTimersByTimeAsync(2_600); // past the 2.5s hybrid deadline
      const result = await pending;
      expect(result.success).toBe(true);
      expect(result.memories?.some((m) => m.topic === "login route")).toBe(true);
      // The cut is remembered: the next wait is longer than the prior.
      expect(
        resolveDeadline(opClass("embed", "memory-recall"), failOpenBounds(2_500))
      ).toMatchObject({ ms: 5_000, backoff: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("semantic memory kill-switch", () => {
  it("skips embeds and semantic search when disabled", async () => {
    const provider = new FakeEmbeddingProvider();
    const { svc } = makeService(provider);
    svc.embeddings.setEnabled(false);

    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "sign in handler",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.9
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(svc.embeddings.isEnabled()).toBe(false);
    expect(svc.embeddings.getStatus().enabled).toBe(false);
    expect(await svc.embeddings.embed(["hello"])).toBeNull();
    expect((await svc.embeddings.semanticSearch("sign in", [WS])).size).toBe(0);
    expect(await svc.embeddings.backfillMissing([WS])).toBe(0);
    expect((await svc.embeddings.healthCheck()).healthy).toBe(false);
  });

  it("notifies once on first successful model use", async () => {
    const provider = new FakeEmbeddingProvider();
    const { svc } = makeService(provider);
    let calls = 0;
    svc.embeddings.setOnFirstModelUse(() => {
      calls += 1;
    });

    await svc.embeddings.embed(["hello"]);
    await svc.embeddings.embed(["again"]);
    expect(calls).toBe(1);
  });
});

describe("vector caching and double-embed prevention", () => {
  it("serves repeated loads from the cache and invalidates on storeEmbedding", async () => {
    const { svc } = makeService();
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "cached fact",
      content: "some fact worth caching",
      confidence: 0.9
    });
    await svc.embeddings.embedAndStore([svc.getById(record.id)!]);

    // First load populates the cache; second load serves from it.
    const first = await svc.getStore().loadEmbeddingsForWorkspaces("test-embed", [WS]);
    const second = await svc.getStore().loadEmbeddingsForWorkspaces("test-embed", [WS]);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);

    // A new vector is patched into the cache — the updated row must be visible.
    svc.getStore().storeEmbedding(record.id, "test-embed", [0, 0, 1]);
    const third = await svc.getStore().loadEmbeddingsForWorkspaces("test-embed", [WS]);
    expect(third[0]?.vector).toEqual([0, 0, 1]);
  });

  it("patches cached vectors in place and matches a cold load", async () => {
    const { svc } = makeService();
    const store = svc.getStore();
    const make = (topic: string, workspaceHash: string) =>
      svc.create({
        workspaceHash,
        sessionId: SESSION,
        category: "fact",
        topic,
        content: `${topic} content that is long enough`,
        confidence: 0.9
      }).record;
    const first = make("first fact", WS);
    const second = make("second fact", WS);
    const foreign = make("foreign fact", "other-workspace");
    store.storeEmbedding(first.id, "model-a", [1, 0]);
    expect(
      (await store.loadEmbeddingsForWorkspaces("model-a", [WS])).map((e) => e.memoryId)
    ).toEqual([first.id]);
    expect(await store.loadEmbeddingsForWorkspaces("model-b", [WS])).toEqual([]);

    store.storeEmbedding(second.id, "model-a", [0, 1]);
    store.storeEmbedding(foreign.id, "model-a", [1, 1]);
    // One embedding row per memory: re-embedding with another model moves it.
    store.storeEmbedding(first.id, "model-b", [2, 2]);

    const warm = async (model: string) =>
      (await store.loadEmbeddingsForWorkspaces(model, [WS]))
        .map((e) => [e.memoryId, e.vector])
        .sort();
    const patched = { a: await warm("model-a"), b: await warm("model-b") };
    expect(patched.a).toEqual([[second.id, [0, 1]]]);
    expect(patched.b).toEqual([[first.id, [2, 2]]]);

    // Dropping the cache (a peer commit would) and reloading gives the same sets.
    (store as unknown as { vectors: { invalidate(): void } }).vectors.invalidate();
    expect({ a: await warm("model-a"), b: await warm("model-b") }).toEqual(patched);
  });

  it("createWithSemanticDedup does not embed the same record twice", async () => {
    const provider = new FakeEmbeddingProvider();
    const { svc } = makeService(provider);
    const embedSpy = vi.spyOn(provider, "embed");

    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "double embed check",
      content: "the sign in handler lives in src/session.ts",
      confidence: 0.7
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const createCalls = embedSpy.mock.calls.length;
    await svc.createWithSemanticDedup({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "unrelated different topic",
      content: "a wholly different fact about styling buttons",
      confidence: 0.7
    });

    // The dedup path embeds the incoming text once (dedup probe) but must
    // not re-embed the just-created record a second time.
    const sinceCreate = embedSpy.mock.calls.slice(createCalls).flat(2);
    expect(sinceCreate).not.toContain(`${record.topic}\n${record.content}`);
  });
});
