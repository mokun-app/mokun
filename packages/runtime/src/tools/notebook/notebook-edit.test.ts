import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  cellSourceText,
  parseNotebook,
  renderNotebookView,
  serializeNotebook,
  splitSourceLines,
  type Notebook
} from "./notebook-document.js";
import { applyNotebookEdits, coerceNotebookEdits, type NotebookEditOp } from "./notebook-edit.js";
import { runWithToolContextBudget } from "../../utils/tool-call-context.js";

const FIXTURE = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "sales.ipynb"),
  "utf8"
);

function load(): { notebook: Notebook; format: Parameters<typeof serializeNotebook>[1] } {
  const parsed = parseNotebook(FIXTURE);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed;
}

function apply(ops: NotebookEditOp[]): Notebook {
  const result = applyNotebookEdits(load().notebook, ops);
  if (!result.ok) throw new Error(result.error);
  return result.notebook;
}

describe("notebook document", () => {
  it("round-trips a Jupyter-written notebook byte-identically", () => {
    const { notebook, format } = load();
    expect(format).toEqual({ indent: 1, trailingNewline: true });
    expect(serializeNotebook(notebook, format)).toBe(FIXTURE);
  });

  it("rejects non-nbformat-4 and malformed notebooks", () => {
    expect(parseNotebook('{"nbformat": 3, "worksheets": []}')).toMatchObject({ ok: false });
    expect(parseNotebook("{not json")).toMatchObject({ ok: false });
    expect(
      parseNotebook(
        '{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[{"cell_type":"x","source":""}]}'
      )
    ).toMatchObject({ ok: false, error: expect.stringContaining("cell_type") });
  });

  it("splits source into Jupyter's line list", () => {
    expect(splitSourceLines("a\nb\n")).toEqual(["a\n", "b\n"]);
    expect(splitSourceLines("a\nb")).toEqual(["a\n", "b"]);
    expect(splitSourceLines("")).toEqual([]);
  });

  it("renders addressable cells with ids, indices and summarized outputs", () => {
    const view = renderNotebookView(load().notebook, "sales.ipynb");
    expect(view).toContain("nbformat 4.5");
    expect(view).toContain("kernel Python 3 (python)");
    expect(view).toContain("--- [1] · id=e5f6a7b8 · code · exec 1 ---");
    expect(view).toContain("> stdout: loaded 120 rows");
    expect(view).toContain("[image/png]");
    expect(view).toContain("> result: 42");
    expect(view).not.toContain("iVBORw0KGgo");
  });
});

describe("notebook edits", () => {
  it("replaces a cell by id, clearing its outputs and keeping every other cell", () => {
    const { notebook: original } = load();
    const edited = apply([{ mode: "replace", cell: "e5f6a7b8", source: "x = 1\ny = 2" }]);
    const cell = edited.cells[1]!;
    expect(cell.source).toEqual(["x = 1\n", "y = 2"]);
    expect(cell.outputs).toEqual([]);
    expect(cell.execution_count).toBeNull();
    expect(cell.metadata).toEqual({ tags: ["setup"] });
    expect(edited.cells[2]).toEqual(original.cells[2]);
    expect(edited.metadata).toEqual(original.metadata);
  });

  it("replaces by index and keeps a plain-string source a string", () => {
    const edited = apply([{ mode: "replace", cell: "3", source: "new raw" }]);
    expect(edited.cells[3]!.source).toBe("new raw");
  });

  it("inserts before/after a cell and at the end with fresh unique ids", () => {
    const edited = apply([
      { mode: "insert", cell: 0, where: "before", source: "# Intro", cellType: "markdown" },
      { mode: "insert", cell: "e5f6a7b8", source: "print(1)" },
      { mode: "insert", source: "tail" }
    ]);
    expect(edited.cells.map((c) => c.cell_type)).toEqual([
      "markdown",
      "markdown",
      "code",
      "code",
      "code",
      "raw",
      "code"
    ]);
    expect(cellSourceText(edited.cells[0]!)).toBe("# Intro");
    expect(cellSourceText(edited.cells[3]!)).toBe("print(1)");
    expect(edited.cells[3]).toMatchObject({ outputs: [], execution_count: null });
    const ids = edited.cells.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id))).toBe(
      true
    );
  });

  it("deletes a cell and retypes another", () => {
    const edited = apply([
      { mode: "delete", cell: "a1b2c3d4" },
      { mode: "set_type", cell: "c9d0e1f2", cellType: "markdown" }
    ]);
    expect(edited.cells).toHaveLength(3);
    expect(edited.cells[1]!.cell_type).toBe("markdown");
    expect(edited.cells[1]!.outputs).toBeUndefined();
    expect(edited.cells[1]!.execution_count).toBeUndefined();
    const back = applyNotebookEdits(edited, [{ mode: "set_type", cell: 1, cellType: "code" }]);
    expect(back.ok && back.notebook.cells[1]).toMatchObject({ outputs: [], execution_count: null });
  });

  it("fails on an unknown cell, naming the valid range, and changes nothing", () => {
    const { notebook } = load();
    const before = JSON.stringify(notebook);
    const result = applyNotebookEdits(notebook, [
      { mode: "delete", cell: 0 },
      { mode: "replace", cell: 9, source: "x" }
    ]);
    expect(result).toMatchObject({ ok: false, failedEdit: 1 });
    expect(!result.ok && result.error).toMatch(/indices 0\.\.2/);
    expect(JSON.stringify(notebook)).toBe(before);
  });

  it("omits ids on pre-4.5 notebooks", () => {
    const old: Notebook = {
      nbformat: 4,
      nbformat_minor: 2,
      metadata: {},
      cells: [{ cell_type: "code", metadata: {}, source: [], outputs: [], execution_count: null }]
    };
    const result = applyNotebookEdits(old, [{ mode: "insert", source: "x" }]);
    expect(result.ok && result.notebook.cells[1]!.id).toBeUndefined();
  });
});

describe("coerceNotebookEdits", () => {
  it("accepts a flat call, aliases, and JSON-stringified edits", () => {
    expect(coerceNotebookEdits({ path: "a.ipynb", cell_id: "x", new_source: "y" })).toEqual({
      ok: true,
      ops: [{ mode: "replace", cell: "x", source: "y" }]
    });
    const batch = coerceNotebookEdits({
      edits: JSON.stringify([
        { mode: "insert", source: "a", cell_type: "markdown", where: "before", cell: 2 },
        { edit_mode: "delete", cell: "z" }
      ])
    });
    expect(batch).toEqual({
      ok: true,
      ops: [
        { mode: "insert", cell: 2, source: "a", cellType: "markdown", where: "before" },
        { mode: "delete", cell: "z" }
      ]
    });
    expect(coerceNotebookEdits({ edits: { cell: 1, source: "s" } })).toMatchObject({ ok: true });
  });

  it("rejects unknown modes and cell types", () => {
    expect(coerceNotebookEdits({ mode: "move", cell: 1 })).toMatchObject({ ok: false });
    expect(coerceNotebookEdits({ cell: 1, source: "s", cell_type: "sql" })).toMatchObject({
      ok: false
    });
  });
});

describe("notebook view window scaling", () => {
  const big: Notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {},
    cells: Array.from({ length: 200 }, (_, i) => ({
      cell_type: "markdown" as const,
      id: `cell${i}`,
      metadata: {},
      source: "x".repeat(1_000)
    }))
  };
  const shown = (budget: number | undefined) =>
    runWithToolContextBudget(budget, () => renderNotebookView(big, "big.ipynb")).match(/^--- \[/gm)
      ?.length ?? 0;

  it("fits more cells in a larger window and fewer in a smaller one", () => {
    const base = shown(undefined);
    expect(base).toBeGreaterThan(40);
    expect(shown(131_072)).toBeGreaterThan(base * 1.9);
    expect(shown(32_768)).toBeLessThan(base * 0.6);
  });
});
