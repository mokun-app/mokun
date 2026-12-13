import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { handleDocumentTool } from "./document-tool-handlers.js";
import { handleReadArtifact } from "./artifact-read-handlers.js";

describe("read_artifact on Office files", () => {
  it("returns the text and the patch inventory, never the ZIP bytes", async () => {
    const root = await makeTempDir("mokun-office-read-");
    const created = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        {
          title: "Bericht",
          path: "documents/bericht.docx",
          blocks: [{ heading: "Ergebnisse", level: 1 }, { paragraph: "Kosten gesenkt." }]
        },
        {}
      ))!
    ) as { path: string };
    for (const mode of [undefined, "full"]) {
      const read = JSON.parse(
        await handleReadArtifact(root, { path: created.path, ...(mode ? { mode } : {}) }, {})
      ) as {
        success: boolean;
        contentMode: string;
        content: string;
        inventory: Array<{ index: number; preview: string }>;
        message: string;
      };
      expect(read.success).toBe(true);
      expect(read.contentMode).toBe("office-outline");
      expect(read.content).toContain("Kosten gesenkt.");
      expect(read.content).not.toContain("PK");
      expect(read.inventory.map((entry) => entry.preview)).toEqual([
        "Ergebnisse",
        "Kosten gesenkt."
      ]);
      expect(read.message).toContain('mode "patch" on inventory[].index');
    }
  });

  it("still reports a missing Office file as not found", async () => {
    const root = await makeTempDir("mokun-office-read-");
    const read = JSON.parse(
      await handleReadArtifact(root, { path: "artifacts/documents/nope.docx" }, {})
    ) as { success: boolean; error: string };
    expect(read.success).toBe(false);
    expect(read.error).toContain("Artifact not found");
  });

  it("shows a workbook as A1-addressed rows, header first", async () => {
    const root = await makeTempDir("mokun-office-read-");
    const { handleSpreadsheetTool } = await import("./spreadsheet-tool-handlers.js");
    const created = JSON.parse(
      (await handleSpreadsheetTool(
        "create_spreadsheet",
        root,
        {
          title: "Umsatz",
          path: "documents/umsatz.xlsx",
          sheets: [
            {
              name: "Umsatz",
              columns: ["Monat", "Umsatz"],
              rows: [
                ["Jan", 1200],
                ["Feb", 1500]
              ]
            }
          ]
        },
        {}
      ))!
    ) as { path: string };
    const read = JSON.parse(await handleReadArtifact(root, { path: created.path }, {})) as {
      content: string;
    };
    expect(read.content).toBe(
      'Sheet 1 "Umsatz":\nRow 1 (header): A1 Monat | B1 Umsatz\nRow 2: A2 Jan | B2 1200\nRow 3: A3 Feb | B3 1500'
    );
  });
});
