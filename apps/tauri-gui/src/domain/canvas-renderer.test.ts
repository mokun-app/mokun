import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CANVAS_RENDERER_EXTENSIONS,
  CANVAS_SOURCE_EXTRAS,
  SYSTEM_OPEN,
  canOpenOutsideApp,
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
  systemOpen: typeof SYSTEM_OPEN;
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

  it("leaves the app only for pages and documents, the Mac's list", () => {
    expect(SYSTEM_OPEN).toEqual(contract.systemOpen);
    const swift = readFileSync(
      new URL(
        "../../../../packages/MokunGUIKit/Sources/MokunGUIKit/FileLinkOpenPolicy.swift",
        import.meta.url
      ),
      "utf8"
    );
    const block = /systemExtensions: Set<String> = \[([^\]]*)\]/.exec(swift)?.[1] ?? "";
    const mac = [...block.matchAll(/"([a-z0-9]+)"/g)].map((match) => match[1]);
    expect([...SYSTEM_OPEN].sort()).toEqual(mac.sort());
    for (const path of ["a/page.HTML", "a/report.pdf", "a/data.csv", "a/notes.txt"]) {
      expect(canOpenOutsideApp(path), path).toBe(true);
    }
    for (const path of ["a/run.sh", "a/tool.py", "a/logo.svg", "a/macro.xlsm", "a/Makefile"]) {
      expect(canOpenOutsideApp(path), path).toBe(false);
    }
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
