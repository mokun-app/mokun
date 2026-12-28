import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { getSymbolIndexStore } from "../../../symbols/symbol-index.js";
import { coerceSymbolReplacements } from "../../workspace-write/symbol-replacement-args.js";
import { handleSymbolWriteTool } from "./symbol-write-tool-handlers.js";

describe("coerceSymbolReplacements", () => {
  it("returns readable entries and names the position of every unreadable one", () => {
    const { replacements, invalid } = coerceSymbolReplacements({
      replacements: [
        { path: "a.ts", symbol: "alpha", text: "function alpha() {}" },
        { path: "a.ts", symbol: "beta" },
        "nonsense",
        { file: "b.ts", name: "gamma", new_text: "const gamma = 1;" }
      ]
    });
    expect(replacements.map((r) => r.symbol)).toEqual(["alpha", "gamma"]);
    expect(invalid.map((entry) => entry.index)).toEqual([1, 2]);
  });

  it("reads a flat call and refuses to invent one next to a malformed replacements[]", () => {
    expect(
      coerceSymbolReplacements({ path: "a.ts", symbol: "alpha", text: "x" }).replacements
    ).toHaveLength(1);
    expect(
      coerceSymbolReplacements({ replacements: [], path: "a.ts", symbol: "a", text: "x" })
    ).toEqual({ replacements: [], invalid: [] });
  });
});

describe("workspace_replace_symbol", () => {
  it("fails the call and names the invalid entry while the valid one still applies", async () => {
    const root = await makeTempDir("mokun-replace-symbol-");
    await writeFile(path.join(root, "calc.ts"), "export function total() {\n  return 1;\n}\n");
    const out = JSON.parse(
      await handleSymbolWriteTool(
        "workspace_replace_symbol",
        {
          replacements: [
            { path: "calc.ts", symbol: "total", text: "export function total() {\n  return 2;\n}" },
            { path: "calc.ts", symbol: "missingText" }
          ]
        },
        { workspaceRoot: root }
      )
    ) as { success: boolean; results: Array<{ path: string; success: boolean; message: string }> };
    expect(out.success).toBe(false);
    expect(out.results.find((r) => r.path === "replacements[1]")).toMatchObject({
      success: false
    });
    expect(out.results.some((r) => r.success)).toBe(true);
    expect(await readFile(path.join(root, "calc.ts"), "utf8")).toContain("return 2;");
  });
});

describe("workspace_rename_symbol", () => {
  it("takes the whole project as its scope", async () => {
    const root = await makeTempDir("mokun-rename-symbol-");
    await writeFile(path.join(root, "bulb.ts"), "export const bulb = 40;\n");
    await getSymbolIndexStore(root).initialize(root);
    await getSymbolIndexStore(root).whenScanned();
    const out = await handleSymbolWriteTool(
      "workspace_rename_symbol",
      { existing_symbol: "bulb", new_symbol: "spark", paths: ["."] },
      { workspaceRoot: root }
    );
    expect(JSON.parse(out)).toMatchObject({ success: true, writtenPaths: ["bulb.ts"] });
    expect(await readFile(path.join(root, "bulb.ts"), "utf8")).toBe("export const spark = 40;\n");
  });
});
