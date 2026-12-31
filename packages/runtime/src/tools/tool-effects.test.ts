import { describe, expect, it } from "vitest";

import {
  extractWritePathsFromArgs,
  extractWriteSubjectPaths,
  FILE_WRITE_TOOLS,
  FULL_FILE_REWRITE_TOOLS,
  isWorkAffectingTool,
  resolveObservedWritePaths,
  resolveToolCallEffects,
  SHELL_WRITE_TOOLS,
  TOOL_EFFECTS,
  toolCallIsReadOnly,
  toolCallDownloadsPackages,
  toolCallMutatesOutsideCheckpoint,
  toolClosesTurn,
  toolCallWritesFiles,
  type ToolEffectSpec
} from "./tool-effects.js";
import {
  extractWrittenPathsFromResult,
  isUnchangedWriteResult,
  markUnchangedWrite
} from "./write-result-contract.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import {
  DEFAULT_TOOL_RISK_MAP,
  resolveToolCallRisk
} from "../agent/turn/tool-call/tool-risk-map.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";

/** The executor snapshots these from their arguments before the write. */
function executorCheckpoints(toolName: string): boolean {
  return TOOL_EFFECTS[toolName]?.checkpointedBy === "executor";
}

describe("tool-effects registry", () => {
  it("keeps checkpoint and evidence write sets aligned for file tools", () => {
    const checkpointed = new Set(
      Object.entries(TOOL_EFFECTS)
        .filter(([, effects]) => effects.checkpointedBy !== "none")
        .map(([name]) => name)
    );
    expect(checkpointed).toEqual(FILE_WRITE_TOOLS);
    expect(FILE_WRITE_TOOLS.has("workspace_rename_symbol")).toBe(true);
    expect(FULL_FILE_REWRITE_TOOLS.has("workspace_create")).toBe(true);
    expect(SHELL_WRITE_TOOLS.has("shell_exec")).toBe(true);
    expect(FILE_WRITE_TOOLS.has("workspace_bootstrap_stack")).toBe(true);
    expect(TOOL_EFFECTS.workspace_bootstrap_stack?.writesFiles).toBe(true);
    expect(TOOL_EFFECTS.workspace_bootstrap_stack?.checkpointedBy).toBe("handler");
  });

  it("gives every write-capable tool an explicit risk tier", () => {
    // An unlisted tool silently defaults to "low". That is a fine decision and
    // a dangerous oversight — workspace_delete and workspace_move were missing
    // for exactly that reason. Fail here rather than in production.
    const unclassified = [...FILE_WRITE_TOOLS].filter(
      (tool) => DEFAULT_TOOL_RISK_MAP[tool] === undefined
    );
    expect(unclassified).toEqual([]);
  });

  it("lists network / browser landing tools in the risk map (M4)", () => {
    // Completeness pin: these tools touch the network or open MCP surface.
    // Leaving them out of DEFAULT_TOOL_RISK_MAP is an oversight even when the
    // intended tier is "low" (silent default).
    for (const tool of [
      "web_search",
      "web_fetch",
      "web_collect",
      "web_scrape",
      "web_monitor",
      "deep_research",
      "download_file",
      "workspace_web_smoke",
      "workspace_browser_verify",
      "enable_mcp_server",
      "search_mcp_tools",
      "call_mcp_tool",
      "run_mcp_script"
    ]) {
      expect(DEFAULT_TOOL_RISK_MAP[tool], `${tool} must have an explicit RiskTier`).toBeDefined();
    }
    expect(DEFAULT_TOOL_RISK_MAP.download_file).toBe("low");
    expect(DEFAULT_TOOL_RISK_MAP.enable_mcp_server).toBe("low");
  });

  it("rates delete, move and revert low only because the checkpoint plane owns them", () => {
    for (const tool of ["workspace_delete", "workspace_move", "workspace_revert"]) {
      expect(DEFAULT_TOOL_RISK_MAP[tool], tool).toBe("low");
      expect(TOOL_EFFECTS[tool]?.checkpointedBy, tool).not.toBe("none");
    }
    expect(TOOL_EFFECTS.workspace_delete?.checkpointMode).toBe("relocate");
    expect(TOOL_EFFECTS.workspace_move?.checkpointMode).toBe("relocate");
  });

  it("keeps shell write-capable tools at medium or higher", () => {
    for (const tool of SHELL_WRITE_TOOLS) {
      const tier = DEFAULT_TOOL_RISK_MAP[tool];
      expect(tier, `${tool} missing from risk map`).toBeDefined();
      expect(["medium", "high"]).toContain(tier);
    }
  });

  it("rates the legacy shell control spellings like their canonical frontdoor", () => {
    // shell_wait/shell_kill are the old standalone tools; shell_task
    // {action:"wait"|"kill"} is the canonical frontdoor and resolves
    // read-only to low. One call, one tier — never two classifications.
    expect(DEFAULT_TOOL_RISK_MAP.shell_wait).toBe("low");
    expect(DEFAULT_TOOL_RISK_MAP.shell_kill).toBe("low");
    expect(resolveToolCallRisk("shell_wait", undefined, DEFAULT_TOOL_RISK_MAP)).toBe(
      resolveToolCallRisk("shell_task", JSON.stringify({ action: "wait" }), DEFAULT_TOOL_RISK_MAP)
    );
    expect(resolveToolCallRisk("shell_kill", undefined, DEFAULT_TOOL_RISK_MAP)).toBe(
      resolveToolCallRisk("shell_task", JSON.stringify({ action: "kill" }), DEFAULT_TOOL_RISK_MAP)
    );
  });

  it("extracts paths from normalized (stringified) local-model arguments", () => {
    const raw = JSON.stringify({
      path: "src/app.ts",
      paths: '["a.ts","b.ts"]',
      files: '[{"path":"nested/file.ts"}]'
    });
    const args = parseNormalizedToolArguments(raw);
    expect(extractWritePathsFromArgs("workspace_edit_anchored", args)).toEqual([
      "src/app.ts",
      "nested/file.ts"
    ]);
    expect(extractWritePathsFromArgs("workspace_delete", args)).toEqual([
      "src/app.ts",
      "a.ts",
      "b.ts"
    ]);
    // Rename `paths` are scopes (directories), not the edited files: the handler
    // checkpoints each edited file through the write-plane hook instead — but the
    // boundary still judges the scopes.
    expect(extractWritePathsFromArgs("workspace_rename_symbol", args)).toEqual([]);
    expect(extractWriteSubjectPaths("workspace_rename_symbol", args)).toEqual(["a.ts", "b.ts"]);
    expect(extractWriteSubjectPaths("workspace_delete", args)).toEqual(
      extractWritePathsFromArgs("workspace_delete", args)
    );
    expect(executorCheckpoints("workspace_rename_symbol")).toBe(false);
  });

  it("extracts through the same canonicalization the handlers execute", () => {
    expect(extractWritePathsFromArgs("workspace_delete", { paths: "gone.ts" })).toEqual([
      "gone.ts"
    ]);
    expect(
      extractWritePathsFromArgs("workspace_replace", {
        edits: { path: "src/a.ts", old_string: "a", new_string: "b" }
      })
    ).toEqual(["src/a.ts"]);
    expect(
      extractWritePathsFromArgs("workspace_replace_symbol", {
        file: "src/flat.ts",
        symbol: "Foo",
        text: "x"
      })
    ).toEqual(["src/flat.ts"]);
    expect(
      extractWritePathsFromArgs("workspace_replace_symbol", {
        replacements: [{ file: "src/nested.ts", symbol: "Foo", text: "x" }]
      })
    ).toEqual(["src/nested.ts"]);
  });

  it("never declares a write nobody snapshots", () => {
    // The regression this guards: the artifact family wrote files with no
    // pre-image, so /rewind could not restore an overwritten dashboard.
    for (const [name, effects] of Object.entries(TOOL_EFFECTS)) {
      if (!effects.writesFiles) continue;
      expect(effects.checkpointedBy, `${name} writes files but nobody checkpoints`).not.toBe(
        "none"
      );
    }
  });

  it("requires path arguments exactly when the executor takes the snapshot", () => {
    for (const [name, effects] of Object.entries(TOOL_EFFECTS)) {
      if (effects.checkpointedBy === "executor") {
        expect(effects.pathArguments.length, `${name} must name its write paths`).toBeGreaterThan(
          0
        );
      } else {
        expect(effects.pathArguments, `${name} resolves its own path`).toHaveLength(0);
      }
    }
  });

  it("declares closesTurn on presentation-only tools that mutate nothing", () => {
    const closing = Object.entries(TOOL_EFFECTS)
      .filter(([, row]) => row.closesTurn)
      .map(([name]) => name);
    expect(closing).toEqual(["suggest_followups"]);
    expect(toolClosesTurn("suggest_followups")).toBe(true);
    expect(toolClosesTurn("show_places")).toBe(false);
    expect(toolClosesTurn("workspace_create")).toBe(false);
    for (const name of closing) {
      expect(isWorkAffectingTool(name), name).toBe(false);
      expect(toolCallWritesFiles(name), name).toBe(false);
    }
  });

  it("only declares tools that are actually registered", () => {
    const registered = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    for (const name of Object.keys(TOOL_EFFECTS)) {
      expect(registered.has(name), `${name} is declared but not a registered tool`).toBe(true);
    }
  });

  it("gives every registered builtin an explicit risk tier (fail-closed default)", () => {
    const unclassified = BUILTIN_TOOLS.map((tool) => tool.function.name).filter(
      (name) => DEFAULT_TOOL_RISK_MAP[name] === undefined
    );
    expect(unclassified, "unlisted tools now default to medium — add explicit tiers").toEqual([]);
  });

  it("counts deliverable authoring as work", () => {
    // isWorkAffectingTool gates loop-failure recovery: a turn that produced a
    // dashboard used to count as "no progress" and could trip the recovery.
    for (const name of [
      "create_artifact",
      "create_document",
      "create_spreadsheet",
      "create_presentation",
      "update_artifact",
      "download_file",
      "run_analysis"
    ]) {
      expect(isWorkAffectingTool(name), name).toBe(true);
      expect(FILE_WRITE_TOOLS.has(name), name).toBe(true);
      // The executor must NOT try to snapshot these — the path is not in args.
      expect(executorCheckpoints(name), name).toBe(false);
    }
  });
});

const HANDLER_WRITE_FIXTURES: Record<
  string,
  ({ writtenPaths: string[] } | { pathObservationUnavailable: string }) & {
    /** Call arguments when only some calls write (per-call effects). */
    args?: Record<string, unknown>;
  }
> = {
  artifact: {
    writtenPaths: ["artifacts/board.html"],
    args: { action: "patch", path: "artifacts/board.html" }
  },
  create_artifact: { writtenPaths: ["artifacts/board.html"] },
  edit_document: { writtenPaths: ["/Users/me/Projekt/Bericht.docx"] },
  update_artifact: { writtenPaths: ["artifacts/board.html"] },
  patch_artifact: { writtenPaths: ["artifacts/board.html"] },
  create_whiteboard_artifact: {
    writtenPaths: [
      "artifacts/whiteboard/index.html",
      "artifacts/whiteboard/.mokun/specs/index.html.whiteboard.json"
    ]
  },
  create_document: { writtenPaths: ["documents/brief.docx"] },
  create_spreadsheet: { writtenPaths: ["documents/data.xlsx"] },
  create_presentation: { writtenPaths: ["documents/deck.pptx"] },
  download_file: { writtenPaths: ["uploads/asset.bin"] },
  web_collect: {
    writtenPaths: [
      "artifacts/collect.jsonl",
      "artifacts/collect.summary.json",
      "artifacts/collect.raw.md"
    ]
  },
  web_monitor: { writtenPaths: ["artifacts/monitor/example.json"] },
  save_project_document: { writtenPaths: ["uploads/notes.pdf"] },
  workspace_bootstrap_stack: {
    writtenPaths: [".mokun/stack-bootstrap.json", "package.json"]
  },
  workspace_revert: { writtenPaths: ["src/reverted.ts", "src/removed.ts"] },
  workspace_rename_symbol: { writtenPaths: ["src/a.ts", "src/nested/b.ts"] },
  workspace_move: { writtenPaths: ["src/old.ts", "src/new.ts", "src/index.ts"] },
  run_analysis: {
    writtenPaths: ["artifacts/summary.json", "artifacts/charts/plot1.png"],
    args: { output_file: "artifacts/summary.json" }
  }
};

describe("tool-effects observed write paths", () => {
  it("declares a path-observation strategy on every row", () => {
    for (const [name, effects] of Object.entries(TOOL_EFFECTS)) {
      expect(effects.pathObservation, `${name} missing pathObservation`).toBeDefined();
      if (effects.shellWrites) {
        expect(effects.pathObservation, name).toBe("shell");
      } else if (effects.checkpointedBy === "handler") {
        expect(effects.pathObservation, name).toBe("result");
      } else if (effects.checkpointedBy === "executor") {
        // A scope says where files may change; only the result says which did.
        expect(effects.pathObservation, name).toBe(
          effects.writeScopeArguments ? "result" : "arguments"
        );
      }
    }
  });

  it("records both ends of workspace_move and the files whose imports followed", () => {
    const args = parseNormalizedToolArguments(
      JSON.stringify({ from: "src/old.ts", to: "src/new.ts" })
    );
    expect(extractWritePathsFromArgs("workspace_move", args)).toEqual(["src/old.ts", "src/new.ts"]);
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_move",
        argumentsJson: JSON.stringify({
          from: "src/old.ts",
          to: "src/new.ts",
          update_imports: ["src"]
        }),
        resultContent: JSON.stringify({
          success: true,
          writtenPaths: ["src/old.ts", "src/new.ts", "src/index.ts"]
        })
      })
    ).toEqual(["src/old.ts", "src/new.ts", "src/index.ts"]);
  });

  it("records every workspace_delete paths[] entry", () => {
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_delete",
        argumentsJson: JSON.stringify({ paths: '["a.ts","b.ts"]' })
      })
    ).toEqual(["a.ts", "b.ts"]);
  });

  it("observes workspace_rename_symbol's edited files, never its scope directories", () => {
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_rename_symbol",
        argumentsJson: JSON.stringify({ paths: ["src"] }),
        resultContent: JSON.stringify({
          success: true,
          writtenPaths: ["src/a.ts", "src/nested/b.ts"]
        })
      })
    ).toEqual(["src/a.ts", "src/nested/b.ts"]);
  });

  it("normalizes stringified nested files/edits/replacements before extraction", () => {
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_edit_anchored",
        argumentsJson: JSON.stringify({ files: '[{"path":"nested/file.ts"}]' })
      })
    ).toEqual(["nested/file.ts"]);
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_replace",
        argumentsJson: JSON.stringify({
          edits: '[{"path":"src/a.ts","old_string":"a","new_string":"b"}]'
        })
      })
    ).toEqual(["src/a.ts"]);
    expect(
      resolveObservedWritePaths({
        toolName: "workspace_replace_symbol",
        argumentsJson: JSON.stringify({
          replacements: '[{"path":"src/sym.ts","symbol":"Foo","text":"x"}]'
        })
      })
    ).toEqual(["src/sym.ts"]);
  });

  it("uses structured writtenPaths for handler-owned writers and ignores display prose", () => {
    expect(
      resolveObservedWritePaths({
        toolName: "run_analysis",
        argumentsJson: JSON.stringify({
          output_file: "artifacts/summary.json",
          code: "plt.savefig(os.path.join(PLOT_DIR, 'plot1.png'))"
        }),
        resultContent: JSON.stringify({
          success: true,
          result: 42,
          outputFile: "artifacts/summary.json",
          plots: [{ path: "artifacts/charts/plot1.png" }],
          writtenPaths: ["artifacts/summary.json", "artifacts/charts/plot1.png"]
        })
      })
    ).toEqual(["artifacts/summary.json", "artifacts/charts/plot1.png"]);
    expect(
      resolveObservedWritePaths({
        toolName: "run_analysis",
        argumentsJson: "{}",
        resultContent: JSON.stringify({
          success: true,
          result: 42,
          writtenPaths: [],
          pathObservationUnavailable: "stdout_only"
        })
      })
    ).toEqual([]);
    expect(
      resolveObservedWritePaths({
        toolName: "run_analysis",
        argumentsJson: "{}",
        resultContent: JSON.stringify({
          success: true,
          plots: [{ path: "artifacts/charts/ok.png" }],
          writtenPaths: ["artifacts/charts/ok.png"]
        })
      })
    ).toEqual(["artifacts/charts/ok.png"]);
    expect(
      extractWrittenPathsFromResult("OK: wrote artifacts/out.json to disk for the user.")
    ).toEqual([]);
  });

  it("marks and reads the unchanged-write half of the contract", () => {
    const payload = { success: true, writtenPaths: ["artifacts/a.xlsx"] };
    expect(markUnchangedWrite(payload, false)).toBe(payload);
    const marked = JSON.stringify(markUnchangedWrite(payload, true));
    expect(isUnchangedWriteResult(marked)).toBe(true);
    // The paths half still reads from the same payload.
    expect(extractWrittenPathsFromResult(marked)).toEqual(["artifacts/a.xlsx"]);
    expect(isUnchangedWriteResult(JSON.stringify(payload))).toBe(false);
    expect(isUnchangedWriteResult('["unchanged"]')).toBe(false);
    expect(isUnchangedWriteResult("Nothing changed.")).toBe(false);
  });

  it("requires a success fixture for every handler-owned writer", () => {
    const handlerWriters = Object.entries(TOOL_EFFECTS)
      .filter(([, effects]) => effects.pathObservation === "result")
      .map(([name]) => name)
      .sort();
    expect(Object.keys(HANDLER_WRITE_FIXTURES).sort()).toEqual(handlerWriters);
    for (const [name, fixture] of Object.entries(HANDLER_WRITE_FIXTURES)) {
      if ("writtenPaths" in fixture) {
        expect(
          resolveObservedWritePaths({
            toolName: name,
            argumentsJson: JSON.stringify(fixture.args ?? {}),
            resultContent: JSON.stringify({ success: true, writtenPaths: fixture.writtenPaths })
          })
        ).toEqual(fixture.writtenPaths);
      } else {
        expect(
          resolveObservedWritePaths({
            toolName: name,
            argumentsJson: "{}",
            resultContent: JSON.stringify({
              success: true,
              writtenPaths: [],
              pathObservationUnavailable: fixture.pathObservationUnavailable
            })
          })
        ).toEqual([]);
      }
    }
  });

  it("never fabricates shell write paths", () => {
    expect(
      resolveObservedWritePaths({
        toolName: "shell_exec",
        argumentsJson: JSON.stringify({ command: "echo hi > out.txt" }),
        resultContent: JSON.stringify({ success: true, writtenPaths: ["out.txt"] })
      })
    ).toEqual([]);
  });
});

describe("tool-effects per-call variants", () => {
  it("names the destination of a skill file copy as its write subject, not the source", () => {
    const copy = { skill: "design-website", path: "templates/a/example.html", to: "artifacts/a" };
    expect(extractWritePathsFromArgs("read_skill_file", copy)).toEqual(["artifacts/a"]);
    expect(toolCallWritesFiles("read_skill_file", copy)).toBe(true);
    const read = { skill: "design-website", path: "templates/a/example.html" };
    expect(extractWritePathsFromArgs("read_skill_file", read)).toEqual([]);
    expect(toolCallWritesFiles("read_skill_file", read)).toBe(false);
  });

  it("git: reads are read-only, commit, push and PR create mutate the repository", () => {
    for (const args of [
      { action: "status" },
      { action: "diff" },
      { action: "log" },
      { action: "pr_review" },
      { action: "pr_review", operation: "checks" }
    ]) {
      expect(isWorkAffectingTool("git", JSON.stringify(args)), JSON.stringify(args)).toBe(false);
      expect(resolveToolCallEffects("git", args)?.mutatesRepository).toBeUndefined();
    }
    for (const args of [
      { action: "commit", message: "m" },
      { action: "push" },
      { action: "pr_review", operation: "create" }
    ]) {
      expect(resolveToolCallEffects("git", args)?.mutatesRepository, JSON.stringify(args)).toBe(
        true
      );
      expect(toolCallMutatesOutsideCheckpoint("git", args), JSON.stringify(args)).toBe(false);
    }
  });

  it("web_fetch: collect mode writes (handler-owned, result paths); plain fetch does not", () => {
    expect(toolCallWritesFiles("web_fetch", { url: "https://x.test" })).toBe(false);
    expect(toolCallWritesFiles("web_fetch", { mode: "collect", url: "https://x.test" })).toBe(true);
    expect(isWorkAffectingTool("web_fetch", JSON.stringify({ mode: "collect" }))).toBe(true);
    expect(
      resolveObservedWritePaths({
        toolName: "web_fetch",
        argumentsJson: JSON.stringify({ mode: "collect", url: "https://x.test" }),
        resultContent: JSON.stringify({ success: true, writtenPaths: ["artifacts/c.jsonl"] })
      })
    ).toEqual(["artifacts/c.jsonl"]);
    expect(
      resolveObservedWritePaths({
        toolName: "web_fetch",
        argumentsJson: JSON.stringify({ url: "https://x.test" }),
        resultContent: JSON.stringify({ success: true, writtenPaths: ["artifacts/c.jsonl"] })
      })
    ).toEqual([]);
  });

  it("workspace_bootstrap_stack: the bootstrap action marks installer mutation", () => {
    expect(toolCallMutatesOutsideCheckpoint("workspace_bootstrap_stack", {})).toBe(true);
    expect(
      toolCallMutatesOutsideCheckpoint("workspace_bootstrap_stack", { action: "bootstrap" })
    ).toBe(true);
    expect(
      toolCallMutatesOutsideCheckpoint("workspace_bootstrap_stack", { action: "status" })
    ).toBe(false);
    expect(toolCallMutatesOutsideCheckpoint("shell_exec", { command: "ls" })).toBe(true);
  });

  it("workspace_bootstrap_stack: the catalog and status actions write nothing", () => {
    expect(toolCallIsReadOnly("workspace_bootstrap_stack", { action: "list" })).toBe(true);
    expect(toolCallIsReadOnly("workspace_bootstrap_stack", { action: "status" })).toBe(true);
    expect(toolCallIsReadOnly("workspace_bootstrap_stack", { action: "bootstrap" })).toBe(false);
  });

  it("workspace_bootstrap_stack: only setting a stack up downloads packages", () => {
    const downloads = (args: Record<string, unknown>) =>
      toolCallDownloadsPackages("workspace_bootstrap_stack", args);
    expect(downloads({ stack: "vite-react" })).toBe(true);
    expect(downloads({ action: "bootstrap" })).toBe(false);
    expect(downloads({ action: "list" })).toBe(false);
    expect(downloads({ action: "status", stack: "vite-react" })).toBe(false);
  });

  it("every resolved variant keeps the registry invariants", () => {
    const samples: Array<Record<string, unknown>> = [
      {},
      { action: "bootstrap" },
      { action: "status" },
      { mode: "collect" },
      { action: "collect" },
      { action: "branch", operation: "checkout" },
      { action: "stash", operation: "push" },
      { action: "checkout" }
    ];
    for (const [name, row] of Object.entries(TOOL_EFFECTS)) {
      if (!row.resolveCall) continue;
      for (const args of samples) {
        const spec = resolveToolCallEffects(name, args) as ToolEffectSpec;
        const label = `${name} ${JSON.stringify(args)}`;
        if (spec.writesFiles) expect(spec.checkpointedBy, label).not.toBe("none");
        if (spec.checkpointedBy === "executor") {
          expect(spec.pathArguments.length, label).toBeGreaterThan(0);
        } else {
          expect(spec.pathArguments, label).toHaveLength(0);
        }
        if (spec.checkpointedBy === "handler") expect(spec.pathObservation, label).toBe("result");
      }
    }
  });

  it("a resolved variant keeps the row's call-independent facts", () => {
    for (const [name, row] of Object.entries(TOOL_EFFECTS)) {
      if (!row.resolveCall) continue;
      for (const args of [{}, { mode: "collect" }, { action: "status" }, { script: "a.py" }]) {
        const spec = resolveToolCallEffects(name, args) as ToolEffectSpec;
        const label = `${name} ${JSON.stringify(args)}`;
        if (row.executesCode) expect(spec.executesCode, label).toBe(true);
        if (row.fetchesUrl) expect(spec.fetchesUrl, label).toBe(true);
        expect(spec.externalReadArguments, label).toEqual(row.externalReadArguments);
      }
    }
  });
});
