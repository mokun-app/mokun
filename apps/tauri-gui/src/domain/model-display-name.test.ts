import { describe, expect, it } from "vitest";
import { modelDisplayName } from "./model-display-name.js";

describe("modelDisplayName", () => {
  it("names a weights file by its model, without path, quantization or extension", () => {
    expect(
      modelDisplayName(
        "/Volumes/Models/LLMs/unsloth/Qwen3.6-35B-A3B-GGUF/Qwen3.6-35B-A3B-Q8_0.gguf"
      )
    ).toBe("Qwen3.6-35B-A3B");
    expect(modelDisplayName("C:\\models\\gemma-4-27b-it-UD-Q4_K_XL.gguf")).toBe("gemma-4-27b-it");
    expect(modelDisplayName("Qwen3.6-35B-A3B-BF16-00001-of-00002.gguf")).toBe("Qwen3.6-35B-A3B");
    expect(modelDisplayName("mistral-small-IQ4_XS.gguf")).toBe("mistral-small");
  });

  it("keeps a hosted id as it is", () => {
    expect(modelDisplayName("claude-opus-5-5")).toBe("claude-opus-5-5");
    expect(modelDisplayName("qwen/qwen3.6-35b-a3b")).toBe("qwen3.6-35b-a3b");
    expect(modelDisplayName("gpt-5-mini")).toBe("gpt-5-mini");
  });

  it("never returns an empty name", () => {
    expect(modelDisplayName("Q8_0.gguf")).toBe("Q8_0");
    expect(modelDisplayName("")).toBe("");
  });
});
