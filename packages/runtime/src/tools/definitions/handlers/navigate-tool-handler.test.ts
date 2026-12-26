import { describe, expect, it, vi } from "vitest";

import { handleNavigateTool } from "./navigate-tool-handler.js";
import {
  delegatedToolName,
  NAVIGATE_VIA_ARG,
  navigationToolMention
} from "../../tool-selectors.js";

describe("workspace_navigate frontdoor", () => {
  it("runs the legacy handler for each mode with the mode stripped and the frontdoor marked", async () => {
    const runLegacy = vi.fn(async () => '{"success":true}');
    await handleNavigateTool(
      "workspace_navigate",
      { mode: "symbol", path: "a.ts", symbol: "f" },
      runLegacy
    );
    expect(runLegacy).toHaveBeenCalledWith("workspace_read_symbol", {
      path: "a.ts",
      symbol: "f",
      [NAVIGATE_VIA_ARG]: true
    });
  });

  it("rejects a missing or unknown mode without running anything", async () => {
    const runLegacy = vi.fn(async () => "{}");
    const out = await handleNavigateTool("workspace_navigate", { mode: "grep" }, runLegacy);
    expect(out).toContain("workspace_navigate requires mode");
    expect(runLegacy).not.toHaveBeenCalled();
  });

  it("restates a delegated failure in frontdoor vocabulary", async () => {
    const out = await handleNavigateTool("workspace_navigate", { mode: "references" }, async () =>
      JSON.stringify({ success: false, error: "workspace_find_references requires `symbol`" })
    );
    expect(out).toContain("workspace_navigate mode=references requires");
    expect(out).not.toContain("workspace_find_references");
  });

  it("ignores other tools", async () => {
    await expect(handleNavigateTool("workspace_read", {}, async () => "")).resolves.toBeNull();
  });

  it("gives policies the delegated name and the model the caller's vocabulary", () => {
    expect(delegatedToolName("workspace_navigate", '{"mode":"structural"}')).toBe(
      "workspace_search_structural"
    );
    expect(delegatedToolName("workspace_navigate", "not json")).toBe("workspace_navigate");
    expect(delegatedToolName("workspace_read", '{"mode":"symbol"}')).toBe("workspace_read");
    expect(navigationToolMention("knowledge", { viaFrontdoor: true })).toBe(
      "workspace_navigate mode=knowledge"
    );
    expect(
      navigationToolMention("knowledge", { registryToolNames: ["search_project_knowledge"] })
    ).toBe("search_project_knowledge");
    expect(navigationToolMention("structural", { registryToolNames: ["workspace_navigate"] })).toBe(
      "workspace_navigate mode=structural"
    );
  });
});

describe("workspace_navigate mode=diagnostics", () => {
  it("reports the file's current diagnostics without delegating", async () => {
    const { makeTempDir } = await import("@mokun/core/test-support");
    const { writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const root = await makeTempDir("mokun-nav-diag-");
    await writeFile(path.join(root, "bad.json"), '{"a": 1,,}', "utf8");
    const runLegacy = vi.fn(async () => "{}");
    const out = JSON.parse(
      (await handleNavigateTool(
        "workspace_navigate",
        { mode: "diagnostics", path: "bad.json" },
        runLegacy,
        root
      ))!
    ) as { success: boolean; errors: number };
    expect(out.success).toBe(true);
    expect(out.errors).toBe(1);
    expect(runLegacy).not.toHaveBeenCalled();
  });

  it("refuses paths outside the workspace", async () => {
    const out = await handleNavigateTool(
      "workspace_navigate",
      { mode: "diagnostics", path: "../../etc/passwd" },
      async () => "{}",
      "/tmp/mokun-nav-root"
    );
    expect(out).toContain('"success":false');
  });
});

describe("workspace_navigate mode=type (9.3)", () => {
  it("is routed inline, policies see it as its own delegate", async () => {
    expect(delegatedToolName("workspace_navigate", '{"mode":"type"}')).toBe(
      "workspace_symbol_type"
    );
    const runLegacy = vi.fn(async () => "{}");
    const out = await handleNavigateTool("workspace_navigate", { mode: "type" }, runLegacy, "/tmp");
    expect(out).toContain("requires symbol");
    expect(runLegacy).not.toHaveBeenCalled();
  });

  it("refuses paths outside the workspace", async () => {
    const out = await handleNavigateTool(
      "workspace_navigate",
      { mode: "type", symbol: "x", path: "../../etc/passwd", line: 1 },
      async () => "{}",
      "/tmp/mokun-nav-root"
    );
    expect(out).toContain('"success":false');
  });

  it("names the offered fallback when no language server covers the file", async () => {
    const { makeTempDir } = await import("@mokun/core/test-support");
    const { writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const root = await makeTempDir("mokun-nav-type-");
    await writeFile(path.join(root, "notes.zz"), "alpha\n", "utf8");
    const out = JSON.parse(
      (await handleNavigateTool(
        "workspace_navigate",
        { mode: "type", symbol: "alpha", path: "notes.zz", line: "1" },
        async () => "{}",
        root
      ))!
    ) as { success: boolean; error: string };
    expect(out.success).toBe(false);
    expect(out.error).toContain("workspace_navigate mode=symbol");
  });
});

describe("workspace_navigate presentation", () => {
  it("labels mode=type by the symbol it looks up", async () => {
    const { formatToolLabel } =
      await import("../../../agent/presentation/formatters/tool-labels.js");
    expect(
      formatToolLabel({
        toolName: "workspace_navigate",
        args: { mode: "type", symbol: "total", path: "math.ts", line: 3 }
      })
    ).toBe("looking up what total is");
  });
});
