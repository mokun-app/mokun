import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { WorkspaceRead } from "./workspace/workspace-read.js";
import { extractIndentationBlockRange } from "./workspace-read/extractors.js";
import {
  extractHtmlElementIds,
  extractJsCreatedDomIds,
  findDualDomIdOwnership
} from "./workspace/workspace-integration-source.js";
import { workspaceIntegrationCheck } from "./workspace/workspace-integration-check.js";
import { formatToolResult } from "../agent/presentation/formatters/tool-results.js";
import { buildBehavioralRecipe } from "./browser-verify/behavioral-verify-recipes.js";
import { tryAdvanceSliceFromEvidence } from "../agent/orchestrator/slice-advance.js";
import type { SlicePlanState } from "../agent/workplan/slice-orchestrator.js";
import { EvidenceLedger } from "../agent/evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "../agent/evidence/verification-evidence.js";
import { emptyWorkplan, saveWorkplan, upsertWorkplanEpoch } from "../agent/workplan/store.js";
import { epochWithSliceState } from "../agent/workplan/slice-view.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("workspace_read indentation seeks absolute lines", () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempDir("mokun-read-seek-");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("extracts a block past line 300 via absolute anchor_line", async () => {
    const lines = Array.from({ length: 400 }, (_, i) => {
      if (i === 379) return "function buildUI() {";
      if (i === 380) return "  return 1;";
      if (i === 381) return "}";
      return `// line ${i + 1}`;
    });
    await writeFile(path.join(root, "main.js"), lines.join("\n"), "utf8");
    const reader = new WorkspaceRead(root);
    const result = await reader.execute("main.js", {
      mode: "indentation",
      indentation: { anchorLine: 380 },
      includeAnchors: false,
      limit: 300
    });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected success");
    const text = "content" in result ? result.content : "";
    expect(text).toContain("function buildUI()");
    expect(text).not.toMatch(/^1: \/\/ line 1/m);
  });

  it("extractIndentationBlockRange reports absolute startLine", () => {
    const src = ["a", "function foo() {", "  return 1;", "}", "b"].join("\n");
    const block = extractIndentationBlockRange(src, 2, { anchorLine: 2 });
    expect(block.content).toContain("function foo()");
    expect(block.startLine).toBe(2);
  });
});

describe("dual DOM ownership", () => {
  it("flags ids owned by both HTML and JS creators", () => {
    const htmlIds = extractHtmlElementIds(`<div id="controls"><input id="speed-slider"></div>`);
    const jsIds = extractJsCreatedDomIds(`
      const el = document.createElement('div');
      el.innerHTML = '<input id="speed-slider">';
    `);
    expect(findDualDomIdOwnership(htmlIds, jsIds)).toEqual(["speed-slider"]);
  });

  it("integration check reports dual DOM ownership as an error", async () => {
    const root = await makeTempDir("mokun-dual-dom-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(
      path.join(root, "index.html"),
      `<!doctype html><html><body>
        <div id="controls"><button id="btn-reset">Reset</button></div>
        <script src="js/main.js"></script>
      </body></html>`,
      "utf8"
    );
    await writeFile(
      path.join(root, "js/main.js"),
      `document.getElementById('controls').innerHTML += '<button id="btn-reset">Reset</button>';`,
      "utf8"
    );
    try {
      const raw = await workspaceIntegrationCheck(root, {
        paths: ["index.html", "js/main.js"]
      });
      const result = JSON.parse(raw) as {
        success: boolean;
        findings: Array<{ message: string }>;
      };
      expect(result.success).toBe(false);
      expect(
        result.findings.some(
          (f) => f.message.includes("Dual DOM ownership") && f.message.includes("btn-reset")
        )
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("formatWebSmokeResult", () => {
  it("keeps failing check output in the UI summary", () => {
    const raw = JSON.stringify({
      success: false,
      summary: "Web smoke failed: node-syntax.",
      checks: [
        { check: "integration", success: true, output: "ok" },
        {
          check: "node-syntax",
          success: false,
          output: "js/main.js: Unexpected token"
        }
      ]
    });
    const formatted = formatToolResult({
      toolName: "workspace_web_smoke",
      rawOutput: raw
    });
    expect(formatted).toContain("node-syntax");
    expect(formatted).toContain("Unexpected token");
  });
});

describe("thin structural behavioral recipes", () => {
  it("keeps DOM interactive recipes free of canvas pixel asserts", () => {
    const recipe = buildBehavioralRecipe("dom_interactive", { includePrimaryClick: true });
    expect(recipe.evaluate.map((e) => e.label)).toContain("visible text");
    expect(recipe.evaluate.map((e) => e.label)).not.toContain("canvas has drawn content");
    expect(recipe.postClickEvaluate?.map((e) => e.label)).toContain(
      "page still rendered after interaction"
    );
  });

  it("uses static_page for pages without primary controls", () => {
    const recipe = buildBehavioralRecipe("static_page");
    expect(recipe.clicks).toEqual([]);
    expect(recipe.evaluate.map((e) => e.label)).toContain("visible text");
  });
});

describe("tryAdvanceSliceFromEvidence", () => {
  it("advances a slice after its smoke+integration evidence and nudges without naming a stack", async () => {
    const root = await makeTempDir("mokun-slice-adv-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "<html></html>");
    await writeFile(path.join(root, "js-main-stub.js"), "1");
    const state: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "js/main.js"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_integration_check", "workspace_web_smoke"]
        },
        {
          id: "modular-core",
          title: "Modular core",
          allowedPatterns: ["js/**"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_web_smoke"]
        }
      ]
    };
    let workplan = emptyWorkplan();
    const baseEpoch = {
      id: "epoch-test",
      goal: "build",
      openedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "active" as const,
      steps: [],
      layout: [],
      conventions: []
    };
    workplan = upsertWorkplanEpoch(workplan, epochWithSliceState(baseEpoch, state));
    workplan = { ...workplan, activeEpochId: "epoch-test" };
    await saveWorkplan({ workspaceRoot: root, sessionId: "" }, workplan);

    const ledger = new EvidenceLedger();
    const subjects = ["index.html", "js/main.js"];
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects,
      results: [
        {
          name: "workspace_integration_check",
          content: JSON.stringify({ success: true, findings: [] })
        },
        {
          name: "workspace_web_smoke",
          content: JSON.stringify({ success: true, summary: "ok", checks: [] })
        }
      ]
    });

    try {
      const advance = await tryAdvanceSliceFromEvidence({
        slicePlanState: state,
        ledger,
        workspaceRoot: root,
        workplanScope: { workspaceRoot: root, sessionId: "" },
        changedFiles: subjects,
        triggerToolName: "workspace_web_smoke",
        triggerContent: JSON.stringify({ success: true, summary: "ok", checks: [] })
      });
      expect(advance.advanced).toBe(true);
      expect(advance.nextState.activeIndex).toBe(1);
      expect(advance.systemMessage).toMatch(/Evidence advanced the slice/);
      expect(advance.systemMessage).not.toContain("[MODULAR EXTRACT]");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
