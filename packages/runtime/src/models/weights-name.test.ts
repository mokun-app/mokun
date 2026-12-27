import { describe, expect, it } from "vitest";

import { hubRepoOf, weightsNameOf } from "./weights-name.js";

describe("weightsNameOf", () => {
  it.each([
    ["acme/Sample-9B-GGUF", "sample-9b"],
    ["Sample-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf", "sample-35b-a3b"],
    ["Sample-1.5-30B-INT4-Q4_K.gguf", "sample-1.5-30b"],
    ["/Volumes/Disk/models/acme/Sample-9B-GGUF/Sample-9B-BF16.gguf", "sample-9b"],
    ["sample-9b@q4_k_m", "sample-9b"],
    ["sample:9b-q4_K_M", "sample-9b"],
    ["sample:latest", "sample"],
    ["acme/Sample-9B-MLX-4bit", "sample-9b"],
    ["acme/Sample-9B-FP8", "sample-9b"]
  ])("%s → %s", (id, name) => expect(weightsNameOf(id)).toBe(name));

  it("keeps what makes a model a different one", () => {
    expect(weightsNameOf("acme/Sample-9B-Coder-Q8_0.gguf")).toBe("sample-9b-coder");
    expect(weightsNameOf("Sample-9B-Base")).toBe("sample-9b-base");
  });
});

describe("hubRepoOf", () => {
  it("reads the repo of an id and of a file below it, never of a local path", () => {
    expect(hubRepoOf("acme/Sample-9B-GGUF")).toBe("acme/Sample-9B-GGUF");
    expect(hubRepoOf("acme/Sample-9B-GGUF/Sample-9B-Q8_0.gguf")).toBe("acme/Sample-9B-GGUF");
    expect(hubRepoOf("sample-9b")).toBeUndefined();
    expect(hubRepoOf("/models/sample.gguf")).toBeUndefined();
    expect(hubRepoOf("~/models/sample.gguf")).toBeUndefined();
  });

  it("removes a quantization of several parts and stays fast on an endless one", () => {
    expect(weightsNameOf("Sample-9B-Q4_0_4_4.gguf")).toBe("sample-9b");
    expect(weightsNameOf("sample-9b@iq2_xxs")).toBe("sample-9b");
    const start = performance.now();
    weightsNameOf(`a-q0${"_iq0".repeat(50_000)}!`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
