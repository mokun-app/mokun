import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmbeddingDevice } from "./embedding-policy.js";

/** First text of each batch the worker received, in order; `batchGate` holds the first batch. */
const batchOrder: string[] = [];
let batchGate: Promise<void> | null = null;

const workerCalls: Array<{
  op: "warmup" | "embed" | "dispose";
  device?: EmbeddingDevice;
  rows?: number;
}> = [];

vi.mock("./embedding-worker-client.js", () => ({
  EmbeddingWorkerClient: class {
    isAvailable(): boolean {
      return true;
    }
    async warmup(_dtype: string, device: EmbeddingDevice): Promise<EmbeddingDevice> {
      workerCalls.push({ op: "warmup", device });
      return device;
    }
    async embed(
      texts: string[],
      _kind: string,
      _dtype: string,
      device: EmbeddingDevice
    ): Promise<number[][]> {
      workerCalls.push({ op: "embed", device, rows: texts.length });
      batchOrder.push(texts[0]!);
      if (batchGate && batchOrder.length === 1) await batchGate;
      return texts.map(() => [1]);
    }
    async dispose(): Promise<void> {
      workerCalls.push({ op: "dispose" });
    }
  }
}));

// Apple Silicon regardless of the test host, so the WebGPU default is exercised.
vi.mock("./embedding-policy.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./embedding-policy.js")>();
  return {
    ...actual,
    resolveEmbeddingDevice: (input: Parameters<typeof actual.resolveEmbeddingDevice>[0] = {}) =>
      actual.resolveEmbeddingDevice({
        platform: "darwin",
        arch: "arm64",
        override: undefined,
        ...input
      })
  };
});

const { LocalEmbeddingProvider } = await import("./local-embedding-provider.js");

const texts = (n: number) => Array.from({ length: n }, (_, i) => `chunk ${i}`);

describe("LocalEmbeddingProvider device", () => {
  let endpoints: string[];
  let provider: InstanceType<typeof LocalEmbeddingProvider>;

  beforeEach(() => {
    workerCalls.length = 0;
    batchOrder.length = 0;
    batchGate = null;
    endpoints = ["https://api.anthropic.com"];
    provider = new LocalEmbeddingProvider();
    provider.setModelServerEndpoints(() => endpoints);
  });

  afterEach(async () => {
    await provider.dispose();
  });

  it("loads on CPU in small calls when a model server runs on this machine", async () => {
    endpoints = ["http://127.0.0.1:1234/v1"];
    const vectors = await provider.embed(texts(10));
    expect(vectors).toHaveLength(10);
    expect(workerCalls[0]).toEqual({ op: "warmup", device: "cpu" });
    expect(workerCalls.filter((c) => c.op === "embed").map((c) => c.rows)).toEqual([4, 4, 2]);
  });

  it("keeps WebGPU and its larger calls for a hosted model", async () => {
    await provider.embed(texts(20));
    expect(workerCalls[0]).toEqual({ op: "warmup", device: "webgpu" });
    expect(workerCalls.filter((c) => c.op === "embed").map((c) => c.rows)).toEqual([8, 8, 4]);
  });

  it("moves a WebGPU model to CPU once a local server appears, and never back", async () => {
    await provider.embed(texts(1), "query");
    endpoints = ["https://api.anthropic.com", "http://localhost:8080/v1"];
    await provider.embed(texts(6));
    expect(workerCalls).toEqual([
      { op: "warmup", device: "webgpu" },
      { op: "embed", device: "webgpu", rows: 1 },
      { op: "dispose" },
      { op: "warmup", device: "cpu" },
      { op: "embed", device: "cpu", rows: 4 },
      { op: "embed", device: "cpu", rows: 2 }
    ]);

    // The local server may still hold its GPU memory after a switch to hosted.
    workerCalls.length = 0;
    endpoints = ["https://api.anthropic.com"];
    await provider.embed(texts(1), "query");
    expect(workerCalls).toEqual([{ op: "embed", device: "cpu", rows: 1 }]);
  });

  it("starts one load for concurrent first embeds", async () => {
    await Promise.all([provider.embed(texts(1), "query"), provider.embed(texts(2))]);
    expect(workerCalls.filter((c) => c.op === "warmup")).toHaveLength(1);
  });

  it("runs a document embed on the interactive lane ahead of queued background batches", async () => {
    endpoints = ["http://127.0.0.1:1234/v1"]; // CPU: 4 rows per slot
    let open: () => void = () => {};
    batchGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const background = provider.embed(
      Array.from({ length: 12 }, (_, i) => `background ${i}`),
      "document"
    );
    await vi.waitFor(() => expect(batchOrder).toEqual(["background 0"]));
    const foreground = provider.embed(
      Array.from({ length: 4 }, (_, i) => `prototype ${i}`),
      "document",
      { lane: "interactive" }
    );
    open();
    await Promise.all([background, foreground]);

    // The in-flight batch finishes; the foreground job takes the next slot, then the rest resume.
    expect(batchOrder).toEqual(["background 0", "prototype 0", "background 4", "background 8"]);
  });

  it("keeps document embeds on the bulk lane by default", async () => {
    endpoints = ["http://127.0.0.1:1234/v1"];
    let open: () => void = () => {};
    batchGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const foreground = provider.embed(
      Array.from({ length: 8 }, (_, i) => `foreground ${i}`),
      "document",
      { lane: "interactive" }
    );
    await vi.waitFor(() => expect(batchOrder).toEqual(["foreground 0"]));
    const plain = provider.embed(
      Array.from({ length: 4 }, (_, i) => `plain ${i}`),
      "document"
    );
    open();
    await Promise.all([foreground, plain]);

    expect(batchOrder).toEqual(["foreground 0", "foreground 4", "plain 0"]);
  });
});
