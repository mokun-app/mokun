import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { applySymbolRenameWithLsp } from "./rename.js";
import type { LspTextEdit } from "../contracts/lsp-types.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const seedMock = vi.hoisted(() => ({
  edits: [] as LspTextEdit[],
  refusal: null as string | null
}));

vi.mock("./symbol-seed.js", () => ({
  resolveLspSymbolSeed: vi.fn(async ({ workspaceRoot }: { workspaceRoot: string }) => ({
    client: {
      rename: vi.fn(async () =>
        seedMock.refusal !== null
          ? { status: "refused" as const, message: seedMock.refusal }
          : {
              status: "edits" as const,
              edits: seedMock.edits,
              answeredTexts: new Map(
                seedMock.edits.map((edit) => [edit.filePath, readFileSync(edit.filePath, "utf8")])
              )
            }
      )
    },
    absPath: path.join(workspaceRoot, "a.ts"),
    relPath: "a.ts",
    line: 1,
    column: 14
  }))
}));

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      chmodSync(path.join(root, "b.ts"), 0o644);
    } catch {
      /* file may not exist */
    }
    rmSync(root, { recursive: true, force: true });
  }
});

function setup(): string {
  const root = makeTempDirSync("mokun-lsp-tx-");
  roots.push(root);
  writeFileSync(path.join(root, "a.ts"), "export const oldName = 1;\n");
  writeFileSync(path.join(root, "b.ts"), "import { oldName } from './a';\n");
  const edit = (file: string, line: number, start: number): LspTextEdit => ({
    filePath: path.join(root, file),
    startLine: line,
    startColumn: start,
    endLine: line,
    endColumn: start + "oldName".length,
    newText: "newName"
  });
  seedMock.edits = [edit("a.ts", 1, 14), edit("b.ts", 1, 10)];
  seedMock.refusal = null;
  return root;
}

describe("applySymbolRenameWithLsp — all-or-nothing", () => {
  it("checkpoints every edited file before writing and applies all", async () => {
    const root = setup();
    const checkpointed: string[] = [];
    const result = await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], (rel) => rel, {
      beforeWrite: (rel) => checkpointed.push(rel)
    });
    expect(result?.results.every((r) => r.success)).toBe(true);
    expect(checkpointed.sort()).toEqual(["a.ts", "b.ts"]);
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toContain("newName");
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toContain("newName");
  });

  it("rolls back already-written files when a later write fails", async () => {
    const root = setup();
    chmodSync(path.join(root, "b.ts"), 0o444);
    const result = await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], (rel) => rel);
    // A failed apply is reported, never handed to the name-based rename; nothing half-applied.
    expect(result?.results.some((r) => !r.success)).toBe(true);
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("export const oldName = 1;\n");
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toBe("import { oldName } from './a';\n");
  });

  it("writes nothing when the checkpoint hook refuses any file", async () => {
    const root = setup();
    await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], (rel) => rel, {
      beforeWrite: (rel) => {
        if (rel === "b.ts") throw new Error("pre-image cannot be captured");
      }
    });
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("export const oldName = 1;\n");
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toBe("import { oldName } from './a';\n");
  });
});

describe("applySymbolRenameWithLsp — server refusal", () => {
  it("stops with the server's reason instead of handing over to the name-based rename", async () => {
    const root = setup();
    seedMock.refusal = "Cannot rename this element";
    const result = await applySymbolRenameWithLsp(root, "oldName", "newName", ["."], (rel) => rel);
    expect(result).not.toBeNull();
    expect(result?.method).toBe("lsp");
    expect(result?.results).toEqual([
      { path: "a.ts", success: false, message: "Cannot rename this element" }
    ]);
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("export const oldName = 1;\n");
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toBe("import { oldName } from './a';\n");
  });

  it("stops when every edit lies outside the given paths", async () => {
    const root = setup();
    const result = await applySymbolRenameWithLsp(
      root,
      "oldName",
      "newName",
      ["sub"],
      (rel) => rel
    );
    expect(result?.results[0]?.success).toBe(false);
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("export const oldName = 1;\n");
  });
});

describe("applySymbolRenameWithLsp — edits outside the given paths", () => {
  it("renames nothing and names the files the paths leave out", async () => {
    const root = setup();
    const result = await applySymbolRenameWithLsp(
      root,
      "oldName",
      "newName",
      ["a.ts"],
      (rel) => rel
    );
    expect(result?.results[0]).toMatchObject({ success: false });
    expect(result?.results[0]?.message).toContain("b.ts");
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("export const oldName = 1;\n");
  });
});
