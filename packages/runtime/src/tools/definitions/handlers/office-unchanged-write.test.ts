import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { isNoopWriteResult } from "../../../agent/orchestrator/write-churn-policy.js";
import { handleDocumentTool } from "./document-tool-handlers.js";
import { handlePresentationTool } from "./presentation-tool-handlers.js";
import { handleSpreadsheetTool } from "./spreadsheet-tool-handlers.js";

/**
 * The Office creators re-render the whole file on every call, so the bytes
 * change each time (zip timestamps). Whether CONTENT changed is decided on the
 * spec through the one sidecar save (`saveOfficeSidecar`), and reported as the
 * shared `unchanged: true` write result.
 */

type WriteResult = {
  success: boolean;
  path: string;
  writtenPaths: string[];
  unchanged?: boolean;
  message: string;
};

const SHEET = {
  name: "Q1",
  columns: ["Monat", "Betrag"],
  rows: [
    ["Jan", 100],
    ["Feb", 120]
  ]
};

async function spreadsheet(
  root: string,
  args: Record<string, unknown>
): Promise<WriteResult & { raw: string }> {
  const raw = (await handleSpreadsheetTool(
    "create_spreadsheet",
    root,
    { path: "documents/budget.xlsx", ...args },
    {}
  ))!;
  return { ...(JSON.parse(raw) as WriteResult), raw };
}

describe("Office creators — writes that change nothing say so", () => {
  it("create_spreadsheet: the same spec again is unchanged, and the model is told plainly", async () => {
    const root = await makeTempDir("mokun-unchanged-xlsx-");
    const first = await spreadsheet(root, { sheets: [SHEET] });
    expect(first.success).toBe(true);
    expect(first.unchanged).toBeUndefined();
    expect(isNoopWriteResult(first.raw)).toBe(false);

    const again = await spreadsheet(root, { sheets: [SHEET] });
    expect(again.success).toBe(true);
    expect(again.unchanged).toBe(true);
    expect(again.writtenPaths).toEqual([first.path]);
    expect(again.message).toMatch(
      /^Nothing changed: .*budget\.xlsx already holds exactly this content/
    );
    expect(again.message).toContain("Sending the same spec again changes nothing");
    expect(isNoopWriteResult(again.raw)).toBe(true);
  });

  it("create_spreadsheet patch: identical content is unchanged, a real change is not", async () => {
    const root = await makeTempDir("mokun-unchanged-xlsx-patch-");
    await spreadsheet(root, { sheets: [SHEET] });

    const samePatch = { mode: "patch", patch: [{ index: 0, sheet: SHEET }] };
    expect((await spreadsheet(root, samePatch)).unchanged).toBe(true);
    // Ten identical patches in the live failure: every one stays a no-op.
    expect((await spreadsheet(root, samePatch)).unchanged).toBe(true);

    const changed = await spreadsheet(root, {
      mode: "patch",
      patch: [
        {
          index: 0,
          sheet: {
            ...SHEET,
            rows: [
              ["Jan", 100],
              ["Feb", 999]
            ]
          }
        }
      ]
    });
    expect(changed.success).toBe(true);
    expect(changed.unchanged).toBeUndefined();
  });

  it("create_spreadsheet: the same spec over a file edited since is a change (it reverts that edit)", async () => {
    const root = await makeTempDir("mokun-unchanged-xlsx-edited-");
    const first = await spreadsheet(root, { sheets: [SHEET] });
    await writeFile(path.join(root, first.path), "edited outside Mokun");
    const again = await spreadsheet(root, { sheets: [SHEET] });
    expect(again.success).toBe(true);
    expect(again.unchanged).toBeUndefined();
    expect(again.message).toContain("those changes are not in the new file");
  });

  it("create_document: the same blocks again are unchanged", async () => {
    const root = await makeTempDir("mokun-unchanged-docx-");
    const args = {
      path: "documents/bericht.docx",
      blocks: [
        { type: "heading", text: "Bericht" },
        { paragraph: "Text." },
        { table: { columns: ["A"], rows: [["1"]] } }
      ]
    };
    const first = JSON.parse(
      (await handleDocumentTool("create_document", root, args, {}))!
    ) as WriteResult;
    expect(first.success).toBe(true);
    expect(first.unchanged).toBeUndefined();
    const again = JSON.parse(
      (await handleDocumentTool("create_document", root, args, {}))!
    ) as WriteResult;
    expect(again.success).toBe(true);
    expect(again.unchanged).toBe(true);
    expect(again.message).toMatch(/^Nothing changed: /);

    const changed = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        root,
        { ...args, blocks: [{ paragraph: "Anders." }] },
        {}
      ))!
    ) as WriteResult;
    expect(changed.unchanged).toBeUndefined();
  });

  it("create_presentation: the same slides again are unchanged", async () => {
    const root = await makeTempDir("mokun-unchanged-pptx-");
    const args = {
      path: "presentations/deck.pptx",
      slides: [
        { layout: "title", title: "Strategie 2026" },
        { layout: "bullets", title: "Ziele", bullets: [{ text: "Wachstum" }, { text: "Qualität" }] }
      ]
    };
    const first = JSON.parse(
      (await handlePresentationTool("create_presentation", args, { workspaceRoot: root }))!
    ) as WriteResult;
    expect(first.success).toBe(true);
    expect(first.unchanged).toBeUndefined();
    const again = JSON.parse(
      (await handlePresentationTool("create_presentation", args, { workspaceRoot: root }))!
    ) as WriteResult;
    expect(again.success).toBe(true);
    expect(again.unchanged).toBe(true);
    expect(again.message).toMatch(/^Nothing changed: /);
  });
});
