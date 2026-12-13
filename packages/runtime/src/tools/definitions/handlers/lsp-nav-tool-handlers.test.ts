import { describe, expect, it } from "vitest";

import { handleLspNavigationTool } from "./lsp-nav-tool-handlers.js";

const deps = { workspaceRoot: "/tmp/mokun-lsp-nav-test" };

describe("handleLspNavigationTool", () => {
  it("ignores tools it does not own", async () => {
    expect(await handleLspNavigationTool("workspace_read", {}, deps)).toBeNull();
  });

  it("rejects a call without a symbol", async () => {
    const raw = await handleLspNavigationTool("workspace_find_references", {}, deps);
    const parsed = JSON.parse(raw!) as { success: boolean; error: string };
    expect(parsed.success).toBe(false);
    expect(parsed.error).toContain("symbol");
  });

  it("accepts the synonyms local models reach for", async () => {
    const raw = await handleLspNavigationTool(
      "workspace_find_references",
      { name: "someSymbol" },
      deps
    );
    const parsed = JSON.parse(raw!) as { success: boolean; symbol?: string };
    // No server in a temp dir, so this fails — but on the LSP path, not on
    // argument parsing, which is what the synonym support has to prove.
    expect(parsed.success).toBe(false);
    expect(parsed.symbol).toBe("someSymbol");
  });

  it("names the fallback instead of implying the symbol has no callers", async () => {
    const raw = await handleLspNavigationTool(
      "workspace_find_references",
      { symbol: "someSymbol" },
      deps
    );
    const parsed = JSON.parse(raw!) as {
      success: boolean;
      error: string;
      fallback: string;
    };
    expect(parsed.success).toBe(false);
    expect(parsed.fallback).toContain("workspace_search");
    expect(parsed.fallback).toContain("no references exist");
  });
});
