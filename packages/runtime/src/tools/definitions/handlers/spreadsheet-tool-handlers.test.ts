import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { handleSpreadsheetTool } from "./spreadsheet-tool-handlers.js";
import { makeTempDir } from "@mokun/core/test-support";
import { officeSidecarPath } from "../../office-sidecar.js";

async function firstSheet(absPath: string) {
  const mod = await import("@excel.js/exceljs");
  const ExcelJS = (mod as typeof mod & { default?: typeof mod }).default ?? mod;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(absPath);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error(`no sheet in ${absPath}`);
  return sheet;
}

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-xlsx-tool-");
}

describe("create_spreadsheet handler", () => {
  it("fills sheets from a data file instead of re-typed rows and reports the binding", async () => {
    const root = await tmpRoot();
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      path.join(root, "daten.csv"),
      "Posten,Betrag,Quelle\nJira Enterprise,539330,document_1.pdf#p=1\nConfluence Enterprise,274130,document_1.pdf#p=1\n"
    );
    const result = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          path: "analyse.xlsx",
          sheets: [
            { name: "Daten", from: "daten.csv" },
            {
              name: "Auswahl",
              from: "daten.csv",
              columns: ["Betrag", "Posten"],
              rows: [["re-typed", 1]]
            },
            { name: "Fehlt", from: "fehlt.csv" }
          ]
        },
        {}
      ))!
    ) as {
      success: boolean;
      path: string;
      status: string;
      message: string;
      dropped: Array<{ reason: string }>;
      dataSources: Array<{
        target: string;
        from: string;
        rows: number;
        sourceHash?: string;
        inlineRowsIgnored?: boolean;
      }>;
    };
    expect(result.success).toBe(true);
    expect(result.dataSources).toEqual([
      expect.objectContaining({
        target: "Daten",
        from: "daten.csv",
        rows: 2,
        sourceHash: expect.stringMatching(/^[0-9a-f]{64}$/)
      }),
      expect.objectContaining({ target: "Auswahl", rows: 2, inlineRowsIgnored: true })
    ]);
    expect(result.dataSources[0]!.sourceHash).toBe(result.dataSources[1]!.sourceHash);
    expect(result.message).toContain("Inline rows sent with from were ignored");
    // The unreadable ref is reported as a dropped sheet, never silently skipped.
    expect(result.status).toBe("partial");
    expect(result.dropped[0]!.reason).toContain("fehlt.csv");

    const { extractDocumentArtifact } = await import("../../document/extract-artifact.js");
    const workbook = await extractDocumentArtifact(path.join(root, result.path));
    expect(workbook.text).toContain("539330");
    expect(workbook.text).not.toContain("re-typed");
  });

  it("accepts spec fields as JSON strings (local models often stringify)", async () => {
    const root = await tmpRoot();
    const result = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          path: "documents/kosten",
          sheets: JSON.stringify([
            { name: "Q1", columns: ["Monat", "Betrag"], rows: [["Jan", 100]] }
          ])
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/documents/kosten.xlsx");
  });

  it("repairs malformed xlsx sheet rows from local models", async () => {
    const root = await tmpRoot();
    const sheets =
      '[{"name":"Fakten","columns":["Dinosaurier","Fakt"],"rows":[["T-Rex","Hatte einen extrem kräftigen Biss"]}, {"Brachiosaurus","War ein riesiger Pflanzenfresser"}, {"Velociraptor","War etwa truthahngroß und gefiedert"}], "zebra": true}]';

    const result = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          title: "Dinosaurier Fakten",
          sheets
        },
        {}
      ))!
    ) as { success: boolean; path: string; bytes: number; error?: string };

    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/documents/Dinosaurier Fakten.xlsx");
    expect(result.bytes).toBeGreaterThan(2_000);
    const file = await stat(path.join(root, result.path));
    expect(file.size).toBe(result.bytes);
  });

  it("reports rows that arrive without cells instead of saying ok (live eval 2026-10-05)", async () => {
    const root = await tmpRoot();
    // What a strict-mode grammar on an item-less row schema let the model send, ten times.
    const args = {
      path: "artifacts/documents/kits.xlsx",
      sheets: [{ name: "Kits", columns: ["kit", "version"], rows: [[], [], []] }]
    };
    const raw = (await handleSpreadsheetTool("create_spreadsheet", root, args, {}))!;
    const result = JSON.parse(raw) as {
      success: boolean;
      status: string;
      message: string;
      dropped: Array<{ index: number; kind: string; reason: string }>;
      _fidelity: { requested: { rows: number }; delivered: { rows: number } };
    };
    expect(result.success).toBe(true);
    expect(result.status).toBe("partial");
    expect(result._fidelity.requested.rows).toBe(3);
    expect(result._fidelity.delivered.rows).toBe(0);
    expect(result.dropped).toHaveLength(3);
    expect(result.dropped[0]).toEqual({
      index: 0,
      kind: "row",
      reason: "row has no cells — expected 2: kit, version"
    });
    expect(result.message).toContain("WARNING: 3 item(s) OMITTED");

    // The airlock fidelity plane sees the narrowing too.
    const { measureToolFidelity } = await import("../../../agent/airlock/fidelity-registry.js");
    const fidelity = measureToolFidelity(
      "create_spreadsheet",
      args,
      JSON.parse(raw) as Record<string, unknown>,
      []
    );
    expect(fidelity?.dropped).toEqual([
      expect.objectContaining({ what: "3 rows", why: expect.stringContaining("row has no cells") })
    ]);
  });

  it("writes the cells the model typed through the executor's argument parse (version 2.0 stays text)", async () => {
    const root = await tmpRoot();
    const { parseToolArgumentsStrict } =
      await import("../../../agent/dialect/tool-arg-normalize.js");
    const parsed = parseToolArgumentsStrict(
      JSON.stringify({
        path: "artifacts/documents/kits.xlsx",
        sheets: [
          {
            name: "Kits",
            columns: ["kit", "version", "count"],
            rows: [
              ["Aurora", "4.2.1", "3"],
              ["NebulaUI", "2.0", 3.5],
              ["CascadeKit", "1.70", "007"]
            ]
          }
        ]
      }),
      { toolName: "create_spreadsheet" }
    );
    expect(parsed.ok).toBe(true);
    const result = JSON.parse(
      (await handleSpreadsheetTool("create_spreadsheet", root, parsed.ok ? parsed.args : {}, {}))!
    ) as { success: boolean; status: string; path: string };
    expect(result.status).toBe("ok");
    const sheet = await firstSheet(path.join(root, result.path));
    const cell = (ref: string) => sheet.getCell(ref).value;
    expect(await cell("B2")).toBe("4.2.1");
    expect(await cell("C2")).toBe(3);
    expect(await cell("B3")).toBe("2.0");
    expect(await cell("C3")).toBe(3.5);
    expect(await cell("B4")).toBe("1.70");
    expect(await cell("C4")).toBe("007");
  });

  it("patch counts the rows it was sent, reports their losses and unused sheets[], not delete patches", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          path: "documents/kits.xlsx",
          sheets: [
            { name: "Kits", columns: ["kit", "version"], rows: [["Aurora", "4.2.1"]] },
            { name: "Alt", columns: ["kit"], rows: [["x"]] }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string; status: string };
    expect(created.status).toBe("ok");

    const patched = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          mode: "patch",
          path: created.path,
          patch: [
            {
              index: 0,
              sheet: {
                name: "Kits",
                columns: ["kit", "version"],
                rows: [[], ["NebulaUI", "2.0.1"]]
              }
            },
            { index: 1, delete: true }
          ],
          sheets: [{ name: "Ignored", columns: ["a"], rows: [["b"]] }]
        },
        {}
      ))!
    ) as {
      status: string;
      dropped: Array<{ index: number; kind: string; reason: string }>;
      _fidelity: { requested: { rows: number }; delivered: { rows: number } };
      inventory: Array<{ id?: string }>;
    };
    expect(patched.status).toBe("partial");
    expect(patched._fidelity.requested.rows).toBe(2);
    expect(patched._fidelity.delivered.rows).toBe(1);
    expect(patched.dropped).toEqual([
      {
        index: 0,
        kind: "sheet",
        reason: expect.stringContaining('mode "patch" applies patch[] only')
      },
      { index: 0, kind: "row", reason: "row has no cells — expected 2: kit, version" }
    ]);
    expect(patched.inventory.map((entry) => entry.id)).toEqual(["Kits"]);
  });

  it("returns null for other tool names", async () => {
    expect(await handleSpreadsheetTool("create_document", "/tmp", {}, {})).toBeNull();
  });

  it("append does not clobber theme and reports this-call fidelity", async () => {
    const root = await tmpRoot();
    const created = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          title: "Kosten",
          path: "documents/kosten.xlsx",
          theme: { headerFill: "1A3C6E", headerColor: "FFFFFF" },
          sheets: [{ name: "Q1", columns: ["Monat", "Betrag"], rows: [["Jan", 100]] }]
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(created.success).toBe(true);

    const appended = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          mode: "append",
          path: created.path,
          sheets: [{ name: "Q2", columns: ["Monat", "Betrag"], rows: [["Apr", 200]] }]
        },
        {}
      ))!
    ) as {
      success: boolean;
      mode: string;
      inventory: Array<{ index: number; id?: string; preview: string }>;
      _fidelity: { delivered: { sheets: number }; total: { sheets: number } };
      mutate: { applied: number; total: number };
    };
    expect(appended.success).toBe(true);
    expect(appended.mode).toBe("append");
    expect(appended._fidelity.delivered.sheets).toBe(1);
    expect(appended._fidelity.total.sheets).toBe(2);
    expect(appended.mutate.total).toBe(2);
    expect(appended.inventory.map((entry) => entry.id)).toEqual(["Q1", "Q2"]);

    const sidecar = JSON.parse(
      await readFile(officeSidecarPath(path.join(root, created.path)), "utf8")
    ) as {
      spec: { theme?: { headerFill?: string }; sheets: unknown[] };
    };
    expect(sidecar.spec.theme?.headerFill).toBe("1A3C6E");
    expect(sidecar.spec.sheets).toHaveLength(2);
  });
});
