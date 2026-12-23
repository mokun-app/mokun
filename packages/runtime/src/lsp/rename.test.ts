import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { applyEditsToContent, applySymbolRenameWithLsp } from "./rename.js";
import { resetLspClientsForTests } from "./server-session.js";
import { applySymbolRename } from "../symbols/symbol-edit.js";
import { getSymbolIndexStore } from "../symbols/symbol-index.js";
import { makeTempDir } from "@mokun/core/test-support";

vi.mock("./server-session.js", async () => {
  const actual = await vi.importActual<typeof import("./server-session.js")>("./server-session.js");
  return {
    ...actual,
    getLspClientForFile: vi.fn(() => null)
  };
});

describe("applyEditsToContent", () => {
  it("applies LSP text edits across two files worth of content", () => {
    const fileA = "export const oldName = 1;\n";
    const fileB = "import { oldName } from './a';\nconsole.log(oldName);\n";

    const nextA = applyEditsToContent(fileA, [
      {
        filePath: "/tmp/a.ts",
        startLine: 1,
        startColumn: 15,
        endLine: 1,
        endColumn: 22,
        newText: "newName"
      }
    ]);
    const nextB = applyEditsToContent(fileB, [
      {
        filePath: "/tmp/b.ts",
        startLine: 1,
        startColumn: 10,
        endLine: 1,
        endColumn: 17,
        newText: "newName"
      },
      {
        filePath: "/tmp/b.ts",
        startLine: 2,
        startColumn: 13,
        endLine: 2,
        endColumn: 20,
        newText: "newName"
      }
    ]);

    expect(nextA).toContain("newName");
    expect(nextA).not.toContain("oldName");
    expect(nextB).toContain("newName");
    expect(nextB).not.toContain("oldName");
  });

  it("keeps CRLF line endings, including inside multi-line replacement text", () => {
    const crlf = "const a = 1;\r\nfoo(\r\n  a\r\n);\r\n";
    const next = applyEditsToContent(crlf, [
      {
        filePath: "/tmp/c.ts",
        startLine: 2,
        startColumn: 1,
        endLine: 2,
        endColumn: 5,
        newText: "bar(\nx"
      }
    ]);
    expect(next).toBe("const a = 1;\r\nbar(\r\nx\r\n  a\r\n);\r\n");
  });

  it("leaves an LF file LF", () => {
    const next = applyEditsToContent("let x = 1;\nx++;\n", [
      {
        filePath: "/tmp/d.ts",
        startLine: 2,
        startColumn: 1,
        endLine: 2,
        endColumn: 2,
        newText: "y"
      }
    ]);
    expect(next).toBe("let x = 1;\ny++;\n");
  });
});

describe("applySymbolRenameWithLsp", () => {
  afterEach(() => {
    resetLspClientsForTests();
    vi.clearAllMocks();
  });

  it("returns null when no LSP client is available (tree-sitter fallback path)", async () => {
    const root = await makeTempDir("mokun-lsp-rename-");
    await writeFile(path.join(root, "sample.ts"), "export const oldName = 1;\n", "utf8");

    const result = await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], (rel) => rel);
    expect(result).toBeNull();
  });

  it("leaves the name-based rename an index that follows outside edits", async () => {
    const root = await makeTempDir("mokun-lsp-rename-");
    const moved = path.join(root, "sample.ts");
    const added = path.join(root, "added.ts");
    await writeFile(moved, "export const oldName = 1;\n", "utf8");
    await getSymbolIndexStore(root).initialize(root);
    await getSymbolIndexStore(root).whenScanned();
    // An editor or the shell writes without telling the index.
    await writeFile(moved, "// header\n\nexport const oldName = 1;\n", "utf8");
    await writeFile(added, "export const twice = () => oldName * 2;\n", "utf8");

    const keep = (rel: string) => rel;
    expect(await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], keep)).toBeNull();
    await applySymbolRename(root, "oldName", "newName", ["."], keep);

    expect(await readFile(moved, "utf8")).toBe("// header\n\nexport const newName = 1;\n");
    expect(await readFile(added, "utf8")).toBe("export const twice = () => newName * 2;\n");
  });
});
