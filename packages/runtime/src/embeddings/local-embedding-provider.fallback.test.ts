import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  workerEmbeds: 0,
  inProcessEmbeds: 0,
  workerFails: true,
  workerShort: false,
  inProcessDisposed: 0
}));

vi.mock("./embedding-worker-client.js", () => ({
  EmbeddingWorkerClient: class {
    isAvailable(): boolean {
      return true;
    }
    async warmup(_dtype: string, device: string): Promise<string> {
      return device;
    }
    async embed(texts: string[]): Promise<number[][] | null> {
      state.workerEmbeds += 1;
      if (state.workerFails) throw new Error("embeddings worker exited with code 1");
      if (state.workerShort) return [];
      return texts.map(() => [1]);
    }
    async dispose(): Promise<void> {}
  }
}));

vi.mock("./create-local-extractor.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./create-local-extractor.js")>();
  return {
    ...actual,
    createLocalExtractor: async () => ({
      device: "cpu" as const,
      extractor: {
        embed: async (texts: string[]) => {
          state.inProcessEmbeds += 1;
          return texts.map(() => [2]);
        },
        dispose: async () => {
          state.inProcessDisposed += 1;
        }
      }
    })
  };
});

const { LocalEmbeddingProvider } = await import("./local-embedding-provider.js");

describe("LocalEmbeddingProvider worker failure", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("embeds the batch in-process when the worker rejects, and stays in-process", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const provider = new LocalEmbeddingProvider();

    const first = await provider.embed(["alpha", "beta"]);
    expect(first).toEqual([[2], [2]]);
    expect(state.workerEmbeds).toBe(1);

    const second = await provider.embed(["gamma"]);
    expect(second).toEqual([[2]]);
    expect(state.workerEmbeds).toBe(1);
    expect(state.inProcessEmbeds).toBe(2);
    await provider.dispose();
  });

  it("treats a reply with the wrong row count as a worker failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.workerFails = false;
    state.workerShort = true;
    const provider = new LocalEmbeddingProvider();
    expect(await provider.embed(["alpha", "beta"])).toEqual([[2], [2]]);
    await provider.dispose();
    state.workerFails = true;
    state.workerShort = false;
  });

  it("releases the in-process model once the worker is back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      state.workerFails = true;
      state.inProcessDisposed = 0;
      const provider = new LocalEmbeddingProvider();
      await provider.embed(["alpha"]);
      expect(state.inProcessDisposed).toBe(0);

      state.workerFails = false;
      vi.setSystemTime(Date.now() + 60_000);
      await provider.warmup();
      expect(state.inProcessDisposed).toBe(1);
      await provider.dispose();
      expect(state.inProcessDisposed).toBe(1);
    } finally {
      vi.useRealTimers();
      state.workerFails = true;
    }
  });
});
