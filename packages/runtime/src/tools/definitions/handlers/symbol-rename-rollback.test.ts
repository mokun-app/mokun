import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { initializeSymbolIndex, reindexSymbolFile } from "../../../symbols/symbol-index.js";
import { extractWriteSubjectPaths } from "../../tool-effects.js";
import { handleSymbolWriteTool } from "./symbol-write-tool-handlers.js";

const writes = vi.hoisted(() => ({ counts: new Map<string, number>() }));

// Keep rename on the deterministic tree-sitter path (no language server spawn).
vi.mock("../../../lsp/server-session.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lsp/server-session.js")>(
    "../../../lsp/server-session.js"
  );
  return { ...actual, getLspClientForFile: vi.fn(async () => null) };
});

// The second file cannot be written, and the first cannot be restored afterwards.
vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return {
    ...actual,
    writeFile: vi.fn(async (...args: Parameters<typeof actual.writeFile>) => {
      const name = path.basename(String(args[0]));
      const seen = (writes.counts.get(name) ?? 0) + 1;
      writes.counts.set(name, seen);
      if (name === "b.ts") throw new Error("disk full");
      if (name === "a.ts" && seen > 1) throw new Error("restore denied");
      return actual.writeFile(...args);
    })
  };
});

describe("workspace_rename_symbol after a failed rollback", () => {
  it("reports the file that stayed rewritten, not an empty set", async () => {
    const root = makeTempDirSync("mokun-rename-rollback-");
    mkdirSync(path.join(root, "src"));
    const a = path.join(root, "src", "a.ts");
    const b = path.join(root, "src", "b.ts");
    writeFileSync(a, "export function oldName() {\n  return 1;\n}\n");
    writeFileSync(b, "export function oldName() {\n  return 2;\n}\n");
    await initializeSymbolIndex(root);
    await reindexSymbolFile(root, a);
    await reindexSymbolFile(root, b);
    writes.counts.clear();

    const out = JSON.parse(
      await handleSymbolWriteTool(
        "workspace_rename_symbol",
        { existing_symbol: "oldName", new_symbol: "newName", paths: ["src"] },
        { workspaceRoot: root }
      )
    ) as { success: boolean; writtenPaths: string[] };

    expect(out.success).toBe(false);
    expect(readFileSync(a, "utf8")).toContain("newName");
    expect(out.writtenPaths.map((p) => p.split(path.sep).join("/"))).toEqual(["src/a.ts"]);
  });

  it("names its scopes as write subjects for the boundary", () => {
    expect(
      extractWriteSubjectPaths("workspace_rename_symbol", { paths: ["src", ".codegraph"] })
    ).toEqual(["src", ".codegraph"]);
  });
});
