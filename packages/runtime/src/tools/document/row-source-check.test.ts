import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildWorkspaceGrants } from "../definitions/handlers/sandbox-roots.js";
import type { AnalysisTable } from "../run-analysis/run-analysis-tables.js";
import { buildMinimalPdf } from "./fixtures/minimal-pdf.js";
import { runWithObservedToolResults } from "../../utils/tool-call-context.js";
import { checkRowSources, formatRowSourceCheck } from "./row-source-check.js";

function pdf(pages: string[][]): Buffer {
  return buildMinimalPdf(
    pages.map((lines) => ({
      texts: lines.map((text, row) => ({ x: 72, y: 750 - row * 15, size: 10, text }))
    }))
  );
}

function table(columns: string[], rows: AnalysisTable["rows"]): AnalysisTable {
  return { name: "daten", file: "daten.csv", columns, rows, refs: rows.map(() => "daten.csv") };
}

describe("checkRowSources", () => {
  it("backs rows whose figures appear in the cited page and names the ones that do not", async () => {
    const folder = await makeTempDir("mokun-row-sources-");
    await writeFile(
      path.join(folder, "angebot_1.pdf"),
      pdf([
        ["Jira Enterprise (cloud) 1600 user(S)", "Summe: 539.330,00 USD"],
        ["Confluence Enterprise 274.130,00 USD"]
      ])
    );
    const ctx = {
      workspaceRoot: await makeTempDir("mokun-row-sources-ws-"),
      grants: buildWorkspaceGrants({ workingFolder: folder })
    };
    const check = await checkRowSources(
      table(
        ["Produkt", "Site", "User", "Kosten", "Kosten/User/Monat", "Quelle"],
        [
          // Derived per-user price is not in the PDF; the row is still backed by its cost.
          ["Jira Enterprise", "team.atlassian.net", 1600, 539330, 9.36, "angebot_1.pdf#p=1"],
          ["Confluence Enterprise", "team.atlassian.net", 1000, 274130, 7.61, "angebot_1.pdf#p=2"],
          // Cited on the wrong page: page 1 has neither figure.
          ["Confluence Enterprise", "team.atlassian.net", 1000, 274130, 7.61, "angebot_1.pdf#p=1"],
          // Re-typed with a wrong figure: nothing matches.
          ["JSM", "team.atlassian.net", 50, 12345, 24.95, "angebot_1.pdf"],
          ["Mail-Angebot", "team.atlassian.net", 50, 999, 1.5, "fehlt.pdf"]
        ]
      ),
      ctx
    );
    expect(check).not.toBeNull();
    // The host-name column has the shape of a file ref but names no readable file.
    expect(check!.column).toBe("Quelle");
    expect(check!.checked).toBe(4);
    expect(check!.backed).toBe(2);
    expect(check!.unbacked.map((entry) => entry.row)).toEqual([3, 4]);
    expect(check!.unbacked[1]).toMatchObject({
      source: "angebot_1.pdf",
      figures: ["50", "12345", "24.95"]
    });
    expect(check!.unresolved).toEqual(["fehlt.pdf"]);
    const line = formatRowSourceCheck(check!);
    expect(line).toContain('2/4 rows: a figure appears in the source cited in "Quelle"');
    expect(line).toContain("row(s) 3 (angebot_1.pdf#p=1");
  });

  it("checks rows citing a URL or a connector id against what this chat's tools returned for it", async () => {
    const ctx = { workspaceRoot: await makeTempDir("mokun-row-sources-web-"), grants: [] };
    const observed = [
      // A page fetched by URL: the whole result is that source.
      {
        toolName: "web_fetch",
        args: '{"url":"https://vendor.example/pricing"}',
        content: "Enterprise: 9.360,00 EUR pro Jahr"
      },
      // A connector list result: only the passage around each id belongs to it.
      {
        toolName: "mcp_mail_list_messages",
        args: '{"folder":"Inbox"}',
        content:
          JSON.stringify([
            { id: "AAMk1x", subject: "Angebot Lizenzen", body: "Gesamt 12.480,00 EUR" },
            { id: "AAMk2y", subject: "Rechnung", body: "Betrag 777,00 EUR" }
          ]) +
          " ".repeat(4000) +
          "Später: 55.555 EUR"
      }
    ];
    const check = await runWithObservedToolResults(
      () => observed,
      () =>
        checkRowSources(
          table(
            ["Quelle", "Datum", "Kosten"],
            [
              ["https://vendor.example/pricing", "2025-02-01", 9360],
              ["AAMk1x", "2025-03-01", 12480],
              ["AAMk2y", "2025-03-02", 777],
              // Re-typed: the mail says 777, not 55.555 (that figure is in another passage).
              ["AAMk2y", "2025-03-03", 55555],
              ["AAMk9z", "2025-03-04", 100]
            ]
          ),
          ctx
        )
    );
    expect(check).toMatchObject({
      column: "Quelle",
      checked: 4,
      backed: 3,
      unresolved: ["AAMk9z"]
    });
    expect(check!.unbacked).toEqual([{ row: 4, source: "AAMk2y", figures: ["55555"] }]);
  });

  it("does not take a column of host names or dates for the source column", async () => {
    const ctx = { workspaceRoot: await makeTempDir("mokun-row-sources-hosts-"), grants: [] };
    const observed = [
      {
        toolName: "workspace_read",
        args: '{"path":"a.pdf"}',
        content: "team.atlassian.net 1200 2025-01-01"
      }
    ];
    const check = await runWithObservedToolResults(
      () => observed,
      () =>
        checkRowSources(
          table(["Site", "Datum", "Kosten"], [["team.atlassian.net", "2025-01-01", 1200]]),
          ctx
        )
    );
    expect(check).toBeNull();
  });

  it("stays out of tables without a column of readable file refs", async () => {
    const ctx = { workspaceRoot: await makeTempDir("mokun-row-sources-none-"), grants: [] };
    expect(await checkRowSources(table(["Monat", "Umsatz"], [["Jan", 1200]]), ctx)).toBeNull();
    expect(
      await checkRowSources(
        table(
          ["Site", "Kosten"],
          [
            ["team.atlassian.net", 1200],
            ["ops.atlassian.net", 900]
          ]
        ),
        ctx
      )
    ).toBeNull();
  });
});
