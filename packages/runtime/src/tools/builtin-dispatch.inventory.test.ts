/**
 * Phase 7 — built-in dispatch and presentation completeness.
 *
 * Dispatch names come from production handler/executor sources, not a
 * test-only duplicate catalog. Presentation uses the existing label/icon/rail
 * owners.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { allNodes, parseSource, topLevelConst } from "../../../../scripts/release/source-ast.mjs";
import { extractWebCitations } from "../agent/presentation/formatters/citations.js";
import { resolveToolResultHistoryCharLimit } from "./tool-result-budget.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import { BUILTIN_TOOL_ICONS } from "./builtin-tool-icons.js";
import { BUILTIN_INLINE_DISPATCH_TOOLS } from "./definitions/handlers/builtin-tool-executor.js";
import { SKILL_LOADER_TOOL_NAMES } from "./skill-loader-tool-names.js";
import { CHAT_PROJECT_ONLY_TOOLS } from "../agent/prepare-tools.js";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "../agent/artifact-tool-names.js";
import { formatToolLabel } from "../agent/presentation/formatters/tool-labels.js";
import { resolveToolPresentationIcon } from "../agent/presentation/build-tool-presentation.js";
import { TOOL_RAIL_TITLES } from "../agent/presentation/tool-rail-titles.js";
import { DEFAULT_TOOL_RISK_MAP } from "../agent/turn/tool-call/tool-risk-map.js";
import { TOOL_EFFECTS } from "./tool-effects.js";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const HANDLERS_DIR = path.join(THIS_DIR, "definitions/handlers");
const EXECUTOR = path.join(THIS_DIR, "definitions/handlers/builtin-tool-executor.ts");

/** Dispatched when a host injects a sub-agent tool; not a built-in definition. */
const INTERNAL_DISPATCH_WITHOUT_DEFINITION = new Set(["spawn_subagent"]);

/** Rail icon each builtin carried when the declaration moved onto the definitions. */
const PINNED_ICONS: Record<string, string[]> = {
  browser: ["workspace_web_smoke", "workspace_browser_verify", "browser"],
  document: [
    "create_document",
    "create_spreadsheet",
    "create_presentation",
    "edit_document",
    "run_analysis"
  ],
  git: ["git"],
  mcp: ["enable_mcp_server", "search_mcp_tools", "call_mcp_tool", "run_mcp_script"],
  memory: ["extract_memory", "recall_memories"],
  read: [
    "workspace_pwd",
    "workspace_ls",
    "workspace_read",
    "workspace_reduce",
    "workspace_read_skeleton",
    "workspace_read_symbol",
    "list_artifacts",
    "read_artifact",
    "get_artifact_craft",
    "list_project_chats",
    "read_project_chat",
    "list_project_documents",
    "list_sessions",
    "read_session",
    "mark_chapter",
    "load_skill",
    "read_skill_file",
    "mokun_app_status"
  ],
  search: [
    "workspace_glob",
    "workspace_search",
    "workspace_find_references",
    "workspace_search_structural",
    "scip_index_workspace",
    "workspace_consistency_check",
    "workspace_contract_check",
    "workspace_integration_check",
    "workspace_asset_integration_check",
    "workspace_perf_scan",
    "workspace_quality_scan",
    "workspace_package_security_check",
    "workspace_environment_check",
    "workspace_verify_project",
    "validate_artifact",
    "search_project_knowledge",
    "workspace_navigate",
    "search_docs",
    "show_places"
  ],
  terminal: [
    "shell_exec",
    "shell_start",
    "shell_task",
    "shell_stdin",
    "shell_read",
    "shell_wait",
    "shell_kill",
    "shell_list",
    "read_terminal",
    "debug_program"
  ],
  web: [
    "web_search",
    "web_fetch",
    "deep_research",
    "web_collect",
    "web_scrape",
    "web_monitor",
    "download_file"
  ],
  write: [
    "workspace_replace_symbol",
    "workspace_rename_symbol",
    "artifact",
    "create_artifact",
    "create_whiteboard_artifact",
    "update_artifact",
    "patch_artifact",
    "workspace_create",
    "workspace_append",
    "workspace_replace",
    "workspace_edit_anchored",
    "workspace_delete",
    "workspace_move",
    "notebook_edit",
    "workspace_revert",
    "save_project_document",
    "update_project_instructions",
    "project_map",
    "workplan",
    "workspace_bootstrap_stack",
    "update_todo_list",
    "request_user_input",
    "request_run_goal",
    "send_session_message",
    "session",
    "suggest_side_task",
    "draft_email",
    "suggest_followups",
    "create_inline_widget",
    "synthesize_skill"
  ]
};

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectTsFiles(full, out);
      continue;
    }
    if (full.endsWith(".ts") && !full.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

function parseFile(file: string): ts.SourceFile {
  return parseSource(readFileSync(file, "utf8"), file);
}

/** Text of the last name in `a.b.name` / `name`, else "". */
function lastName(node: ts.Expression): string {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return "";
}

/** `<…>name === "tool_id"` comparisons (also `!==`), as the tool ids they name. */
function nameComparisons(sf: ts.SourceFile): string[] {
  return allNodes(sf).flatMap((node) => {
    if (!ts.isBinaryExpression(node)) return [];
    const op = node.operatorToken.kind;
    const comparison =
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
    return comparison && lastName(node.left).endsWith("name") && ts.isStringLiteralLike(node.right)
      ? [node.right.text]
      : [];
  });
}

const TOOL_ID = /^[a-z][a-z0-9_]*$/;

/** Tool ids in `TOOL`-named `new Set([...])` constants and `*TOOL_NAME = "id"` constants. */
function declaredToolIds(sf: ts.SourceFile): string[] {
  const ids: string[] = [];
  for (const node of allNodes(sf)) {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || !node.initializer) {
      continue;
    }
    const name = node.name.text;
    const init = node.initializer;
    if (/^[A-Z0-9_]+$/.test(name) && name.includes("TOOL")) {
      const [list] =
        ts.isNewExpression(init) && init.expression.getText(sf) === "Set"
          ? (init.arguments ?? [])
          : [];
      if (list && ts.isArrayLiteralExpression(list)) {
        for (const element of list.elements) {
          if (ts.isStringLiteralLike(element) && TOOL_ID.test(element.text)) ids.push(element.text);
        }
      }
    }
    if (name.endsWith("TOOL_NAME") && ts.isStringLiteralLike(init) && TOOL_ID.test(init.text)) {
      ids.push(init.text);
    }
  }
  return ids;
}

function collectDispatchedNames(): Set<string> {
  const names = new Set<string>(BUILTIN_INLINE_DISPATCH_TOOLS);
  for (const name of SKILL_LOADER_TOOL_NAMES) names.add(name);
  const files = [
    ...collectTsFiles(HANDLERS_DIR),
    EXECUTOR,
    path.resolve(THIS_DIR, "../agent/workplan/tool.ts")
  ];
  for (const file of files) {
    const sf = parseFile(file);
    for (const id of declaredToolIds(sf)) names.add(id);
    for (const id of nameComparisons(sf)) {
      if (TOOL_ID.test(id) && (id.includes("_") || builtinNames.includes(id))) names.add(id);
    }
  }
  return names;
}

const builtinNames = BUILTIN_TOOLS.map((tool) => tool.function.name);
const codeNames = builtinNames.filter(
  (name) => !CHAT_PROJECT_ONLY_TOOLS.has(name) && !CHAT_SURFACE_ARTIFACT_TOOL_SET.has(name)
);

describe("built-in dispatch and presentation completeness", () => {
  const dispatched = collectDispatchedNames();

  it("every BUILTIN_TOOLS definition has a production dispatch path", () => {
    const missing = builtinNames.filter((name) => !dispatched.has(name));
    expect(
      missing,
      `add a handler Set / name === branch in definitions/handlers or builtin-tool-executor.ts: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("inline dispatch export matches executor name checks", () => {
    const compared = new Set(nameComparisons(parseFile(EXECUTOR)));
    for (const name of BUILTIN_INLINE_DISPATCH_TOOLS) {
      expect(compared.has(name), name).toBe(true);
    }
  });

  it("dispatch names without a definition are documented internals", () => {
    const extra = [...dispatched].filter(
      (name) =>
        name.includes("_") &&
        !builtinNames.includes(name) &&
        !INTERNAL_DISPATCH_WITHOUT_DEFINITION.has(name)
    );
    expect(extra).toEqual([]);
  });

  it("chat-only exclusions remain executable on their own surface", () => {
    const excluded = [...CHAT_PROJECT_ONLY_TOOLS, ...CHAT_SURFACE_ARTIFACT_TOOL_SET];
    const missing = excluded.filter((name) => !dispatched.has(name));
    expect(
      missing,
      `chat exclusion is visibility-only; keep dispatch in handlers/: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("every write-capable TOOL_EFFECTS row has a production dispatch path", () => {
    const missingEffects = builtinNames.filter((name) => {
      const spec = TOOL_EFFECTS[name];
      return spec?.writesFiles === true && !dispatched.has(name);
    });
    expect(
      missingEffects,
      `writer declared in tool-effects.ts but not dispatched: ${missingEffects.join(", ")}`
    ).toEqual([]);
  });

  it("every dispatched builtin has an explicit risk tier", () => {
    const missing = builtinNames.filter((name) => DEFAULT_TOOL_RISK_MAP[name] === undefined);
    expect(missing, `add DEFAULT_TOOL_RISK_MAP in tool-risk-map.ts: ${missing.join(", ")}`).toEqual(
      []
    );
  });

  it("handler-checkpointed writers have an observed-path fixture", () => {
    const fixtures = topLevelConst(
      parseFile(path.join(THIS_DIR, "tool-effects.test.ts")),
      "HANDLER_WRITE_FIXTURES"
    );
    const fixtured = new Set(
      fixtures && ts.isObjectLiteralExpression(fixtures)
        ? fixtures.properties.flatMap((property) =>
            ts.isPropertyAssignment(property) &&
            (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))
              ? [property.name.text]
              : []
          )
        : []
    );
    expect(fixtured.size).toBeGreaterThan(0);
    const missing = Object.entries(TOOL_EFFECTS)
      .filter(([, spec]) => spec.checkpointedBy === "handler")
      .map(([name]) => name)
      .filter((name) => !fixtured.has(name));
    expect(
      missing,
      `add HANDLER_WRITE_FIXTURES in tool-effects.test.ts: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("source-producing tools have a citation extractor", () => {
    const page = { url: "https://example.com/page" };
    const samples: Record<string, { output: string; args?: Record<string, unknown> }> = {
      web_search: {
        output: JSON.stringify([{ title: "Example", url: page.url, snippet: "An example page." }])
      },
      web_fetch: { output: "# Example\nAn example page.", args: page },
      web_scrape: { output: "# Example\nAn example page.", args: page },
      web_monitor: { output: "# Example\nAn example page.", args: page },
      deep_research: { output: `[S1] Example page — ${page.url}` },
      git: {
        output: JSON.stringify({
          success: true,
          url: "https://example.com/org/repo/pull/1",
          title: "Fix"
        }),
        args: { action: "pr_review" }
      }
    };
    const missing = Object.entries(samples)
      .filter(
        ([name, sample]) => extractWebCitations(name, sample.output, sample.args).length === 0
      )
      .map(([name]) => name);
    expect(
      missing,
      `extend extractWebCitations in formatters/citations.ts: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("noisy dump tools have a result-budget classification", () => {
    const required = [
      "shell_exec",
      "shell_read",
      "shell_wait",
      "workspace_search",
      "web_search",
      "web_fetch",
      "web_collect",
      "web_scrape",
      "git",
      "read_skill_file",
      "recall_memories",
      "search_project_knowledge"
    ];
    const unclassified = resolveToolResultHistoryCharLimit("unclassified_probe_tool");
    const missing = required.filter(
      (name) => resolveToolResultHistoryCharLimit(name) === unclassified
    );
    expect(
      missing,
      `classify in tool-result-budget.ts NOISY/HIGH_SIGNAL/RETRIEVAL sets: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("code-mode tools have purposeful running labels, not snake_case fallback", () => {
    const generic = codeNames.filter(
      (name) => formatToolLabel({ toolName: name, args: {} }) === `running ${name}`
    );
    expect(generic, `add a case in formatters/tool-labels.ts: ${generic.join(", ")}`).toEqual([]);
  });

  it("every builtin declares its rail icon beside its definition", () => {
    const missing = builtinNames.filter((name) => BUILTIN_TOOL_ICONS[name] === undefined);
    expect(
      missing,
      `add the tool to the <FAMILY>_ICONS map in its definitions file: ${missing.join(", ")}`
    ).toEqual([]);
    const stale = Object.keys(BUILTIN_TOOL_ICONS).filter((name) => !builtinNames.includes(name));
    expect(stale, "icon declared for a tool that is not in BUILTIN_TOOLS").toEqual([]);
  });

  it("declared icons match the pinned name -> icon table", () => {
    const pinned = Object.entries(PINNED_ICONS).flatMap(([icon, names]) =>
      names.map((name) => [name, icon] as const)
    );
    expect(pinned.length).toBe(builtinNames.length);
    for (const [name, icon] of pinned) expect(resolveToolPresentationIcon(name), name).toBe(icon);
  });

  it("code-mode tools have a rail title or are not accidentally absent", () => {
    const missing = codeNames.filter((name) => TOOL_RAIL_TITLES[name] === undefined);
    expect(
      missing,
      `add TOOL_RAIL_TITLES in presentation/tool-rail-titles.ts: ${missing.join(", ")}`
    ).toEqual([]);
  });
});
