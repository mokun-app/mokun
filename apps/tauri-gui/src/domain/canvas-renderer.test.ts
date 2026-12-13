import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CANVAS_RENDERER_EXTENSIONS,
  CANVAS_SOURCE_EXTRAS,
  canvasOffersSource,
  canvasRendererFor
} from "./canvas-renderer.js";

// Client half of `contracts/canvas-renderers.json`; Swift
// `CanvasRendererContractTests` asserts the same table and cases.
const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/canvas-renderers.json", import.meta.url), "utf8")
) as {
  extensions: Record<string, string[]>;
  sourceExtras: string[];
  cases: { path: string; renderer: string | null }[];
};

describe("canvas renderer table", () => {
  it("lists the shared contract's extensions", () => {
    expect(CANVAS_RENDERER_EXTENSIONS).toEqual(contract.extensions);
    expect([...CANVAS_SOURCE_EXTRAS].sort()).toEqual([...contract.sourceExtras].sort());
  });

  it.each(contract.cases.map((c) => [c.path, c.renderer] as const))("%s → %s", (path, renderer) => {
    expect(canvasRendererFor(path)).toBe(renderer);
  });

  it("offers a source view only for pages, Markdown and SVG", () => {
    expect(canvasOffersSource("artifacts/page.html")).toBe(true);
    expect(canvasOffersSource("artifacts/notes.md")).toBe(true);
    expect(canvasOffersSource("artifacts/logo.svg")).toBe(true);
    expect(canvasOffersSource("artifacts/chart.png")).toBe(false);
    expect(canvasOffersSource("artifacts/script.py")).toBe(false);
    expect(canvasOffersSource("artifacts/report.pdf")).toBe(false);
  });
});
