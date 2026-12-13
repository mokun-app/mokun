import { copyFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  generateCoworkCorpus,
  type CoworkCorpus
} from "../tools/document/fixtures/cowork-corpus.js";
import { assertIpcMethodParams } from "./parameter-validation.js";
import { readTablePreview, TABLE_PREVIEW_MAX_ROWS } from "./table-preview.js";

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-table-preview-corpus-"));
}, 60_000);

describe("readTablePreview", () => {
  it("reads a CSV as one table with its header", async () => {
    const workspace = await makeTempDir("mokun-table-preview-csv-");
    await writeFile(path.join(workspace, "rows.csv"), "Region,Umsatz\nNord,120\nSüd,95\n");
    const result = await readTablePreview(workspace, "rows.csv", []);
    expect(result.success).toBe(true);
    expect(result.tables).toHaveLength(1);
    expect(result.tables?.[0]).toMatchObject({
      columns: ["Region", "Umsatz"],
      rows: [
        ["Nord", 120],
        ["Süd", 95]
      ],
      totalRows: 2
    });
  });

  it("reads every sheet of a workbook", async () => {
    const workspace = await makeTempDir("mokun-table-preview-xlsx-");
    await copyFile(corpus.files.xlsx, path.join(workspace, "Budget.xlsx"));
    const result = await readTablePreview(workspace, "Budget.xlsx", []);
    expect(result.success).toBe(true);
    expect(result.tables?.length).toBeGreaterThan(0);
    for (const table of result.tables ?? []) {
      expect(table.columns.length).toBeGreaterThan(0);
      expect(table.totalRows).toBe(table.rows.length);
    }
  });

  it("caps rows but reports the real count", async () => {
    const workspace = await makeTempDir("mokun-table-preview-cap-");
    const lines = [
      "Nummer,Artikel",
      ...Array.from({ length: TABLE_PREVIEW_MAX_ROWS + 5 }, (_, i) => `${i},Artikel ${i}`)
    ];
    await writeFile(path.join(workspace, "big.csv"), `${lines.join("\n")}\n`);
    const table = (await readTablePreview(workspace, "big.csv", [])).tables?.[0];
    expect(table?.rows).toHaveLength(TABLE_PREVIEW_MAX_ROWS);
    expect(table?.totalRows).toBe(TABLE_PREVIEW_MAX_ROWS + 5);
  });

  it("reads only inside the chat's folders, and says when a file has no table", async () => {
    const workspace = await makeTempDir("mokun-table-preview-ws-");
    const outside = await makeTempDir("mokun-table-preview-out-");
    await writeFile(path.join(outside, "secret.csv"), "a\n1\n");
    expect(await readTablePreview(workspace, path.join(outside, "secret.csv"), [])).toEqual({
      success: false,
      error: "This file is outside the chat's folders."
    });
    await writeFile(path.join(workspace, "notes.txt"), "just prose");
    expect((await readTablePreview(workspace, "notes.txt", [])).success).toBe(false);
  });

  it("validates its IPC parameters", () => {
    expect(() => assertIpcMethodParams("readTablePreview", { path: "a.csv" })).not.toThrow();
    expect(() => assertIpcMethodParams("readTablePreview", { path: "" })).toThrow(
      "readTablePreview path must be a non-empty string"
    );
  });
});
