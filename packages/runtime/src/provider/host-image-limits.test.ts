import { describe, expect, it } from "vitest";
import { hostImageLimits } from "./host-image-limits.js";

describe("hostImageLimits", () => {
  it("stays below what each host accepts in one request", () => {
    expect(hostImageLimits("cerebras", "https://api.cerebras.ai/v1").wireChars).toBeLessThan(10e6);
    expect(
      hostImageLimits("fireworks", "https://api.fireworks.ai/inference/v1").wireChars
    ).toBeLessThan(10e6);
    expect(hostImageLimits("groq", "https://api.groq.com/openai/v1")).toMatchObject({
      maxImages: 3
    });
    expect(hostImageLimits("anthropic", "https://api.anthropic.com").wireChars).toBe(96e6);
  });

  it("uses the default for any other host, a proxy in front of Anthropic included", () => {
    const fallback = hostImageLimits(undefined, undefined);
    expect(hostImageLimits("anthropic", "https://proxy.example.com")).toEqual(fallback);
    expect(hostImageLimits("custom", "http://192.168.0.20:8080/v1")).toEqual(fallback);
  });
});
