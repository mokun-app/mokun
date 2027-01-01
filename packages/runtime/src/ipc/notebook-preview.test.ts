import { writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readNotebookPreview } from "./notebook-preview.js";

const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { language_info: { name: "python" } },
  cells: [
    { cell_type: "markdown", id: "a", metadata: {}, source: ["# Tides\n", "By hour."] },
    {
      cell_type: "code",
      id: "b",
      metadata: {},
      execution_count: 1,
      source: "print('```')",
      outputs: [
        { output_type: "stream", name: "stdout", text: ["```\n"] },
        {
          output_type: "display_data",
          data: { "image/png": "iVBO\nRw0K", "text/plain": "<Figure>" }
        },
        {
          output_type: "error",
          ename: "KeyError",
          evalue: "'x'",
          traceback: ["\u001b[31mKeyError\u001b[0m: 'x'"]
        }
      ]
    },
    { cell_type: "code", id: "c", metadata: {}, execution_count: null, source: [], outputs: [] }
  ]
};

describe("readNotebookPreview", () => {
  it("gives cells, printed text, pictures and errors in reading order", async () => {
    const workspace = await makeTempDir("mokun-notebook-preview-");
    await writeFile(path.join(workspace, "tides.ipynb"), JSON.stringify(notebook));
    expect(await readNotebookPreview(workspace, "tides.ipynb", [])).toEqual({
      success: true,
      leftOut: 0,
      blocks: [
        { kind: "markdown", text: "# Tides\nBy hour." },
        { kind: "markdown", text: "````python\nprint('```')\n````" },
        { kind: "output", text: "```" },
        { kind: "image", mimeType: "image/png", base64: "iVBORw0K" },
        { kind: "error", text: "KeyError: 'x'" }
      ]
    });
  });

  it("says why a file is no notebook, and reads none outside the folders", async () => {
    const workspace = await makeTempDir("mokun-notebook-preview-bad-");
    await writeFile(path.join(workspace, "old.ipynb"), JSON.stringify({ nbformat: 3 }));
    const old = await readNotebookPreview(workspace, "old.ipynb", []);
    expect(old).toMatchObject({ success: false, error: expect.stringContaining("nbformat 4") });
    const outside = await makeTempDir("mokun-notebook-preview-outside-");
    await writeFile(path.join(outside, "x.ipynb"), JSON.stringify(notebook));
    expect((await readNotebookPreview(workspace, path.join(outside, "x.ipynb"), [])).success).toBe(
      false
    );
  });
});
