import { describe, expect, it } from "vitest";

import { modelTitle } from "./model-title.js";

describe("modelTitle", () => {
  it("uses the listed name of a known model", () => {
    expect(modelTitle("unsloth/gemma-4-31B-it-GGUF")).toBe("Gemma 4 31B IT");
  });

  it("does not take over a product's name for the same weights", () => {
    expect(modelTitle("unsloth/Mistral-Medium-3.5-128B-GGUF")).toBe("Mistral Medium 3.5 128B");
  });

  it("reads the repository's name for an unknown one", () => {
    expect(modelTitle("acme/Finch-4B_Chat.gguf")).toBe("Finch 4B Chat");
  });
});
