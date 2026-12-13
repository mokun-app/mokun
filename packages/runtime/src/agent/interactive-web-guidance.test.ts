import { describe, expect, it } from "vitest";
import {
  looksLikeInteractiveWebSource,
  looksLikeVanillaWebChangedFiles
} from "./interactive-web-guidance.js";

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

  it("detects vanilla web from changed file paths for sync todo gates", () => {
    expect(looksLikeVanillaWebChangedFiles(["index.html", "js/game.js"])).toBe(true);
    expect(looksLikeVanillaWebChangedFiles(["js/a.js", "js/b.js"])).toBe(true);
    expect(looksLikeVanillaWebChangedFiles(["src/server.ts", "src/db.ts"])).toBe(false);
  });
});
