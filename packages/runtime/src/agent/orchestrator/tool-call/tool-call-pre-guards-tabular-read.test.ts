import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { tabularReadRedirectStep } from "./tool-call-pre-guards-tabular-read.js";
import { buildTabularReadRefusal, looksLikeTabularDataFile } from "../tabular-bulk-read.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { LoopSubmitFacts } from "../loop-turn/loop-turn-submit-facts.js";
import type { AttachmentEvidenceTarget } from "../../attachment-evidence-policy.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import {
  ATTACHMENT_DERIVED_RESULT_CHECK_ID,
  attachmentAnalysisCheckArgsHash
} from "../../attachment-evidence-policy.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { runWithToolContextBudget } from "../../../utils/tool-call-context.js";
import { countTokens } from "../../../utils/tokenizer.js";
import { RecoveryEngine } from "../../turn/run/recovery-engine.js";
import { resolveTabularBulkReadTokens, resolveTabularPreviewTokens } from "../tabular-bulk-read.js";

function bigCsv(rows: number): string {
  const lines = ["id,item,amount,date"];
  for (let i = 1; i <= rows; i++) lines.push(`${i},item-${i},${i * 7}.50,2026-01-${(i % 28) + 1}`);
  return `${lines.join("\n")}\n`;
}

async function writeWorkbook(file: string, sheetName: string, rows: unknown[][]): Promise<void> {
  const ExcelJS = (await import("@excel.js/exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  for (const row of rows) sheet.addRow(row);
  await workbook.xlsx.writeFile(file);
}

function analysisTarget(path: string): AttachmentEvidenceTarget {
  return { path, filename: path.split("/").pop() ?? path, kind: "document", analysisReady: true };
}

function chatState(
  calls: Array<{ id: string; args: Record<string, unknown>; name?: string }>,
  workspaceRoot = process.cwd(),
  facts: Partial<LoopSubmitFacts> = {}
): {
  state: GuardExecutionState;
  blocked: Array<{ id: string; message: string; guardId?: string }>;
  controls: Array<{
    key: string;
    options: { oneShot?: boolean; isResolved?: (ctx: unknown) => boolean } | undefined;
  }>;
} {
  const blocked: Array<{ id: string; message: string; guardId?: string }> = [];
  const controls: Array<{
    key: string;
    options: { oneShot?: boolean; isResolved?: (ctx: unknown) => boolean } | undefined;
  }> = [];
  const loopCtx = new LoopTurnContext({ responseMode: "chat", ...facts });
  const state = {
    regularCalls: calls.map((c) => ({
      id: c.id,
      type: "function" as const,
      function: { name: c.name ?? "workspace_read", arguments: JSON.stringify(c.args) }
    })),
    guard: (tc: { id: string }, refusal: { body: string }, meta?: { guardId?: string }) => {
      blocked.push({
        id: tc.id,
        message: refusal.body,
        ...(meta?.guardId ? { guardId: meta.guardId } : {})
      });
      return true;
    },
    options: {
      loopCtx,
      workspaceRoot,
      spawnCallCount: 0,
      sink: {
        recordTurnFailed: () => undefined,
        addStructuredControl: (
          key: string,
          _state: unknown,
          options?: {
            oneShot?: boolean;
            isResolved?: (ctx: unknown) => boolean;
          }
        ) => controls.push({ key, options })
      }
    }
  } as unknown as GuardExecutionState;
  return { state, blocked, controls };
}

describe("looksLikeTabularDataFile", () => {
  it("flags spreadsheet-kin extensions by name", () => {
    expect(looksLikeTabularDataFile("uploads/chat/sales.csv")).toBe(true);
    expect(looksLikeTabularDataFile("data.tsv")).toBe(true);
    expect(looksLikeTabularDataFile("workbook.xlsx")).toBe(true);
    expect(looksLikeTabularDataFile("records.jsonl")).toBe(true);
  });

  it("flags root-array JSON datasets but not configs or scalar arrays", () => {
    const dir = makeTempDirSync("mokun-tabular-");
    const dataset = path.join(dir, "export.json");
    writeFileSync(dataset, `[{"id": 1, "item": "a"}, {"id": 2, "item": "b"}]`);
    expect(looksLikeTabularDataFile(dataset)).toBe(true);

    const config = path.join(dir, "package.json");
    writeFileSync(config, '{\n  "name": "mokun",\n  "version": "1.0.0"\n}');
    expect(looksLikeTabularDataFile(config)).toBe(false);

    const scalars = path.join(dir, "ids.json");
    writeFileSync(scalars, "[1, 2, 3]");
    expect(looksLikeTabularDataFile(scalars)).toBe(false);
  });

  it("treats big files as analysis inputs regardless of shape", () => {
    const dir = makeTempDirSync("mokun-tabular-big-");
    const big = path.join(dir, "log.txt");
    writeFileSync(big, "x".repeat(600 * 1024));
    expect(looksLikeTabularDataFile(big)).toBe(true);
  });
});

describe("tabularReadRedirectStep", () => {
  it("blocks a bulk workspace_read of a csv in chat mode with a run_analysis NEXT", async () => {
    const dir = makeTempDirSync("mokun-tabular-blk-");
    const file = path.join(dir, "umsaetze.csv");
    writeFileSync(file, bigCsv(3_000));
    const { state, blocked } = chatState([{ id: "t1", args: { path: file } }]);
    await tabularReadRedirectStep(state);
    expect(state.regularCalls).toHaveLength(0);
    expect(blocked[0]?.message).toContain("run_analysis");
    expect(blocked[0]?.guardId).toBe("tabular_read_redirect");
  });

  it("blocks discovery and stale reads while the current attachment awaits analysis", async () => {
    const { state, blocked } = chatState(
      [
        { id: "ls", name: "workspace_ls", args: {} },
        { id: "glob", name: "workspace_glob", args: { pattern: "**/*.csv" } },
        { id: "old-read", args: { path: "uploads/old-session/sales.csv", limit: 20 } },
        {
          id: "current-analysis",
          name: "run_analysis",
          args: { file: "uploads/current-session/sales.csv" }
        }
      ],
      "/workspace",
      { attachmentEvidenceTargets: [analysisTarget("uploads/current-session/sales.csv")] }
    );

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["current-analysis"]);
    expect(blocked.map((call) => call.id).sort()).toEqual(["glob", "ls", "old-read"]);
    expect(blocked.every((call) => call.message)).toBe(true);
  });

  it("allows run_analysis to auto-load the single current attachment", async () => {
    const { state, blocked } = chatState([{ id: "auto-analysis", name: "run_analysis", args: {} }]);
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["auto-analysis"]);
    expect(blocked).toHaveLength(0);
  });
  it("blocks file hunts and reads of the pending attachment; a content search stays allowed", async () => {
    const { state, blocked } = chatState(
      [
        { id: "targeted-current", args: { path: "uploads/current/sales.csv", limit: 10 } },
        {
          id: "exact-glob",
          name: "workspace_glob",
          args: { pattern: "uploads/current/sales.csv" }
        },
        { id: "search", name: "workspace_search", args: { query: "sales" } },
        { id: "directory", args: { path: "uploads/old-session" } }
      ],
      process.cwd(),
      { attachmentEvidenceTargets: [analysisTarget("uploads/current/sales.csv")] }
    );

    await tabularReadRedirectStep(state);

    // Decided from call arguments, not the user's wording: a content search
    // outside uploads/ is not the file-hunt waste class.
    expect(state.regularCalls.map((call) => call.id)).toEqual(["search"]);
    expect(blocked.map((call) => call.id).sort()).toEqual([
      "directory",
      "exact-glob",
      "targeted-current"
    ]);
  });

  it("leaves reads elsewhere in the workspace alone while an attachment awaits analysis", async () => {
    const { state, blocked } = chatState(
      [
        { id: "source", args: { path: "src/index.ts" } },
        { id: "readme", args: { paths: ["README.md", "docs/guide.md"] } },
        { id: "windowed", args: { path: "src/index.ts", limit: 20 } },
        { id: "pathless", args: {} },
        { id: "by-ref", args: { ref: "uploads/current/sales.csv#Sheet1!A1:C5" } },
        { id: "in-list", args: { paths: ["src/index.ts", "uploads/current/sales.csv"] } }
      ],
      process.cwd(),
      { attachmentEvidenceTargets: [analysisTarget("uploads/current/sales.csv")] }
    );

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["source", "readme", "windowed"]);
    expect(blocked.map((call) => call.id).sort()).toEqual(["by-ref", "in-list", "pathless"]);
  });

  it("forces a discovery-only batch to retry instead of executing uploads searches", async () => {
    const { state, blocked } = chatState([
      { id: "ls", name: "workspace_ls", args: { path: "uploads" } },
      { id: "glob", name: "workspace_glob", args: { pattern: "**/*.[cC][sS][vV]" } }
    ]);
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(0);
    expect(blocked).toHaveLength(2);
  });

  it("preserves user-authorized discovery needed for another project file", async () => {
    const { state, blocked } = chatState(
      [
        { id: "glob", name: "workspace_glob", args: { pattern: "data/**/*.csv" } },
        { id: "search", name: "workspace_search", args: { query: "comparison" } }
      ],
      undefined,
      { userMessage: "Compare the attached CSV with another CSV in the project" }
    );
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["glob", "search"]);
    expect(blocked).toHaveLength(0);
  });

  it("blocks rediscovery of a known non-tabular attachment but allows its exact consumer", async () => {
    const { state, blocked } = chatState(
      [
        { id: "glob", name: "workspace_glob", args: { pattern: "uploads/**/*.pdf" } },
        { id: "stale", args: { path: "uploads/old/report.pdf", pages: [1] } },
        { id: "exact", args: { path: "uploads/current/report.pdf", pages: [1] } },
        { id: "unrelated", name: "create_todo_list", args: { items: [] } }
      ],
      undefined,
      {
        userMessage: "Summarize the attached PDF",
        attachmentEvidenceTargets: [
          {
            id: "pdf-current",
            path: "uploads/current/report.pdf",
            filename: "report.pdf",
            kind: "document",
            documentKind: "pdf",
            pathAvailable: true,
            extractionOutcome: "partial",
            analysisRepresentation: "text",
            truncated: true
          }
        ]
      }
    );

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["exact", "unrelated"]);
    expect(blocked.map((call) => call.id)).toEqual(["glob", "stale"]);
  });

  it("does not apply authoritative-source blocking to an unrelated attachment-bearing turn", async () => {
    const { state, blocked } = chatState(
      [{ id: "search", name: "workspace_search", args: { query: "release notes" } }],
      undefined,
      {
        userMessage: "Find the release notes in this project",
        attachmentEvidenceTargets: [
          {
            path: "uploads/current/report.pdf",
            filename: "report.pdf",
            kind: "document"
          }
        ]
      }
    );

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["search"]);
    expect(blocked).toHaveLength(0);
  });

  it("keeps targeted reads available after successful current analysis", async () => {
    const { state, blocked } = chatState([
      { id: "targeted", args: { path: "uploads/current/sales.csv", limit: 20 } }
    ]);
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);
    state.options.loopCtx.evidenceLedger.append({
      checkId: ATTACHMENT_DERIVED_RESULT_CHECK_ID,
      checkVersion: "1",
      subject: ["uploads/current/sales.csv"],
      outcome: "pass",
      summary: "test",
      identity: {
        subjectHashes: { "uploads/current/sales.csv": "missing" },
        checkArgsHash: attachmentAnalysisCheckArgsHash("inspect"),
        epoch: "attachment-submit"
      }
    });

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(1);
    expect(blocked).toHaveLength(0);
  });

  it("resolves a deferred redirect after run_analysis evidence passes", async () => {
    const { state, controls } = chatState([{ id: "ls", name: "workspace_ls", args: {} }]);
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);

    await tabularReadRedirectStep(state);

    const control = controls.find(({ key }) => key === "tabular-read-redirect");
    expect(control?.options?.oneShot).toBe(true);
    expect(
      control?.options?.isResolved?.({
        anchorRecoveryRequired: false,
        filesModifiedCount: 0
      })
    ).toBe(false);

    state.options.loopCtx.evidenceLedger.append({
      checkId: ATTACHMENT_DERIVED_RESULT_CHECK_ID,
      checkVersion: "1",
      subject: ["uploads/current/sales.csv"],
      outcome: "pass",
      summary: "analysis passed",
      identity: {
        subjectHashes: { "uploads/current/sales.csv": "missing" },
        checkArgsHash: attachmentAnalysisCheckArgsHash("inspect"),
        epoch: "attachment-submit"
      }
    });

    expect(
      control?.options?.isResolved?.({
        anchorRecoveryRequired: false,
        filesModifiedCount: 0
      })
    ).toBe(true);
  });
  it("allows targeted reads (anchor_line/limit/pages)", async () => {
    const dir = makeTempDirSync("mokun-tabular-tgt-");
    const file = path.join(dir, "sales.csv");
    writeFileSync(file, "a,b\n1,2\n");
    const { state } = chatState([
      { id: "t1", args: { path: file, anchor_line: 10 } },
      { id: "t2", args: { path: file, limit: 30 } }
    ]);
    await tabularReadRedirectStep(state);
    expect(state.regularCalls).toHaveLength(2);
  });

  it("is a no-op in code mode", async () => {
    const dir = makeTempDirSync("mokun-tabular-code-");
    const file = path.join(dir, "sales.csv");
    writeFileSync(file, "a,b\n1,2\n");
    const blocked: string[] = [];
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    const state = {
      regularCalls: [
        {
          id: "t1",
          type: "function" as const,
          function: { name: "workspace_read", arguments: JSON.stringify({ path: file }) }
        }
      ],
      guard: (tc: { id: string }) => {
        blocked.push(tc.id);
        return true;
      },
      options: { loopCtx }
    } as unknown as GuardExecutionState;
    await tabularReadRedirectStep(state);
    expect(state.regularCalls).toHaveLength(1);
    expect(blocked).toHaveLength(0);
  });
});

describe("buildTabularReadRefusal", () => {
  it("redirects to run_analysis with pandas guidance", () => {
    const message = buildTabularReadRefusal("uploads/x/sales.csv").body;
    expect(message).toContain("run_analysis");
    expect(message).toContain("pandas");
    expect(message).toContain("anchor_line");
  });
});

describe("tabularReadRedirectStep — measured bulk, not file type", () => {
  it("reads a small workbook normally (the cells an edit needs stay visible)", async () => {
    const dir = makeTempDirSync("mokun-tabular-small-xlsx-");
    await writeWorkbook(path.join(dir, "umsatz.xlsx"), "Umsatz", [
      ["Monat", "Umsatz"],
      ["Jan", 1200],
      ["Feb", 1500],
      ["Mär", 1800]
    ]);
    const { state, blocked } = chatState([{ id: "read", args: { path: "umsatz.xlsx" } }], dir);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["read"]);
    expect(blocked).toHaveLength(0);
  });

  it("reads a small csv normally", async () => {
    const dir = makeTempDirSync("mokun-tabular-small-csv-");
    writeFileSync(path.join(dir, "sales.csv"), "a,b\n1,2\n");
    const { state, blocked } = chatState([{ id: "read", args: { path: "sales.csv" } }], dir);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(1);
    expect(blocked).toHaveLength(0);
  });

  it("redirects a bulk csv with its measured size and header + first lines", async () => {
    const dir = makeTempDirSync("mokun-tabular-bulk-csv-");
    writeFileSync(path.join(dir, "sales.csv"), bigCsv(3_000));
    const { state, blocked } = chatState([{ id: "read", args: { path: "sales.csv" } }], dir);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(0);
    const message = blocked[0]?.message ?? "";
    expect(message).toMatch(/~[\d,]+ tokens/);
    expect(message).toContain("run_analysis");
    expect(message).toContain("1: id,item,amount,date");
    expect(message).toContain("2: 1,item-1,7.50");
  });

  it("redirects a bulk workbook with sheet names, addressed header and first rows", async () => {
    const dir = makeTempDirSync("mokun-tabular-bulk-xlsx-");
    const rows: unknown[][] = [["id", "item", "amount", "region"]];
    for (let i = 1; i <= 1_500; i++) rows.push([i, `item-${i}`, i * 7, i % 2 ? "Nord" : "Süd"]);
    await writeWorkbook(path.join(dir, "daten.xlsx"), "Daten", rows);
    const { state, blocked } = chatState([{ id: "read", args: { path: "daten.xlsx" } }], dir);

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(0);
    const message = blocked[0]?.message ?? "";
    expect(message).toContain("Shape (header and first rows):");
    expect(message).toContain("[Sheet 1: Daten · #Daten!A1:D1501]");
    expect(message).toContain("| Row | A | B | C | D |");
    expect(message).toContain("| 1 | id | item | amount | region |");
    expect(message).toContain("| 2 | 1 | item-1 | 7 | Nord |");
    expect(message).toMatch(/more non-empty row\(s\)/);
  });

  it("scales the bulk line with the live prompt budget (same table, two windows)", async () => {
    const dir = makeTempDirSync("mokun-tabular-window-");
    const content = bigCsv(500);
    writeFileSync(path.join(dir, "mid.csv"), content);
    const tokens = countTokens(content);
    expect(tokens).toBeGreaterThan(resolveTabularBulkReadTokens(undefined));
    expect(tokens).toBeLessThan(resolveTabularBulkReadTokens(160_000));

    const small = chatState([{ id: "read", args: { path: "mid.csv" } }], dir);
    await runWithToolContextBudget(65_536, () => tabularReadRedirectStep(small.state));
    expect(small.state.regularCalls).toHaveLength(0);

    const large = chatState([{ id: "read", args: { path: "mid.csv" } }], dir);
    await runWithToolContextBudget(160_000, () => tabularReadRedirectStep(large.state));
    expect(large.state.regularCalls).toHaveLength(1);
    expect(large.blocked).toHaveLength(0);
  });

  it("fails open once the redirect budget for that path is spent", async () => {
    const dir = makeTempDirSync("mokun-tabular-failopen-");
    writeFileSync(path.join(dir, "sales.csv"), bigCsv(3_000));
    const engine = new RecoveryEngine();
    const withBudget = () => {
      const harness = chatState([{ id: "read", args: { path: "sales.csv" } }], dir);
      harness.state.options.recordRecovery = (input, limit, ceiling) =>
        engine.attempt({ ...input, scopeId: "submit-1" }, limit, ceiling);
      return harness;
    };

    const first = withBudget();
    await tabularReadRedirectStep(first.state);
    expect(first.state.regularCalls).toHaveLength(0);

    const second = withBudget();
    await tabularReadRedirectStep(second.state);
    expect(second.state.regularCalls).toHaveLength(1);
    expect(second.blocked).toHaveLength(0);
  });

  it("lets a ref window and an unmeasurable path through", async () => {
    const dir = makeTempDirSync("mokun-tabular-ref-");
    writeFileSync(path.join(dir, "sales.csv"), bigCsv(3_000));
    const { state, blocked } = chatState(
      [
        { id: "ref", args: { path: "sales.csv", ref: "A1:D40" } },
        { id: "missing", args: { path: "missing.csv" } }
      ],
      dir
    );

    await tabularReadRedirectStep(state);

    expect(state.regularCalls.map((call) => call.id)).toEqual(["ref", "missing"]);
    expect(blocked).toHaveLength(0);
  });

  it("reads a small attachment whole before it is analyzed; a bulk one still goes to run_analysis", async () => {
    const dir = makeTempDirSync("mokun-tabular-pending-small-");
    mkdirSync(path.join(dir, "uploads"), { recursive: true });
    writeFileSync(
      path.join(dir, "uploads", "konto.csv"),
      "Datum;Empfänger;Kategorie;Betrag\n02.01.2026;Stadtwerke;Energie;-85,00\n"
    );
    writeFileSync(path.join(dir, "uploads", "gross.csv"), bigCsv(3_000));
    const small = chatState([{ id: "read", args: { path: "uploads/konto.csv" } }], dir);
    small.state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/konto.csv")]);
    await tabularReadRedirectStep(small.state);
    expect(small.state.regularCalls.map((call) => call.id)).toEqual(["read"]);
    expect(small.blocked).toHaveLength(0);

    const bulk = chatState([{ id: "read", args: { path: "uploads/gross.csv" } }], dir);
    bulk.state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/gross.csv")]);
    await tabularReadRedirectStep(bulk.state);
    expect(bulk.state.regularCalls).toHaveLength(0);
    expect(bulk.blocked[0]?.message).toContain("run_analysis");
  });

  it("reads a small analyzed attachment whole", async () => {
    const dir = makeTempDirSync("mokun-tabular-attachment-");
    mkdirSync(path.join(dir, "uploads", "current"), { recursive: true });
    writeFileSync(path.join(dir, "uploads", "current", "sales.csv"), "region,total\nNord,12\n");
    const { state, blocked } = chatState(
      [{ id: "read", args: { path: "uploads/current/sales.csv" } }],
      dir
    );
    state.options.loopCtx.seedAttachmentPaths([analysisTarget("uploads/current/sales.csv")]);
    state.options.loopCtx.evidenceLedger.append({
      checkId: ATTACHMENT_DERIVED_RESULT_CHECK_ID,
      checkVersion: "1",
      subject: ["uploads/current/sales.csv"],
      outcome: "pass",
      summary: "analysis passed",
      identity: {
        subjectHashes: { "uploads/current/sales.csv": "missing" },
        checkArgsHash: attachmentAnalysisCheckArgsHash("inspect"),
        epoch: "attachment-submit"
      }
    });

    await tabularReadRedirectStep(state);

    expect(state.regularCalls).toHaveLength(1);
    expect(blocked).toHaveLength(0);
  });

  it("does not call a large PDF or slide deck tabular by size", () => {
    const dir = makeTempDirSync("mokun-tabular-pdf-");
    const pdf = path.join(dir, "report.pdf");
    writeFileSync(pdf, Buffer.alloc(600 * 1024, 0x20));
    expect(looksLikeTabularDataFile(pdf)).toBe(false);
  });

  it("derives the bulk line from the live window (default window without one)", () => {
    expect(resolveTabularBulkReadTokens(undefined)).toBe(3_932);
    expect(resolveTabularBulkReadTokens(0)).toBe(3_932);
    expect(resolveTabularBulkReadTokens(160_000)).toBe(9_600);
  });

  it("sizes the redirected preview from the same window (1,500 at the default, doubled at twice)", () => {
    expect(resolveTabularPreviewTokens(undefined)).toBe(1_500);
    expect(resolveTabularPreviewTokens(131_072)).toBe(3_000);
  });
});
