import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  DEFAULT_EMBEDDING_DTYPE,
  EMBEDDING_MODEL_NAME,
  embeddingIntraOpThreads,
  embeddingRowsPerCall,
  hasColocatedModelServer,
  isHealthyEmbedding,
  isSemanticMemoryEnabled,
  resolveEmbeddingDevice,
  resolveEmbeddingDtype
} from "./embedding-policy.js";

describe("embedding-policy", () => {
  it("treats undefined / true as enabled and false as disabled", () => {
    expect(isSemanticMemoryEnabled(undefined)).toBe(true);
    expect(isSemanticMemoryEnabled(true)).toBe(true);
    expect(isSemanticMemoryEnabled(false)).toBe(false);
  });

  it("defaults to q4", () => {
    expect(DEFAULT_EMBEDDING_DTYPE).toBe("q4");
  });

  it("runs on WebGPU on Apple Silicon, CPU elsewhere, and honours the override", () => {
    const device = (platform: NodeJS.Platform, arch: string, override?: string) =>
      resolveEmbeddingDevice({ platform, arch, override });
    expect(device("darwin", "arm64")).toBe("webgpu");
    expect(device("darwin", "x64")).toBe("cpu");
    expect(device("linux", "x64")).toBe("cpu");
    expect(device("win32", "x64")).toBe("cpu");
    expect(device("darwin", "arm64", "CPU")).toBe("cpu");
    expect(device("linux", "x64", "webgpu")).toBe("webgpu");
    expect(device("darwin", "arm64", "coreml")).toBe("webgpu");
  });

  it("leaves the GPU to a model server on this machine unless overridden", () => {
    const appleSilicon = { platform: "darwin", arch: "arm64", override: undefined } as const;
    expect(resolveEmbeddingDevice({ ...appleSilicon, colocatedModelServer: true })).toBe("cpu");
    expect(resolveEmbeddingDevice({ ...appleSilicon, colocatedModelServer: false })).toBe("webgpu");
    expect(
      resolveEmbeddingDevice({ ...appleSilicon, colocatedModelServer: true, override: "webgpu" })
    ).toBe("webgpu");
    expect(
      resolveEmbeddingDevice({
        platform: "linux",
        arch: "x64",
        override: undefined,
        colocatedModelServer: false
      })
    ).toBe("cpu");
  });

  it("counts only loopback endpoints as a co-located model server", () => {
    expect(hasColocatedModelServer(["http://127.0.0.1:1234/v1"])).toBe(true);
    expect(hasColocatedModelServer(["https://api.anthropic.com", "http://localhost:11434"])).toBe(
      true
    );
    expect(hasColocatedModelServer(["http://[::1]:8080/v1"])).toBe(true);
    // Another machine's server does not share this GPU.
    expect(hasColocatedModelServer(["http://192.168.1.20:1234/v1"])).toBe(false);
    expect(hasColocatedModelServer(["https://openrouter.ai/api/v1", undefined, ""])).toBe(false);
    expect(hasColocatedModelServer([])).toBe(false);
  });

  it("keeps one model call short enough for a queued query's deadline", () => {
    expect(embeddingRowsPerCall("cpu")).toBe(4);
    expect(embeddingRowsPerCall("webgpu")).toBe(8);
  });

  it("uses up to 8 CPU threads and leaves two cores free", () => {
    expect(embeddingIntraOpThreads(10)).toBe(8);
    expect(embeddingIntraOpThreads(14)).toBe(8);
    expect(embeddingIntraOpThreads(8)).toBe(6);
    expect(embeddingIntraOpThreads(2)).toBe(1);
  });

  it("rejects the probe vectors a broken backend returns", () => {
    const unit = [0.6, 0.8];
    expect(isHealthyEmbedding(unit)).toBe(true);
    expect(isHealthyEmbedding([0, 0])).toBe(false);
    expect(isHealthyEmbedding([Number.NaN, 1])).toBe(false);
    expect(isHealthyEmbedding([])).toBe(false);
    expect(isHealthyEmbedding(undefined)).toBe(false);
  });

  describe("resolveEmbeddingDtype", () => {
    let dir: string;
    const prev = process.env.MOKUN_EMBEDDING_DTYPE;

    beforeEach(() => {
      dir = makeTempDirSync("mokun-dtype-");
      mkdirSync(join(dir, EMBEDDING_MODEL_NAME, "onnx"), { recursive: true });
      delete process.env.MOKUN_EMBEDDING_DTYPE;
    });

    afterEach(() => {
      if (prev === undefined) delete process.env.MOKUN_EMBEDDING_DTYPE;
      else process.env.MOKUN_EMBEDDING_DTYPE = prev;
    });

    it("falls back to q8 when only quantized weights are staged", () => {
      writeFileSync(join(dir, EMBEDDING_MODEL_NAME, "onnx", "model_quantized.onnx"), "x");
      expect(resolveEmbeddingDtype(dir)).toBe("q8");
    });

    it("prefers q4 when q4 weights are present", () => {
      writeFileSync(join(dir, EMBEDDING_MODEL_NAME, "onnx", "model_q4.onnx"), "x");
      writeFileSync(join(dir, EMBEDDING_MODEL_NAME, "onnx", "model_quantized.onnx"), "x");
      expect(resolveEmbeddingDtype(dir)).toBe("q4");
    });

    it("honors MOKUN_EMBEDDING_DTYPE=q8 when q8 weights exist", () => {
      process.env.MOKUN_EMBEDDING_DTYPE = "q8";
      writeFileSync(join(dir, EMBEDDING_MODEL_NAME, "onnx", "model_q4.onnx"), "x");
      writeFileSync(join(dir, EMBEDDING_MODEL_NAME, "onnx", "model_quantized.onnx"), "x");
      expect(resolveEmbeddingDtype(dir)).toBe("q8");
    });
  });
});
