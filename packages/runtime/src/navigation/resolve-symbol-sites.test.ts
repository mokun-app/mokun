import { utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";

const findScipSymbolSites = vi.fn();
const findSymbolSites = vi.fn();
vi.mock("../scip/scip-index.js", () => ({
  findScipSymbolSites: (...args: unknown[]) => findScipSymbolSites(...args)
}));
vi.mock("../lsp/navigation.js", () => ({
  MAX_NAVIGATION_HITS: 50,
  findSymbolSites: (...args: unknown[]) => findSymbolSites(...args)
}));

const { resolveSymbolSites } = await import("./resolve-symbol-sites.js");

const INDEXED_AT = Date.parse("2026-01-01T00:00:00Z");

async function workspace(): Promise<string> {
  const root = await makeTempDir("mokun-scip-fresh-");
  await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
  const old = new Date(INDEXED_AT - 60_000);
  await utimes(path.join(root, "a.ts"), old, old);
  await writeFile(path.join(root, "b.ts"), "import { a } from './a';\n");
  return root;
}

function scipAnswer() {
  return {
    symbol: "a",
    indexedAt: INDEXED_AT,
    definitions: [{ path: "a.ts", line: 1, column: 1 }],
    references: [{ path: "b.ts", line: 1, column: 10 }]
  };
}

afterEach(() => {
  findScipSymbolSites.mockReset();
  findSymbolSites.mockReset();
});

describe("resolveSymbolSites freshness", () => {
  it("answers live from the language server when a cited file changed after indexing", async () => {
    const root = await workspace();
    findScipSymbolSites.mockResolvedValue(scipAnswer());
    findSymbolSites.mockResolvedValue({
      symbol: "a",
      seedPath: "a.ts",
      definitions: [{ path: "a.ts", line: 1, column: 1 }],
      references: [{ path: "b.ts", line: 2, column: 10 }],
      definitionCount: 1,
      referenceCount: 1,
      truncated: false,
      serverWarm: true
    });
    const sites = await resolveSymbolSites({ workspaceRoot: root, symbol: "a" });
    expect(sites?.source).toBe("lsp");
    expect(sites?.references[0]?.line).toBe(2);
  });

  it("keeps the SCIP answer but names the stale files when no server can answer", async () => {
    const root = await workspace();
    findScipSymbolSites.mockResolvedValue(scipAnswer());
    findSymbolSites.mockResolvedValue(null);
    const sites = await resolveSymbolSites({ workspaceRoot: root, symbol: "a" });
    expect(sites?.source).toBe("scip");
    expect(sites?.staleFiles).toEqual(["b.ts"]);
  });

  it("does not consult the server when every cited file predates the index", async () => {
    const root = await workspace();
    const old = new Date(INDEXED_AT - 60_000);
    await utimes(path.join(root, "b.ts"), old, old);
    findScipSymbolSites.mockResolvedValue(scipAnswer());
    const sites = await resolveSymbolSites({ workspaceRoot: root, symbol: "a" });
    expect(sites?.source).toBe("scip");
    expect(sites?.staleFiles).toBeUndefined();
    expect(findSymbolSites).not.toHaveBeenCalled();
  });
});
