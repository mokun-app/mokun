import { existsSync, utimesSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT,
  MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT,
  NOISY_TOOL_RESULT_HISTORY_CHAR_LIMIT,
  RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT,
  SEARCH_CLASS_TURN_BUDGET_CHARS,
  compactToolResultForHistory,
  isSearchClassTool,
  resolveToolResultHistoryCharLimit,
  SearchClassTurnBudget
} from "./tool-result-budget.js";
import { TOOL_RESULT_ARCHIVE_DIR, cleanupArchivedToolOutputs } from "./tool-result-archive.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

describe("compactToolResultForHistory", () => {
  it("treats read_skill_file as noisy so reference dumps compact sooner", () => {
    expect(resolveToolResultHistoryCharLimit("read_skill_file")).toBe(
      NOISY_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    expect(resolveToolResultHistoryCharLimit("workspace_read")).toBe(
      HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
  });

  it("sends a truncated skill template to the byte copy, not to offset paging", () => {
    const template = `<html>${"<p>slide</p>\n".repeat(6_000)}</html>`;

    const compacted = compactToolResultForHistory("read_skill_file", template);

    expect(compacted).toContain("read_skill_file path + `to`");
    expect(compacted).not.toContain("Prefer a single targeted reference path (or offset_bytes");
  });

  it("leaves small tool results unchanged", () => {
    const content = "short output";

    expect(compactToolResultForHistory("shell_exec", content)).toBe(content);
  });

  it("replaces empty tool results with an explicit completion marker", () => {
    expect(compactToolResultForHistory("shell_exec", "")).toBe(
      "(shell_exec completed with no output)"
    );
    expect(compactToolResultForHistory("workspace_create", "   \n")).toBe(
      "(workspace_create completed with no output)"
    );
  });

  it("caps main tool results before they enter model history", () => {
    const content = "x".repeat(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT + 10_000);
    const compacted = compactToolResultForHistory("shell_exec", content);

    expect(compacted.length).toBeLessThanOrEqual(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT);
    expect(compacted).toContain("Tool result truncated for model-history budget");
    expect(compacted).toContain("Use a narrower command");
  });

  it("adds targeted guidance for workspace and MCP tools", () => {
    const workspace = compactToolResultForHistory(
      "workspace_read",
      "x".repeat(HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT + 1)
    );
    const mcp = compactToolResultForHistory(
      "mcp_workspace_search_drive_files",
      "x".repeat(HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT + 1)
    );

    // Deliberate correction: shrinking the window is the wrong move when the
    // output was byte-capped, so the guidance now says to paginate forward.
    expect(workspace).toContain("higher offset");
    expect(mcp).toContain("narrower query, selector, or file target");
  });

  it("sizes MCP results like other verbatim payloads, not like noisy shell output", () => {
    expect(resolveToolResultHistoryCharLimit("mcp_wiki_getPage")).toBe(48_000);
    expect(resolveToolResultHistoryCharLimit("web_fetch")).toBe(20_000);
  });

  it("scales tool result budgets around long-context local models", () => {
    expect(resolveToolResultHistoryCharLimit("workspace_read")).toBe(48_000);
    expect(resolveToolResultHistoryCharLimit("workspace_quality_scan")).toBe(48_000);
    expect(resolveToolResultHistoryCharLimit("workspace_verify_project")).toBe(48_000);
    expect(resolveToolResultHistoryCharLimit("create_artifact")).toBe(32_000);
    expect(resolveToolResultHistoryCharLimit("shell_exec")).toBe(20_000);
    expect(
      resolveToolResultHistoryCharLimit("workspace_read", {
        contextBudgetTokens: 240_000
      })
    ).toBe(Math.round(48_000 * 1.5));
    expect(
      resolveToolResultHistoryCharLimit("create_artifact", { contextBudgetTokens: 240_000 })
    ).toBe(Math.round(32_000 * 1.5));
    expect(
      resolveToolResultHistoryCharLimit("shell_exec", {
        contextBudgetTokens: 240_000
      })
    ).toBe(Math.round(20_000 * Math.min(1.5, 240_000 / 65_536)));
  });

  it("scales down for small local context budgets (L19)", () => {
    const small = resolveToolResultHistoryCharLimit("create_artifact", {
      contextBudgetTokens: 8_000
    });
    expect(small).toBeLessThan(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT * 0.5);
    expect(small).toBeGreaterThanOrEqual(Math.round(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT * 0.15));
  });

  it("keeps artifact head even when the archive hint is long (L19)", async () => {
    const workspaceRoot = await makeTempDir("mokun-tool-output-head-");
    const content = `KEEP_ME_HEAD\n${"x".repeat(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT + 20_000)}`;
    const compacted = compactToolResultForHistory("shell_exec", content, {
      workspaceRoot,
      contextBudgetTokens: 8_000
    });
    expect(compacted).toContain("KEEP_ME_HEAD");
    expect(compacted).toContain("Tool result truncated");
    expect(compacted.length).toBeLessThanOrEqual(
      resolveToolResultHistoryCharLimit("shell_exec", { contextBudgetTokens: 8_000 }) + 64
    );
  });

  it("archives the full output inside the workspace when truncating", async () => {
    const workspaceRoot = await makeTempDir("mokun-tool-output-");
    const content = `first line\n${"x".repeat(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT + 10_000)}\nlast line`;

    const compacted = compactToolResultForHistory("shell_exec", content, {
      workspaceRoot
    });

    expect(compacted.length).toBeLessThanOrEqual(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT);
    expect(compacted).toContain("Full output archived at .mokun/tool-output/");
    const archivePath = compacted.match(/Full output archived at ([^ ]+)/)?.[1];
    expect(archivePath).toBeTruthy();
    expect(archivePath).toContain(TOOL_RESULT_ARCHIVE_DIR);
    const archived = await readFile(path.join(workspaceRoot, archivePath!), "utf8");
    expect(archived).toBe(content);
  });

  it("points a result with long lines at run_analysis, since workspace_read clips them", async () => {
    const workspaceRoot = await makeTempDir("mokun-tool-output-long-");
    const body = JSON.stringify({ pages: [{ title: "Notes", body: "lorem ".repeat(12_000) }] });

    const compacted = compactToolResultForHistory("mcp_wiki_getPage", body, { workspaceRoot });

    const archivePath = compacted.match(/Full output archived at ([^ ]+)/)?.[1];
    expect(archivePath).toBeTruthy();
    expect(compacted).toContain(`run_analysis file="${archivePath}"`);
    expect(compacted).not.toContain("workspace_read with that path");
    expect(await readFile(path.join(workspaceRoot, archivePath!), "utf8")).toBe(body);
  });

  it("points a many-short-lines result at workspace_read with a line offset", async () => {
    const workspaceRoot = await makeTempDir("mokun-tool-output-lines-");
    const content = Array.from({ length: 4_000 }, (_, i) => `row ${i} ${"y".repeat(40)}`).join(
      "\n"
    );

    const compacted = compactToolResultForHistory("mcp_wiki_listPages", content, { workspaceRoot });

    expect(compacted).toContain("workspace_read with that path and a 1-based line offset/limit");
    expect(compacted).toMatch(/Full output archived at \.mokun\/tool-output\/[^ ]+ \(/);
  });

  it("routes large browser/MCP scrapes to run_analysis(file, output_file) instead of pasting", async () => {
    const workspaceRoot = await makeTempDir("mokun-tool-output-");
    const records = JSON.stringify(
      Array.from({ length: 200 }, (_, i) => ({ url: `https://x/p/${i}`, textContent: "51 2 6" }))
    );
    const content = `${records}\n${"y".repeat(HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT + 5_000)}`;

    const compacted = compactToolResultForHistory(
      "mcp_playwright_browser_run_code_unsafe",
      content,
      { workspaceRoot }
    );

    expect(compacted).toContain("run_analysis");
    expect(compacted).toContain("output_file");
    expect(compacted).toContain("Do NOT paste this data into workspace_create");
    const archivePath = compacted.match(/file="([^"]+)"/)?.[1];
    expect(archivePath).toContain(TOOL_RESULT_ARCHIVE_DIR);
  });

  it("uses the tighter RETRIEVAL budget for recall_memories and search_project_knowledge", () => {
    expect(resolveToolResultHistoryCharLimit("recall_memories")).toBe(
      RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    expect(resolveToolResultHistoryCharLimit("search_project_knowledge")).toBe(
      RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    // Confirm they are no longer HIGH_SIGNAL (48k) — the old budget dumped
    // 20+ ATLASNETZ novels for a wiki question (Confluence session 2026-08-19).
    expect(RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT).toBeLessThan(
      HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
  });

  it("adds targeted guidance for oversized recall_memories results", () => {
    const compacted = compactToolResultForHistory(
      "recall_memories",
      "x".repeat(RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT + 1)
    );
    expect(compacted).toContain("Narrow the query");
  });

  it("does not add the run_analysis transform hint to ordinary shell logs", () => {
    const compacted = compactToolResultForHistory(
      "shell_exec",
      "x".repeat(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT + 5_000)
    );
    expect(compacted).not.toContain("REFORMAT or TRANSFORM");
  });

  it("keeps high-signal error lines from the tail of long logs", () => {
    const hiddenFailure = [
      "src/app.ts(42,7): error TS2322: Type 'string' is not assignable to type 'number'.",
      "npm ERR! code ELIFECYCLE",
      "command failed with exit code 1"
    ].join("\n");
    const content = [
      "build started",
      "x".repeat(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT + 10_000),
      hiddenFailure
    ].join("\n");

    const compacted = compactToolResultForHistory("shell_wait", content);

    expect(compacted.length).toBeLessThanOrEqual(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT);
    expect(compacted).toContain("High-signal output summary");
    expect(compacted).toContain("error TS2322");
    expect(compacted).toContain("npm ERR! code ELIFECYCLE");
    expect(compacted).toContain("exit code 1");
  });
});

describe("SearchClassTurnBudget", () => {
  it("tracks web_search and recall_memories as search-class tools", () => {
    expect(isSearchClassTool("web_search")).toBe(true);
    expect(isSearchClassTool("recall_memories")).toBe(true);
    expect(isSearchClassTool("web_collect")).toBe(true);
    expect(isSearchClassTool("web_scrape")).toBe(true);
    expect(isSearchClassTool("search_project_knowledge")).toBe(true);
    expect(isSearchClassTool("shell_exec")).toBe(false);
    expect(isSearchClassTool("workspace_read")).toBe(false);
  });

  it("shrinks later search-class calls when the turn budget is partially consumed", () => {
    const budget = new SearchClassTurnBudget();
    const cat = NOISY_TOOL_RESULT_HISTORY_CHAR_LIMIT;
    // First call gets up to the per-turn budget.
    const first = budget.claimBudget("web_search", cat);
    expect(first).toBeLessThanOrEqual(SEARCH_CLASS_TURN_BUDGET_CHARS);
    // Simulate consuming most of the budget.
    budget.recordUsed("web_search", first);
    // Second call gets only the remainder.
    const second = budget.claimBudget("web_search", cat);
    expect(second).toBeLessThan(first);
    expect(first + second).toBeLessThanOrEqual(SEARCH_CLASS_TURN_BUDGET_CHARS);
  });

  it("does not limit non-search-class tools", () => {
    const budget = new SearchClassTurnBudget();
    // Consume the entire search budget.
    budget.recordUsed("web_search", SEARCH_CLASS_TURN_BUDGET_CHARS);
    // A non-search tool still gets its full category limit.
    const limit = budget.claimBudget("workspace_read", HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT);
    expect(limit).toBe(HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT);
  });

  it("respects the overrideCharLimit in compactToolResultForHistory", () => {
    const content = "x".repeat(15_000);
    // Default NOISY limit for web_search is 20k — content fits.
    const unCapped = compactToolResultForHistory("web_search", content);
    expect(unCapped).toBe(content);
    // With an override of 5k, it gets truncated.
    const capped = compactToolResultForHistory("web_search", content, {
      overrideCharLimit: 5_000
    });
    expect(capped.length).toBeLessThanOrEqual(5_000);
    expect(capped).toContain("Tool result truncated");
  });
});

describe("chat research/retrieval tools share the web and retrieval budgets", () => {
  it("caps deep_research like the web tools and search_docs like knowledge search", () => {
    expect(isSearchClassTool("deep_research")).toBe(true);
    expect(isSearchClassTool("search_docs")).toBe(true);
    expect(resolveToolResultHistoryCharLimit("deep_research")).toBe(
      resolveToolResultHistoryCharLimit("web_fetch")
    );
    expect(resolveToolResultHistoryCharLimit("search_docs")).toBe(
      resolveToolResultHistoryCharLimit("search_project_knowledge")
    );
  });
});

describe("shell results keep their verdict", () => {
  it("keeps head and tail of a long shell result in history", () => {
    const content = `$ npm test\n${"PASS line\n".repeat(20_000)}Tests: 3 failed, 120 passed`;
    const compacted = compactToolResultForHistory("shell_exec", content);
    expect(compacted.startsWith("$ npm test")).toBe(true);
    expect(compacted).toContain("Tests: 3 failed, 120 passed");
    expect(compacted).toContain("middle omitted");
  });
});

describe("frontdoor results are sized as the handler they delegate to", () => {
  const nav = (mode: string) => ({ toolArgs: JSON.stringify({ mode, query: "x" }) });

  it("sizes each workspace_navigate mode like its legacy tool", () => {
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("references"))).toBe(
      resolveToolResultHistoryCharLimit("workspace_find_references")
    );
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("structural"))).toBe(
      HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("symbol"))).toBe(
      resolveToolResultHistoryCharLimit("workspace_read_symbol")
    );
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("symbol"))).toBe(
      MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("knowledge"))).toBe(
      RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
    expect(resolveToolResultHistoryCharLimit("workspace_navigate", nav("diagnostics"))).toBe(
      RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT
    );
  });

  it("joins the per-turn search budget only in knowledge mode", () => {
    expect(isSearchClassTool("workspace_navigate", { mode: "knowledge" })).toBe(true);
    expect(isSearchClassTool("workspace_navigate", { mode: "references" })).toBe(false);
    const budget = new SearchClassTurnBudget();
    budget.recordUsed("workspace_navigate", 1_000, { mode: "knowledge" });
    budget.recordUsed("workspace_navigate", 1_000, { mode: "symbol" });
    expect(budget.remaining).toBe(SEARCH_CLASS_TURN_BUDGET_CHARS - 1_000);
  });

  it("keeps the frontdoor name in model-facing truncation copy", () => {
    const content = "src/a.ts:1: ref\n".repeat(10_000);
    const compacted = compactToolResultForHistory("workspace_navigate", content, nav("references"));
    expect(compacted).toContain("workspace_navigate returned");
    expect(compacted).not.toContain("workspace_find_references");
  });
});

describe("truncation copy names the kept shape", () => {
  it("says head and tail for shell results and first for others", () => {
    const content = "line\n".repeat(20_000);
    expect(compactToolResultForHistory("shell_exec", content)).toContain("keeping head and tail");
    const read = compactToolResultForHistory("workspace_read", content);
    expect(read).toContain("keeping first");
    expect(read).not.toContain("head and tail");
  });
});

describe("cleanupArchivedToolOutputs throttle", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  function writeAged(dir: string, name: string, ageDays: number): string {
    const file = path.join(dir, name);
    writeFileSync(file, "x");
    const at = new Date(Date.now() - ageDays * DAY_MS);
    utimesSync(file, at, at);
    return file;
  }

  it("removes expired archives, then skips the directory until the interval passed", () => {
    const dir = makeTempDirSync("mokun-archive-cleanup-");
    const first = writeAged(dir, "old-1.txt", 8);
    const fresh = writeAged(dir, "fresh.txt", 1);
    const start = Date.now();

    cleanupArchivedToolOutputs(dir, start);
    expect(existsSync(first)).toBe(false);
    expect(existsSync(fresh)).toBe(true);

    const second = writeAged(dir, "old-2.txt", 9);
    cleanupArchivedToolOutputs(dir, start + 60_000);
    expect(existsSync(second)).toBe(true);

    cleanupArchivedToolOutputs(dir, start + 61 * 60_000);
    expect(existsSync(second)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });
});
