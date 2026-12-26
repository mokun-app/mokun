/**
 * Phase 3 discovery over the Phase 0 corpus in a chat working folder:
 * workspace_search sees inside documents (hits carry refs, numbers match any
 * spelling, max_matches is a total), business folders keep build/, listings
 * carry metadata/sort/filter/paging, glob takes a path.
 */
import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";
import { splitDualChannelTrailer } from "../../agent/airlock/dual-channel.js";
import { countSearchMatchLines } from "../../agent/presentation/result-evidence.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { capTotalMatches, isRgMatchLine } from "../ripgrep-output.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import { numericCandidates } from "../workspace/workspace-document-search.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "./handlers/builtin-tool-executor.js";
import { buildWorkspaceGrants } from "../sandbox-roots.js";

let corpus: CoworkCorpus;
let d: BuiltinToolExecutorDeps;

beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-discovery-folder-"), {
    fillers: 30
  });
  d = {
    workspaceRoot: makeTempDirSync("mokun-discovery-ws-"),
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    chatDeliverableScope: { sessionId: "sess1" },
    grants: buildWorkspaceGrants({ workingFolder: corpus.root })
  };
}, 120_000);

async function run(name: string, args: unknown): Promise<string> {
  const call = {
    id: "c1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  } as ProviderToolCall;
  return (await executeBuiltinTool(d, call)).split("\n\n__MOKUN_")[0]!;
}

function body(output: string): string {
  // Strip the dual-channel GUI trailer.
  return output.split("\n<!--")[0]!.split("\n[[mokun")[0]!;
}

describe("workspace_search over folders and documents", () => {
  it("finds a term in text files (build/ kept) and inside documents, with refs", async () => {
    const out = body(await run("workspace_search", { query: "Lizenzkosten" }));
    expect(out).toMatch(/build\/Protokoll\.md:3:/);
    expect(out).toContain("Document matches (");
    expect(out).toContain(
      "Lizenzen.xlsx#Kosten!A5:F5  Posten: Lizenzkosten · 2024: 12,500.00 € · 2025: 13,800.00 €"
    );
    expect(out).toMatch(/Vertrag\.docx#section=1 {2}Die jährlichen Lizenzkosten/);
    expect(out).toMatch(/Deck\.pptx#slide=1 {2}Lizenzkosten steigen/);
    expect(countSearchMatchLines(out)).toBeGreaterThanOrEqual(4);
  });

  it("never shows a document's raw bytes as a text hit, even when the model includes *.pdf", async () => {
    // Live eval 2026-10-01: uncompressed PDF content streams (`BT /F1 10 Tf … Tj ET`) came back as text matches.
    for (const args of [{ query: "Lizenzen" }, { query: "Lizenzen", include: ["*.pdf"] }]) {
      const out = body(await run("workspace_search", args));
      expect(out).not.toMatch(/Tj ET|\/F1 \d+ Tf/);
      expect(out).not.toMatch(/^\.?\/?Bericht\.pdf[:-]\d+[:-]/m);
      expect(out).toContain("Bericht.pdf#p=1");
    }
  });

  it("points an empty exact-word search in the folder to the index search, only when it exists", async () => {
    const withIndex = {
      ...d,
      projectKnowledgeIndex: {} as NonNullable<BuiltinToolExecutorDeps["projectKnowledgeIndex"]>
    };
    const call = (query: string) =>
      ({
        id: "c2",
        type: "function",
        function: { name: "workspace_search", arguments: JSON.stringify({ query }) }
      }) as ProviderToolCall;
    const emptyRaw = await executeBuiltinTool(withIndex, call("Cloud-Migration Budget"));
    const empty = body(emptyRaw.split("\n\n__MOKUN_")[0]!);
    expect(empty).toContain("(no matches)");
    expect(empty).toContain("search_project_knowledge");
    // The note is guidance, not a hit: the GUI line once read "2 hits" here.
    expect(emptyRaw).toContain("Search no matches");
    expect(emptyRaw).not.toMatch(/\*\*Search\*\* \d+ hit/);
    expect(splitDualChannelTrailer(emptyRaw.split("\n\n__MOKUN_")[0]!).channel).toMatchObject({
      displaySummary: 'Search no matches for "Cloud-Migration Budget"',
      displayPhrase: {
        key: "result.search.summary",
        args: {
          hint: { key: "result.search.no_matches" },
          query: "Cloud-Migration Budget"
        }
      }
    });
    const hit = body(
      (await executeBuiltinTool(withIndex, call("Lizenzkosten"))).split("\n\n__MOKUN_")[0]!
    );
    expect(hit).not.toContain("search_project_knowledge");
    expect(body(await run("workspace_search", { query: "Cloud-Migration Budget" }))).not.toContain(
      "search_project_knowledge"
    );
  });

  it("answers a document read with the wrong folder by suggesting the file inside the working folder", async () => {
    // Live eval 2026-10-01: `Rechnung-001.pdf` (it lives in Rechnungen/) came back as a raw ENOENT realpath error.
    const folder = makeTempDirSync("mokun-discovery-notfound-");
    const { mkdirSync, copyFileSync } = await import("node:fs");
    mkdirSync(path.join(folder, "Rechnungen"));
    copyFileSync(corpus.files.pdf, path.join(folder, "Rechnungen", "Rechnung-001.pdf"));
    const deps = { ...d, grants: buildWorkspaceGrants({ workingFolder: folder }) };
    const call = {
      id: "c3",
      type: "function",
      function: { name: "workspace_read", arguments: JSON.stringify({ path: "Rechnung-001.pdf" }) }
    } as ProviderToolCall;
    const out = await executeBuiltinTool(deps, call);
    expect(out).not.toContain("ENOENT");
    expect(out).toContain("Rechnungen/Rechnung-001.pdf");
  });

  it("matches numbers across spellings (raw values and display cells)", async () => {
    const out = body(await run("workspace_search", { query: "13800" }));
    expect(out).toContain("Lizenzen.xlsx#Kosten!A5:F5");
    expect(out).toMatch(
      /Bericht\.pdf#p=1 {2}Lizenzen · 12\.500 · 13\.800 \(table=1\)|Bericht\.pdf#p=1 {2}.*13\.800/
    );
    expect(out).toMatch(/Deck\.pptx#slide=3 {2}.*13800/);
  });

  it("max_matches is a total, not per file", async () => {
    const out = body(await run("workspace_search", { query: "Notiz", max_matches: 5 }));
    const matchLines = out.split("\n").filter((line) => /^\S+:\d+:/.test(line));
    expect(matchLines.length).toBe(5);
    expect(out).toContain("stopped at 5 matches in total");
  });
});

describe("workspace_ls / workspace_glob metadata", () => {
  it("lists with size, mtime and kind; sorts and filters; pages", async () => {
    utimesSync(corpus.files.docx, new Date("2030-01-01"), new Date("2030-01-01"));
    const listing = JSON.parse(await run("workspace_ls", { details: true, sort: "mtime" })) as {
      result: { entries: Array<{ name: string; kind: string; size?: number; modified: string }> };
    };
    expect(listing.result.entries[0]!.name).toBe("Vertrag.docx");
    expect(listing.result.entries[0]!.kind).toBe("word");
    expect(listing.result.entries[0]!.size).toBeGreaterThan(1000);
    const onlySheets = JSON.parse(await run("workspace_ls", { kind: "spreadsheet" })) as {
      result: { entries: Array<{ name: string }> };
    };
    expect(onlySheets.result.entries.map((e) => e.name).sort()).toEqual([
      "Buchungen.csv",
      "Lizenzen.xlsx"
    ]);
    const page = JSON.parse(
      await run("workspace_glob", { pattern: "*.txt", path: "archiv", limit: 10, sort: "name" })
    ) as {
      result: {
        entries: Array<{ path: string }>;
        totalEntries: number;
        truncated: boolean;
        nextOffset: number;
      };
    };
    expect(page.result.totalEntries).toBe(30);
    expect(page.result.entries[0]!.path).toBe("archiv/notiz-001.txt");
    expect(page.result.nextOffset).toBe(10);
  });

  it("says when a plain glob was cut at max_matches", async () => {
    const out = body(
      await run("workspace_glob", { pattern: "*.txt", path: "archiv", max_matches: 5 })
    );
    expect(out.split("\n").filter((line) => line.endsWith(".txt"))).toHaveLength(5);
    expect(out).toContain("[showing the first 5 of 30 files by name");
  });

  it("keeps the plain listing byte-identical when no option is used", async () => {
    const plain = JSON.parse(await run("workspace_ls", {})) as {
      result: { entries: Array<Record<string, unknown>> };
    };
    expect(Object.keys(plain.result.entries[0]!)).toEqual(["name", "path"]);
  });
});

describe("helpers", () => {
  it("parses numeric query spellings", () => {
    expect(numericCandidates("13.800").sort()).toEqual([13.8, 13800]);
    expect(numericCandidates("13,800.00 €")).toContain(13800);
    expect(numericCandidates("Lizenz")).toEqual([]);
  });

  it("caps rg content output in total and keeps context of kept matches", () => {
    const output = [
      "a.txt\u00001:x",
      "a.txt\u00002-ctx",
      "--",
      "b.txt\u00004:y",
      "b.txt\u00005-ctx",
      "--",
      "c.txt\u00009:z"
    ].join("\n");
    expect(capTotalMatches(output, 2)).toEqual({
      text: "a.txt\u00001:x\na.txt\u00002-ctx\n--\nb.txt\u00004:y",
      capped: true
    });
  });

  it("tells a hyphenated file name from the context marker", () => {
    expect(isRgMatchLine("notes-2024-01-15.md\u000012:foo")).toBe(true);
    expect(isRgMatchLine("notes-2024-01-15.md\u000011-bar 10:12:30")).toBe(false);
    expect(isRgMatchLine("12:no file name for a single-file scope")).toBe(true);
    expect(isRgMatchLine("--")).toBe(false);
  });

  it("writes nothing into the folder while searching", async () => {
    writeFileSync(path.join(corpus.root, "probe.txt"), "Lizenzkosten");
    const out = body(
      await run("workspace_search", { query: "Lizenzkosten", output_mode: "files" })
    );
    expect(out).toContain("probe.txt");
  });
});
