import { describe, expect, it } from "vitest";
import { looksLikeInteractiveWebSource } from "./interactive-web-guidance.js";

describe("interactive web guidance", () => {
  it("detects interactive source patterns", () => {
    expect(looksLikeInteractiveWebSource("requestAnimationFrame(() => loop(t))")).toBe(true);
    expect(looksLikeInteractiveWebSource("const ctx = canvas.getContext('2d')")).toBe(true);
    expect(looksLikeInteractiveWebSource("export function add(a,b){return a+b}")).toBe(false);
  });

  it("does not read identifiers as interactive markers", () => {
    expect(looksLikeInteractiveWebSource("function gameLoop() { particleCount++ }")).toBe(false);
    expect(looksLikeInteractiveWebSource("gl.getContext('webgl2')")).toBe(true);
  });
});
