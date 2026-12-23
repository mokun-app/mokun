import { describe, expect, it } from "vitest";

import { makerOf, onlyPacks } from "./hub-names.js";

describe("onlyPacks", () => {
  it.each(["acme/Finch-4B-GGUF", "acme/finch_4b-gguf", "acme/finch-ai_Finch-4B-GGUF"])(
    "takes %s for the same model",
    (repo) => {
      expect(onlyPacks(repo, "finch-ai/Finch-4B")).toBe(true);
    }
  );

  it.each(["acme/Finch-4B-abliterated-GGUF", "acme/Finch-9B-GGUF", "acme/Turbo-Finch-4B-GGUF"])(
    "takes %s for another one",
    (repo) => {
      expect(onlyPacks(repo, "finch-ai/Finch-4B")).toBe(false);
    }
  );
});

describe("makerOf", () => {
  it("names the maker of the original, not who packed it", () => {
    expect(makerOf("acme/Finch-4B-GGUF", ["finch-ai/Finch-4B"])).toBe("finch-ai");
  });

  it("gives an altered model to whoever altered it", () => {
    expect(makerOf("acme/Finch-4B-wild-GGUF", ["finch-ai/Finch-4B"])).toBe("acme");
  });

  it("finds the maker of a listed model whose files name none", () => {
    expect(makerOf("acme/Qwen3.6-35B-A3B-GGUF", [])).toBe("Qwen");
  });

  it("knows no maker of a file that lies loose in a folder", () => {
    expect(makerOf("finch-4b", [])).toBe("");
  });
});
