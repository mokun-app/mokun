import { describe, expect, it } from "vitest";
import { modelLabel } from "./model-label.js";

describe("modelLabel", () => {
  it("names the model without its folders", () => {
    expect(modelLabel("/Volumes/Models/Alpha-7B-Q8_0.gguf")).toBe("Alpha-7B-Q8_0.gguf");
    expect(modelLabel("C:\\models\\beta.gguf")).toBe("beta.gguf");
    expect(modelLabel("gpt-5")).toBe("gpt-5");
    expect(modelLabel("/")).toBe("/");
  });
});
