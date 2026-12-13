import { describe, expect, it } from "vitest";
import { modelRowText } from "./model-row-text.js";

describe("modelRowText (Swift ModelRowText)", () => {
  it("shows the id alone when the runtime sent no facts", () => {
    expect(modelRowText({ provider: "lmstudio", model: "qwen/qwen3-coder.gguf" })).toEqual({
      title: "qwen3-coder",
      idLine: null,
      factsLine: null
    });
  });

  it("puts a readable name over the id and one line of the present facts", () => {
    const text = modelRowText({
      provider: "lmstudio",
      model: "acme-7b-q4",
      displayName: "Acme 7B",
      contextTokens: 16384,
      hosting: "local",
      loaded: false
    });
    expect(text.title).toBe("Acme 7B");
    expect(text.idLine).toBe("acme-7b-q4");
    expect(text.factsLine).toBe("16.4K context · Local · Not loaded");
  });

  it("names a hosted, loaded model by its context only", () => {
    expect(
      modelRowText({
        provider: "p",
        model: "m",
        contextTokens: 200000,
        hosting: "hosted",
        loaded: true
      }).factsLine
    ).toBe("200K context");
  });
});

describe("compact context counts", () => {
  it("follow the language given, not the system region", async () => {
    const { compactNumber } = await import("./ComposerContextPopover.js");
    expect(compactNumber(8192, "en")).toBe("8.19K");
    expect(compactNumber(8192, "de")).not.toBe("8.19K");
  });

  it("says a paused model needs a key, first", () => {
    const text = modelRowText({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      contextTokens: 200000,
      paused: "keyRejected"
    });
    expect(text.factsLine).toBe("Needs key · 200K context");
  });
});
