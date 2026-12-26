import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { parseSource } from "../../../../scripts/release/source-ast.mjs";
import { buildSkillToolVocabularyCard } from "../skills/skill-tool-vocabulary.js";
import { CLAUDE_TOOL_VOCABULARY } from "../skills/skill-tool-vocabulary-map.js";
import { mapInboundToolName } from "../skills/skill-tool-vocabulary-rewrite.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { FRONTDOOR_DELEGATES, rewriteDelegatedLegacyError } from "../tools/frontdoor-delegation.js";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "./artifact-tool-names.js";
import {
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_MODE_NON_CODING_EXCLUSIONS
} from "./code-surface-policy.js";
import { CHAT_PROJECT_ONLY_TOOLS } from "./prepare-tools.js";
import { buildSystemPrompt } from "./prompts/system-prompts.js";
import * as recoveryModeBuilders from "./policy/recovery/recovery-mode-builders.js";
import * as recoveryModeEditBuilders from "./policy/recovery/recovery-mode-edit-builders.js";
import * as recoveryModeStreamBuilders from "./policy/recovery/recovery-mode-stream-builders.js";
import { buildArtifactWriteRecoveryMode } from "./artifact-write-recovery.js";
import { buildVerifyThrashRecoveryMode } from "./behavioral-bug-policy.js";
import { buildCreateOnExistingRecoveryMode } from "./turn/write/create-on-existing-policy.js";
import { buildDiscoveryCraftRecoveryMode } from "./orchestrator/discovery-craft-policy.js";
import { buildStreamWritePathRecoveryMode } from "./turn/write/stream-write-path-policy.js";
import { buildRejectedModelOutputRecoveryMode } from "./turn/run/rejected-output-recovery-mode.js";
import { buildWriteCompletionRecoveryMode } from "./turn/write/write-completion-recovery.js";
import {
  buildRecoveryModeMessage,
  type RecoveryModeState
} from "./policy/recovery/recovery-mode.js";
import { buildFrozenWireToolSpecs } from "../tools/wire-tool-specs.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const offeredTools = BUILTIN_TOOLS.filter(
  (tool) =>
    !CHAT_PROJECT_ONLY_TOOLS.has(tool.function.name) &&
    !CHAT_SURFACE_ARTIFACT_TOOL_SET.has(tool.function.name) &&
    !CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(tool.function.name) &&
    !CODE_MODE_NON_CODING_EXCLUSIONS.has(tool.function.name)
);
const offeredNames = offeredTools.map((tool) => tool.function.name);
const offeredNameSet = new Set(offeredNames);
const frozenOfferedTools = buildFrozenWireToolSpecs(offeredTools, { intentTracing: true });
// Production injects this descriptor through AgentController deps rather than BUILTIN_TOOLS.
const dynamicallyOfferedNames = new Set(["spawn_subagent"]);
/**
 * Every tool name Mokun knows — builtins plus the exclusion owners (a legacy
 * frontdoor or chat-only name may exist only there). Anything not offered on
 * the code surface is unreachable there.
 */
const allKnownToolNames = new Set([
  ...BUILTIN_TOOLS.map((tool) => tool.function.name),
  ...CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  ...CHAT_PROJECT_ONLY_TOOLS,
  ...CHAT_SURFACE_ARTIFACT_TOOL_SET
]);
const excludedNames = [...allKnownToolNames].filter(
  (name) => !offeredNameSet.has(name) && !dynamicallyOfferedNames.has(name)
);

function descriptions(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [
    ...(typeof record.description === "string" ? [record.description] : []),
    ...Object.values(record).flatMap(descriptions)
  ];
}

function schemaStringLiterals(value: unknown): Set<string> {
  const literals = new Set<string>();
  const visit = (child: unknown) => {
    if (!child || typeof child !== "object") return;
    if (Array.isArray(child)) {
      for (const entry of child) visit(entry);
      return;
    }
    const record = child as Record<string, unknown>;
    if (Array.isArray(record.enum)) {
      for (const entry of record.enum) {
        if (typeof entry === "string") literals.add(entry);
      }
    }
    if (typeof record.const === "string") literals.add(record.const);
    for (const nested of Object.values(record)) visit(nested);
  };
  visit(value);
  return literals;
}

/**
 * Literals an offered tool's parameters accept. A legacy name used as such an
 * argument value (`checks:["workspace_quality_scan"]`, `scope=project_map`) is
 * a correct instruction for the offered frontdoor, not a call to the legacy
 * tool.
 */
const offeredArgumentLiterals = new Set(
  offeredTools.flatMap((tool) => [...schemaStringLiterals(tool.function.parameters)])
);
const ARGUMENT_VALUE_PREFIX = /(?:[=:]\s*\[?\s*|["'])$/u;

/**
 * A name that is also an ordinary word (`artifact`): bare it is prose, so only
 * a backticked name or a call shape (`name action=…`) counts as a tool mention.
 */
const WORD_LIKE_TOOL_NAME = /^[a-z]+$/u;

/**
 * Any mention of an unreachable tool name — backticked, bare, or in a slash
 * list (`web_search/web_fetch/web_collect`) — except as an argument value of
 * an offered tool. Snake-case names are distinctive enough to match bare.
 */
function unreachableReferences(text: string): string[] {
  return excludedNames.filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = WORD_LIKE_TOOL_NAME.test(name)
      ? `(?:\`${escaped}\`|(?<![\\w-])${escaped}(?= \\w+=))`
      : `(?<![\\w-])${escaped}(?![\\w-])`;
    for (const match of text.matchAll(new RegExp(pattern, "gu"))) {
      const before = text.slice(0, match.index);
      if (offeredArgumentLiterals.has(name) && ARGUMENT_VALUE_PREFIX.test(before)) continue;
      return true;
    }
    return false;
  });
}

/** Prose (a sentence the model can read), not an identifier / key literal. */
function isProse(text: string): boolean {
  return /\s/u.test(text.trim());
}

// Foreign host tool vocabulary (Claude Code / Cursor). Mokun's descriptions and
// steering must describe its own tools by behavior, never by another host's names.
const FOREIGN_HOST_TOOL =
  "(?:Read|Edit|MultiEdit|Write|Glob|Grep|Bash|WebSearch|WebFetch|TodoWrite|NotebookEdit|AskUserQuestion|ApplyPatch)";
const FOREIGN_HOST_PATTERNS = [
  new RegExp(
    `\\b(?:Claude|Cursor)(?:\\s*\\/\\s*(?:Claude|Cursor))?\\s+${FOREIGN_HOST_TOOL}\\b`,
    "u"
  ),
  new RegExp(`\\b${FOREIGN_HOST_TOOL}\\s*[/+]\\s*(?:${FOREIGN_HOST_TOOL}|old_string)\\b`, "u"),
  new RegExp(`\\b(?:a full|[Nn]ot(?: a)?|over)\\s+${FOREIGN_HOST_TOOL}\\b(?![_-])`, "u"),
  // CamelCase names no English sentence uses — flagged wherever they appear.
  /\b(?:MultiEdit|WebSearch|WebFetch|TodoWrite|NotebookEdit|AskUserQuestion|ApplyPatch)\b/u,
  // Parenthesized host glosses: "workspace_search (Grep)", "(Write)".
  new RegExp(`\\(\\s*${FOREIGN_HOST_TOOL}\\s*\\)`, "u"),
  // Host-name analogies: "Claude-style", "Cursor style".
  /\b(?:Claude|Cursor|Codex|Copilot|Aider|Windsurf)[-\s]style\b/u,
  // Capitalized host tool slash-listed with an edit verb: "Edit/replace".
  new RegExp(`\\b${FOREIGN_HOST_TOOL}\\s*\\/\\s*(?:replace|write|edit|create|patch)\\b`, "u")
];

function foreignHostReferences(text: string): string[] {
  return FOREIGN_HOST_PATTERNS.flatMap((pattern) => text.match(pattern)?.[0] ?? []);
}

/** Names of `export function build…RecoveryMode(…)` declarations in a module. */
function exportedRecoveryModeBuilders(sourceText: string, fileName: string): string[] {
  return parseSource(sourceText, fileName).statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) &&
    statement.name &&
    statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
    /^build\w+RecoveryMode$/u.test(statement.name.text)
      ? [statement.name.text]
      : []
  );
}

/**
 * Every string a source file can emit: plain literals, and template literals with
 * each `${…}` substitution flattened to "…" so a backticked tool name split across
 * a template span is still one scannable string.
 */
function sourceStrings(relativePath: string): string[] {
  const absolutePath = path.join(ROOT, relativePath);
  const sourceText = readFileSync(absolutePath, "utf8");
  const source = ts.createSourceFile(absolutePath, sourceText, ts.ScriptTarget.Latest, true);
  const values: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      values.push(node.text);
    } else if (ts.isTemplateExpression(node)) {
      values.push(
        node.head.text + node.templateSpans.map((span) => `…${span.literal.text}`).join("")
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return values;
}

/**
 * Bare string literals assigned to a model-facing hint field — a property
 * named like `meaningSearchTool` / `preferredTool` / `nextToolName`. Such a
 * value is a single identifier (no whitespace), so the prose ratchet below
 * would skip it, yet the handler splices it into a sentence the model reads.
 */
const HINT_FIELD_RE = /[a-z]Tool(?:Name)?$/u;

function hintFieldToolLiterals(relativePath: string): string[] {
  const absolutePath = path.join(ROOT, relativePath);
  const sourceText = readFileSync(absolutePath, "utf8");
  const source = ts.createSourceFile(absolutePath, sourceText, ts.ScriptTarget.Latest, true);
  const values: string[] = [];
  // The value itself, or a branch of `cond ? a : b` / `a ?? b` / `a || b` —
  // not literals buried in a computation (`["x"].includes(name)` is a flag).
  const collect = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) values.push(node.text);
    else if (ts.isParenthesizedExpression(node)) collect(node.expression);
    else if (ts.isConditionalExpression(node)) {
      collect(node.whenTrue);
      collect(node.whenFalse);
    } else if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    ) {
      collect(node.left);
      collect(node.right);
    }
  };
  const visit = (node: ts.Node) => {
    if (
      (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) &&
      node.initializer &&
      HINT_FIELD_RE.test(node.name.getText(source))
    ) {
      collect(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return values;
}

function productionTsFiles(relativeRoot: string): string[] {
  const absoluteRoot = path.join(ROOT, relativeRoot);
  const files: string[] = [];
  for (const entry of readdirSync(absoluteRoot)) {
    const relative = path.join(relativeRoot, entry);
    const absolute = path.join(ROOT, relative);
    if (statSync(absolute).isDirectory()) files.push(...productionTsFiles(relative));
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts") && !entry.endsWith(".d.ts")) {
      files.push(relative);
    }
  }
  return files;
}

const chatOnlyNames = new Set([
  ...CHAT_PROJECT_ONLY_TOOLS,
  ...CHAT_SURFACE_ARTIFACT_TOOL_SET,
  ...CODE_MODE_NON_CODING_EXCLUSIONS
]);

/**
 * Chat-audience sources. Their strings reach the model only when a chat-only
 * tool is itself offered: a chat tool's own description / handler result /
 * continuation hint, chat artifact routing, chat slash commands, and the
 * chat half of the skill vocabulary (rendered per surface). Naming a
 * chat-only tool (CHAT_PROJECT_ONLY_TOOLS / CHAT_SURFACE_ARTIFACT_TOOL_SET)
 * there is correct. Legacy code frontdoors get no such pass.
 */
const CHAT_AUDIENCE_SOURCE_PREFIXES = [
  "design/artifact-craft-", // chat artifact craft doctrine (chat surface only)
  "agent/composer-command-catalog.ts", // chat slash-command preferredTool hints
  "agent/presentation/renderer-owned-write-policy.ts", // renderer-owned file edits (chat artifact tools)
  "tools/compact-tool-schemas.ts", // per-tool wire descriptions of chat tools
  "skills/skill-tool-vocabulary", // chat rendering of the skill vocabulary card
  "whiteboard/whiteboard-craft.ts", // whiteboard spec doctrine (served by get_artifact_craft, chat only)
  "tools/definitions/artifact-", // chat artifact tool descriptions
  "tools/definitions/chat-project-tools.ts", // chat project tool descriptions
  "tools/definitions/handlers/artifact-", // chat artifact handler results
  "tools/artifact/artifact-html-quality.ts", // quality findings returned to the chat model by the artifact handlers
  "tools/definitions/handlers/document-tool-handlers.ts", // Office renderer results
  "tools/definitions/handlers/document-write-result.ts", // create_document result message
  "tools/definitions/handlers/edit-document-tool-handler.ts", // edit_document results
  "tools/office-edit/", // edit_document op engine (reasons returned to the chat model)
  "tools/definitions/handlers/presentation-tool-handlers.ts", // create_presentation results
  "tools/definitions/handlers/spreadsheet-tool-handlers.ts", // create_spreadsheet results
  "tools/definitions/handlers/project-chat-tool-handlers.ts", // chat project handler results
  "tools/definitions/handlers/project-knowledge-tool-handlers.ts", // chat project knowledge results
  "tools/definitions/handlers/chat-project-document-handlers.ts", // chat project document results
  "tools/definitions/handlers/web-monitor-handler.ts" // web_monitor results (chat-only since D5)
];

/**
 * Exact (source -> name) exceptions for excluded names outside the chat-only
 * set. Each must say why the string cannot reach a code-mode model.
 */
const SOURCE_AUDIENCE_ALLOWLIST = new Set([
  // The working-folder ladder renders each rung only when its tool is offered
  // (`folderLadder(tools)` gates on the live surface), so the name never
  // reaches a model that cannot call it.
  "agent/context-epoch/sources/folder.ts -> edit_document",
  "agent/context-epoch/sources/folder.ts -> search_project_knowledge",
  // The Office-container refusal names edit_document / the create tools only
  // when the live offered set has them (`officeNextStep`).
  "tools/workspace-write/structural-validation.ts -> edit_document",
  // The chat overlay appends this sentence only when the tool is in the offered
  // set, and overlays never run on the code surface.
  "tools/chat-surface-tool-overlays.ts -> get_artifact_craft",
  "tools/chat-surface-tool-overlays.ts -> update_project_instructions",
  // The note under over-long chat project instructions is written only when the
  // workspace has a chat project manifest, the fact that offers this tool.
  "tools/chat-project-instructions.ts -> list_project_documents",
  // The working-folder pre-localization block runs only in chat with a folder and
  // names the search tool only when `offeredToolNames` has it.
  "agent/code-localization.ts -> search_project_knowledge",
  // The design medium entry is the result of `get_artifact_craft` itself and
  // is wired in chat only; the reader's hint appears only when it is wired.
  "design/design-medium-entry.ts -> get_artifact_craft",
  "tools/definitions/handlers/skill-loader-tool-handlers.ts -> get_artifact_craft",
  // A Design preview request (improve, blend) is sent only into a chat or Design
  // session, whose page reference names the tool; the code surface has no preview bar.
  "design/design-requests.ts -> get_artifact_craft",
  // The narrow-edit scope names the artifact frontdoor only for the Design preview and
  // Canvas surfaces (chat); the code viewer's scope names workspace_replace alone.
  "design/design-selection-context.ts -> artifact",
  // The chat cards of the session tools name their chat siblings; code offers all four
  // only through `session`, whose own description names the actions instead.
  "tools/definitions/session-message-tools.ts -> list_sessions",
  "tools/definitions/session-message-tools.ts -> read_session",
  "tools/definitions/session-message-tools.ts -> send_session_message",
  // workspace_search_structural's own description (chat surface) names its chat
  // sibling; code offers both only through workspace_navigate, whose own
  // description names the modes instead.
  "tools/definitions/workspace-symbol-tool-schemas.ts -> search_project_knowledge",
  // The In-context refusal exists only where `in-context-file` grants exist, and
  // only chat projects build them (`inContextFiles` from the chat project's
  // documents); a code workspace has none, so its model never reads the name.
  "tools/definitions/handlers/tool-write-context.ts -> save_project_document"
]);

/**
 * Inbound vocabularies must name foreign host tools: the skill vocabulary and
 * the permission-rule parser (`Bash(npm test:*)` / `WebFetch(domain:…)` in
 * settings files). Neither text reaches the model.
 */
const FOREIGN_VOCABULARY_OWNERS = [
  "skills/skill-tool-vocabulary",
  "permissions/permission-rules",
  "permissions/permission-rule-parse"
];

/**
 * A tool handler's own argument / result error that names the tool it
 * implements ("shell_read requires task_id", "web_collect: path escapes …").
 * It reaches a code-mode model only through a frontdoor delegation, and every
 * delegation runs through `runFrontdoorDelegate` (tools/frontdoor-delegation.ts),
 * which restates the name as the frontdoor call shape — so the exemption holds
 * only when that restatement leaves no unreachable name. A handler no code
 * frontdoor delegates to runs only when its own name is called (chat surface).
 * Steering prose never qualifies.
 */
function isOwnHandlerError(file: string, name: string, text: string): boolean {
  if (!file.startsWith("tools/")) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const own = new RegExp(
    `^(?:(?:Error|Failed):\\s*|Invalid\\s+)?${escaped}(?::|\\s+(?:requires|expects|found|action)\\b)`,
    "u"
  ).test(text.trim());
  if (!own || !(name in FRONTDOOR_DELEGATES)) return own;
  return unreachableReferences(rewriteDelegatedLegacyError(text, name)).length === 0;
}

function isAudienceAllowed(file: string, name: string): boolean {
  if (SOURCE_AUDIENCE_ALLOWLIST.has(`${file} -> ${name}`)) return true;
  return (
    chatOnlyNames.has(name) &&
    CHAT_AUDIENCE_SOURCE_PREFIXES.some((prefix) => file.startsWith(prefix))
  );
}

/** Property names and enum values anywhere in a parameter schema, shape-rendered keys included. */
function schemaNames(value: unknown): Set<string> {
  const names = schemaStringLiterals(value);
  const visit = (child: unknown) => {
    if (!child || typeof child !== "object") return;
    if (Array.isArray(child)) return child.forEach(visit);
    const record = child as Record<string, unknown>;
    const shape =
      typeof record.description === "string" ? record.description.split("Shape: ")[1] : "";
    for (const key of shape?.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\??: /gu) ?? []) names.add(key[1]!);
    if (record.properties && typeof record.properties === "object") {
      for (const key of Object.keys(record.properties)) names.add(key);
    }
    Object.values(record).forEach(visit);
  };
  visit(value);
  return names;
}

/** Identifiers a card presents as parameters: `x`, x=, x[] and the words inside {call shapes}. */
function cardParameterTokens(text: string): string[] {
  const tokens = new Set<string>();
  for (const match of text.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/gu)) tokens.add(match[1]!);
  for (const match of text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)(?:=|\[\])/gu))
    tokens.add(match[1]!);
  for (const call of text.matchAll(/\{([^{}]*)\}/gu)) {
    for (const word of call[1]!.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\??(?=[,:\s}]|$)/gu)) {
      tokens.add(word[1]!);
    }
  }
  return [...tokens].filter((token) => token.length > 2);
}

/**
 * Words a card may use that are not parameters of its own tool: fields of the
 * result, parameters of the tool the card points at, the vocabulary of the
 * foreign host a card translates. Reviewed one by one.
 */
const CARD_FOREIGN_TOKENS: Record<string, readonly string[]> = {
  workspace_read: ["slide", "table", "replace_all"],
  workspace_search: ["grep", "ref"],
  workspace_replace: ["failed_hunk", "failed_index", "matched_indices"],
  workspace_edit_anchored: ["include_anchors"],
  workspace_replace_symbol: ["old_string", "new_string"],
  workspace_browser_verify: ["browser_navigate", "browser_snapshot"],
  shell_exec: ["NO_NOMATCH", "pattern"],
  shell_start: ["task_id", "action"],
  workspace_bootstrap_stack: ["django", "auto"],
  request_user_input: ["choice", "text", "treeSelect", "fileSelect", "form"],
  run_analysis: [
    "file",
    "data_only",
    "dpi",
    "plots",
    "text",
    "units",
    "tables",
    "columns",
    "rows",
    "file_text",
    "read_document"
  ],
  enable_mcp_server: ["mcp__server__tool"],
  search_mcp_tools: ["inputSchema", "schemaDigest", "name", "hint", "status"],
  call_mcp_tool: ["inputSchema", "hint", "code"],
  // The program's own API: a match's fields and the JavaScript it may not use.
  run_mcp_script: ["name", "inputSchema", "message", "require", "eval", "return"],
  web_search: ["goal", "urls", "imageUrl"],
  download_file: ["escalate"]
};

/** A card that says a call is blocked or refused names the code that does it. */
const BLOCK_CLAIM = /(?<!not )\b(?:blocked|refus(?:e|es|ed|al)|forbidden|not allowed)\b/iu;
const CARD_BLOCK_CLAIMS: Record<string, string> = {};

describe("code wire vocabulary inventory", () => {
  it("derives the offered surface from the real builtin and exclusion owners", () => {
    expect(offeredNames).toContain("workplan");
    expect(offeredNames).toContain("shell_task");
    expect(offeredNames).toContain("workspace_revert");
    expect(offeredNames.filter((name) => CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(name))).toEqual(
      []
    );
  });

  it("never advertises an excluded tool name before or after wire-schema compaction", () => {
    const surfaces = [
      ["registry", offeredTools],
      ["frozen-wire", frozenOfferedTools]
    ] as const;
    const failures = surfaces.flatMap(([stage, tools]) =>
      tools.flatMap((tool) => {
        const acceptedLiterals = schemaStringLiterals(tool.function.parameters);
        const hits = excludedNames.filter(
          (name) =>
            !acceptedLiterals.has(name) &&
            descriptions(tool.function).some((description) =>
              WORD_LIKE_TOOL_NAME.test(name)
                ? unreachableReferences(description).includes(name)
                : description.includes(name)
            )
        );
        return hits.map((name) => `${stage}: ${tool.function.name} -> ${name}`);
      })
    );
    expect(failures).toEqual([]);
  });

  it("keeps compact workspace_replace copy aligned with the registry's atomic batch contract", () => {
    const registryTool = offeredTools.find((tool) => tool.function.name === "workspace_replace");
    const wireTool = frozenOfferedTools.find((tool) => tool.function.name === "workspace_replace");
    const registryDescription = registryTool?.function.description;
    const wireDescription = wireTool?.function.description;
    const registryParameters = registryTool?.function.parameters as
      { properties?: Record<string, { type?: string; description?: string }> } | undefined;
    const wireParameters = wireTool?.function.parameters as
      { properties?: Record<string, { type?: string; description?: string }> } | undefined;
    const registryPatchDescription = registryParameters?.properties?.patch?.description;

    expect(registryDescription).toMatch(/all batches are atomic/i);
    expect(registryDescription).toMatch(/edits\[\].*failed_index/i);
    expect(registryDescription).toMatch(
      /patch hunk failures report failed_hunk, not failed_index/i
    );
    expect(wireDescription).toMatch(/all batches are atomic/i);
    expect(wireDescription).toMatch(/miss writes nothing/i);
    expect(wireDescription).not.toMatch(/commits the prefix|retry failed_index only/i);
    expect(registryPatchDescription).toContain("*** Begin Patch");
    expect(registryPatchDescription).toContain("*** Add File: path");
    expect(registryPatchDescription).toContain("*** Delete File: path");
    expect(registryPatchDescription).toContain("*** Update File: path");
    expect(registryPatchDescription).toContain("@@");
    expect(registryPatchDescription).toContain("failed_hunk");
    expect(wireParameters?.properties?.patch?.type).toBe("string");
    expect(wireDescription).toContain("*** Begin Patch");
    expect(wireDescription).toContain("*** Add File: path");
    expect(wireDescription).toContain("*** Delete File: path");
    expect(wireDescription).toContain("*** Update File: path");
    expect(wireDescription).toContain("@@ hunks");
    expect(wireDescription).toContain("failed_hunk, not failed_index");
    expect(wireDescription).toMatch(/edits\[\].*failed_index/i);
  });

  it("names only parameters its own schema has, in the registry card and on the wire", () => {
    const failures = [
      ["registry", offeredTools],
      ["frozen-wire", frozenOfferedTools]
    ].flatMap(([stage, tools]) =>
      (tools as typeof offeredTools).flatMap((tool) => {
        const own = schemaNames(tool.function.parameters);
        const allowed = new Set(CARD_FOREIGN_TOKENS[tool.function.name] ?? []);
        const text = typeof tool.function.description === "string" ? tool.function.description : "";
        return cardParameterTokens(text)
          .filter((token) => !own.has(token) && !allowed.has(token) && !offeredNameSet.has(token))
          .map((token) => `${String(stage)}: ${tool.function.name} -> ${token}`);
      })
    );
    expect(failures).toEqual([]);
  });

  it("claims a block or refusal in a card only where reviewed code does it", () => {
    const claims = offeredTools
      .flatMap((tool) => descriptions(tool.function).map((text) => [tool.function.name, text]))
      .filter(([, text]) => BLOCK_CLAIM.test(text!))
      .map(([name]) => name!);
    const unreviewed = [...new Set(claims)].filter((name) => !(name in CARD_BLOCK_CLAIMS));
    expect(unreviewed).toEqual([]);
    for (const [name, file] of Object.entries(CARD_BLOCK_CLAIMS)) {
      expect(offeredNameSet.has(name)).toBe(true);
      expect(existsSync(path.join(ROOT, file))).toBe(true);
    }
  });

  it("maps every imported-skill tool target onto a name offered by code mode", () => {
    const failures = CLAUDE_TOOL_VOCABULARY.flatMap(([foreign, target]) => {
      const mapped = mapInboundToolName(foreign, { availableToolNames: offeredNames });
      return offeredNameSet.has(mapped) || dynamicallyOfferedNames.has(mapped)
        ? []
        : [`${foreign} -> ${target} -> ${mapped}`];
    });
    expect(failures).toEqual([]);
  });

  it("renders code-mode prompts and every RecoveryMode builder without unreachable calls", () => {
    const summary = "root: /tmp/mokun-code-wire\nproject: code";
    const b = {
      ...recoveryModeBuilders,
      ...recoveryModeEditBuilders,
      ...recoveryModeStreamBuilders
    };
    // One row per exported RecoveryMode builder; the coverage assertion below
    // fails when a new builder lands without being rendered here.
    const renders: Record<string, () => RecoveryModeState[]> = {
      buildExploreRecoveryMode: () =>
        (["change", "investigate"] as const).map((goal) => b.buildExploreRecoveryMode(4, goal)),
      buildPrecisionEditRecoveryMode: () =>
        (["replace", "whole", "hashline"] as const).flatMap((format) => [
          b.buildPrecisionEditRecoveryMode("src/app.ts", format),
          b.buildPrecisionEditRecoveryMode(undefined, format)
        ]),
      buildMatchMissStreakRecoveryMode: () => [
        b.buildMatchMissStreakRecoveryMode("src/app.ts"),
        b.buildMatchMissStreakRecoveryMode("src/app.ts", { hasSuggestedOldString: true })
      ],
      buildWriteRecoveryMode: () => [
        b.buildWriteRecoveryMode("src/app.ts"),
        b.buildWriteRecoveryMode(undefined)
      ],
      buildTextOnlyPlanRecoveryMode: () => [b.buildTextOnlyPlanRecoveryMode("narrated a plan")],
      buildChatContinuationRecoveryMode: () => [b.buildChatContinuationRecoveryMode()],
      buildCutAnswerRecoveryMode: () => [
        b.buildCutAnswerRecoveryMode({ toolCallAllowed: true }),
        b.buildCutAnswerRecoveryMode({ toolCallAllowed: false })
      ],
      buildFailureRecoveryMode: () => [
        b.buildFailureRecoveryMode("tests failed", { subjectPaths: ["src/app.ts"] })
      ],
      buildProviderRetryRecoveryMode: () => [b.buildProviderRetryRecoveryMode("provider 500")],
      buildTransportRetryRecoveryMode: () => [b.buildTransportRetryRecoveryMode("socket reset")],
      buildWriteChurnRecoveryMode: () => [
        b.buildWriteChurnRecoveryMode(
          "An earlier edit was undone.",
          ["src/app.ts"],
          "writes since the last passing verification"
        )
      ],
      buildToolCycleRecoveryMode: () => [
        b.buildToolCycleRecoveryMode("cycle", ["workspace_read"], true),
        b.buildToolCycleRecoveryMode("cycle", ["workspace_read"], false)
      ],
      buildNoMutateToolCycleRecoveryMode: () => [
        b.buildNoMutateToolCycleRecoveryMode("cycle", ["workspace_read"])
      ],
      buildRepetitionRetryRecoveryMode: () => [
        b.buildRepetitionRetryRecoveryMode({ answerAllowed: false }),
        b.buildRepetitionRetryRecoveryMode({ answerAllowed: true })
      ],
      buildStreamRetryRecoveryMode: () => [b.buildStreamRetryRecoveryMode("stream cut")],
      buildOpenWorkRecoveryMode: () => [
        b.buildOpenWorkRecoveryMode(["todo 1"]),
        b.buildOpenWorkRecoveryMode(["todo 1"], { reconciliationAvailable: true })
      ],
      buildDeliverableFidelityRecoveryMode: () => [
        b.buildDeliverableFidelityRecoveryMode(["report.md"])
      ],
      buildVerificationBlockedRecoveryMode: () => [
        b.buildVerificationBlockedRecoveryMode("verify failed", { subjectPaths: ["src/app.ts"] })
      ],
      buildBackgroundWaitRecoveryMode: () => [
        b.buildBackgroundWaitRecoveryMode([{ id: "task-1", status: "running" }])
      ],
      buildPendingBackgroundWorkRecoveryMode: () => [
        b.buildPendingBackgroundWorkRecoveryMode([{ id: "task-1", status: "running" }])
      ],
      buildVerifyThrashRecoveryMode: () => [
        buildVerifyThrashRecoveryMode(),
        buildVerifyThrashRecoveryMode({ ladderSatisfied: true, htmlPath: "index.html" })
      ],
      buildArtifactWriteRecoveryMode: () => [
        buildArtifactWriteRecoveryMode(),
        buildArtifactWriteRecoveryMode({ skillOwnsOutput: true, workspaceRoot: "/tmp/mokun" })
      ],
      buildCreateOnExistingRecoveryMode: () => [buildCreateOnExistingRecoveryMode("src/app.ts")],
      buildRejectedModelOutputRecoveryMode: () => [
        buildRejectedModelOutputRecoveryMode(["workspace_write"]),
        buildRejectedModelOutputRecoveryMode([]),
        buildRejectedModelOutputRecoveryMode([], { answerAllowed: true })
      ],
      buildStreamWritePathRecoveryMode: () => [
        buildStreamWritePathRecoveryMode(),
        ...(
          ["skill_artifact_scope", "skill_package_scope", "skill_deliverable_scope"] as const
        ).map((guardId) =>
          buildStreamWritePathRecoveryMode({
            action: "abort",
            guardId,
            message: "outside scope",
            path: "artifacts/deck.html",
            toolName: "workspace_create"
          })
        )
      ],
      buildDiscoveryCraftRecoveryMode: () => [
        buildDiscoveryCraftRecoveryMode("src/routes/*", offeredNames),
        buildDiscoveryCraftRecoveryMode("", offeredNames)
      ],
      buildWriteCompletionRecoveryMode: () =>
        (
          ["chunked_create_append", "read_then_replace", "run_analysis", "artifact"] as const
        ).flatMap((kind) =>
          (["truncated", "create_exists"] as const).map((reason) =>
            buildWriteCompletionRecoveryMode({
              kind,
              reason,
              path: "src/app.ts",
              toolName: "workspace_create"
            })
          )
        )
    };
    // Every exported RecoveryMode builder in any production module must be
    // rendered here — a builder that lives outside recovery-mode-builders.ts
    // is still model-facing steering.
    const exportedBuilders = [
      ...new Set(
        productionTsFiles(".").flatMap((file) =>
          exportedRecoveryModeBuilders(readFileSync(path.join(ROOT, file), "utf8"), file)
        )
      )
    ].sort();
    expect(Object.keys(renders).sort()).toEqual(exportedBuilders);

    const failures = Object.entries(renders).flatMap(([builder, render]) =>
      render().flatMap((state) => {
        const text = buildRecoveryModeMessage(state, { steering: "verbose" });
        return [...unreachableReferences(text), ...foreignHostReferences(text)].map(
          (name) => `${builder} -> ${name}`
        );
      })
    );
    const allDialects = {
      claudeTools: true,
      mcpDialect: true,
      playwrightMcp: true,
      officeRuntime: true,
      smitheryCli: true
    };
    const skillText = buildSkillToolVocabularyCard(allDialects, "code");
    const prompts = [
      skillText,
      ...(["replace", "whole", "hashline"] as const).map((preferredEditFormat) =>
        buildSystemPrompt({
          workspaceSummary: summary,
          cavemanLevel: "off",
          preferredEditFormat
        })
      )
    ].join("\n");
    expect([...new Set(failures), ...unreachableReferences(prompts)]).toEqual([]);
  });

  it("ratchets every production source string against excluded call vocabulary", () => {
    const files = productionTsFiles(".");
    const hits = files.flatMap((file) =>
      sourceStrings(file)
        .filter(isProse)
        .flatMap((text) =>
          unreachableReferences(text)
            .filter((name) => !isOwnHandlerError(file, name, text))
            .map((name) => ({ file, name }))
        )
    );
    const failures = hits
      .filter(({ file, name }) => !isAudienceAllowed(file, name))
      .map(({ file, name }) => `${file} -> ${name}`);
    expect(Array.from(new Set(failures)).sort()).toEqual([]);

    // The allowlists ratchet too: a stale exception or prefix must be deleted.
    const liveHits = new Set(hits.map(({ file, name }) => `${file} -> ${name}`));
    expect([...SOURCE_AUDIENCE_ALLOWLIST].filter((entry) => !liveHits.has(entry))).toEqual([]);
    expect(
      CHAT_AUDIENCE_SOURCE_PREFIXES.filter(
        (prefix) => !files.some((file) => file.startsWith(prefix))
      )
    ).toEqual([]);
  });

  it("ratchets bare tool-name literals in model-facing hint fields", () => {
    const failures = productionTsFiles(".").flatMap((file) =>
      hintFieldToolLiterals(file)
        .filter((value) => excludedNames.includes(value))
        .filter((name) => !isAudienceAllowed(file, name))
        .map((name) => `${file} -> ${name}`)
    );
    expect(Array.from(new Set(failures)).sort()).toEqual([]);
  });

  it("never names another host's tools in descriptions or source strings", () => {
    const descriptionHits = BUILTIN_TOOLS.flatMap((tool) =>
      descriptions(tool.function).flatMap((text) =>
        foreignHostReferences(text).map((hit) => `description ${tool.function.name} -> ${hit}`)
      )
    );
    const sourceHits = productionTsFiles(".")
      .filter((file) => !FOREIGN_VOCABULARY_OWNERS.some((prefix) => file.startsWith(prefix)))
      .flatMap((file) =>
        sourceStrings(file).flatMap((text) =>
          foreignHostReferences(text).map((hit) => `${file} -> ${hit}`)
        )
      );
    expect(Array.from(new Set([...descriptionHits, ...sourceHits])).sort()).toEqual([]);
  });
});
