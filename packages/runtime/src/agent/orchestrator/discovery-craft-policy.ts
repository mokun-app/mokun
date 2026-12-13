/**
 * Discovery-craft plane — correct *use* of high-rung locate tools.
 *
 * Surface pinning puts knowledge/structural on the wire; efficiency steers away
 * from ls/blind-read. This plane covers the remaining class: the model *calls*
 * structural/search but with the wrong input shape (path as AST pattern,
 * text-grep when the ask is WHAT-not-WHERE).
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import { delegatedToolName, navigationToolMention } from "../../tools/tool-selectors.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import {
  PATTERN_SHAPE_CODE,
  classifyStructuralPattern
} from "../../tools/structural-pattern-craft.js";
import { parseJsonLenient } from "../../tools/json-repair.js";
import {
  looksLikeShellFileReadCommand,
  shellFileDumpTargetsWorkspace
} from "../../tools/shell-file-read-policy.js";
import { isToolResultClearSuccess } from "../tool-result-outcome.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export {
  classifyStructuralPattern,
  formatStructuralPatternRejection
} from "../../tools/structural-pattern-craft.js";

const SHELL_RUN_TOOLS = new Set(["shell_exec", "shell_start"]);

export function shellCommandFromToolCall(toolCall: ProviderToolCall): string | undefined {
  if (!SHELL_RUN_TOOLS.has(toolCall.function.name)) return undefined;
  const parsed = parseNormalizedToolArguments(toolCall.function.arguments, {
    toolName: toolCall.function.name
  });
  return typeof parsed.command === "string" ? parsed.command : undefined;
}

export function structuralPatternFromToolCall(toolCall: ProviderToolCall): string | undefined {
  if (
    delegatedToolName(toolCall.function.name, toolCall.function.arguments) !==
    "workspace_search_structural"
  ) {
    return undefined;
  }
  const parsed = parseNormalizedToolArguments(toolCall.function.arguments, {
    toolName: toolCall.function.name
  });
  const value = parsed.pattern ?? parsed.query;
  return typeof value === "string" ? value : undefined;
}

/**
 * THE definition of "high rung" — one module owns it. A second set would let a
 * recovery mode advertise an exit its own gate rejects. Everything below is
 * derived from this one set.
 */
export const HIGH_RUNG_DISCOVERY_TOOL_NAMES = [
  "workspace_navigate",
  "search_project_knowledge",
  "workspace_search_structural",
  "workspace_find_references",
  "workspace_read_symbol",
  "workspace_read_skeleton"
] as const;

export function isHighRungDiscoveryToolName(toolName: string): boolean {
  if ((HIGH_RUNG_DISCOVERY_TOOL_NAMES as readonly string[]).includes(toolName)) return true;
  return toolName.includes("codegraph");
}

export interface HighRungCallOptions {
  /**
   * Tools actually on the surface. When NO true high-rung tool is registered, a
   * targeted `workspace_search` is accepted as the exit: the plane is called
   * "efficiency", not "prohibition", and one aimed text search already beats the
   * `ls` loops it exists to stop. Without this the gate could demand a call the
   * model had no way to make.
   */
  registryToolNames?: readonly string[] | undefined;
}

function searchQueryFromToolCall(toolCall: ProviderToolCall): string | undefined {
  const parsed = parseNormalizedToolArguments(toolCall.function.arguments, {
    toolName: toolCall.function.name
  });
  const value = parsed.query ?? parsed.pattern;
  return typeof value === "string" ? value : undefined;
}

/** True high-rung locate — structural only counts when the pattern is craft-valid. */
export function isEffectiveHighRungDiscoveryCall(
  toolCall: ProviderToolCall,
  options: HighRungCallOptions = {}
): boolean {
  const name = delegatedToolName(toolCall.function.name, toolCall.function.arguments);
  // A frontdoor call that did not resolve (missing / unknown `mode`) locates
  // nothing — it fails at the handler, so it never satisfies the gate.
  if (name === "workspace_navigate") return false;
  if (name === "workspace_search_structural") {
    const pattern = structuralPatternFromToolCall(toolCall);
    if (pattern === undefined) return false;
    return classifyStructuralPattern(pattern) === "ok";
  }
  if (isHighRungDiscoveryToolName(name)) return true;
  if (name === "workspace_search" && options.registryToolNames) {
    if (highRungDiscoveryAvailable(options.registryToolNames)) return false;
    // A search with no query is not a locate attempt, it is noise.
    return (searchQueryFromToolCall(toolCall) ?? "").trim().length > 0;
  }
  return false;
}

/**
 * The locate tools that are BOTH registered and accepted by the gate, in
 * preference order. Recovery modes name these and nothing else, so every tool a
 * block message advertises satisfies the predicate that enforces it.
 * Empty means the gate has no exit and must not be armed.
 */
export function resolveHighRungExitTools(
  registryToolNames: readonly string[] | undefined
): string[] {
  if (!registryToolNames) return [...HIGH_RUNG_DISCOVERY_TOOL_NAMES];
  const registered = new Set(registryToolNames);
  const exits = HIGH_RUNG_DISCOVERY_TOOL_NAMES.filter((name) => registered.has(name));
  const codegraph = registryToolNames.filter((name) => name.includes("codegraph"));
  const all = [...exits, ...codegraph];
  // Fallback lane: without a true high-rung tool, a targeted text search is the
  // exit — and then it is the only thing we are allowed to advertise.
  if (all.length === 0 && registered.has("workspace_search")) return ["workspace_search"];
  return all;
}

/** Human-readable exit condition built from the tools that actually qualify. */
export function formatHighRungExitCondition(exitTools: readonly string[]): string {
  if (exitTools.length === 0) {
    return "no high-rung locate tool is on the surface";
  }
  const list = exitTools.map((name) => `\`${name}\``).join(", ");
  return `call one of ${list} to locate — then read or act on the hits`;
}

export function highRungDiscoveryAvailable(toolNames: readonly string[]): boolean {
  return toolNames.some((name) => isHighRungDiscoveryToolName(name));
}

/** Recovery modes whose exit is a real high-rung locate call. */
export function requiresHighRungDiscovery(mode: RecoveryModeState | null | undefined): boolean {
  return mode?.requiredNextAction === "use_high_rung_discovery";
}

export function buildDiscoveryCraftRecoveryMode(
  pattern: string,
  registryToolNames?: readonly string[]
): RecoveryModeState {
  const preview = pattern.trim().slice(0, 80);
  const exitTools = resolveHighRungExitTools(registryToolNames);
  const structural = navigationToolMention(
    "structural",
    registryToolNames ? { registryToolNames } : {}
  );
  return {
    kind: "discovery_craft",
    summary: preview
      ? `${structural} was called with a non-AST pattern (${JSON.stringify(preview)}).`
      : `${structural} was called with a non-AST pattern.`,
    requiredNextAction: "use_high_rung_discovery",
    exitCondition: `${formatHighRungExitCondition(exitTools)} — a structural pattern must be a real AST shape ($NAME / $$$), never a path or route`,
    forbiddenPatterns: [
      "retrying structural search with another path, route, or bare phrase",
      "mass-reading files to compensate for an unusable structural pattern",
      "dumping files with shell cat/head/tail instead of high-rung locate"
    ],
    allowedToolFamilies: ["grounding search", "structural search", "graph explore"],
    suggestedTools: exitTools,
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.rejectedStructuralPattern
  };
}

/** Best-effort: does a shell dump command mention a workspace-relative path? */
export function shellCommandMentionsPath(command: string, relativePath: string): boolean {
  const norm = normalizeWorkspaceRelPath(relativePath);
  if (!norm) return false;
  if (command.includes(norm)) return true;
  const base = norm.split("/").pop() ?? "";
  return base.length > 3 && command.includes(base);
}

/** True when a tool result is a structural craft rejection: the handler's `error_code`. */
export function isDiscoveryCraftRejectionContent(content: string): boolean {
  // Cheap pre-filter: only the handler's own JSON can carry the code.
  if (!content.includes(PATTERN_SHAPE_CODE)) return false;
  const parsed = parseJsonLenient(content.trim(), { extractFromProse: true, expectRoot: "object" });
  return (
    parsed.ok && (parsed.value as Record<string, unknown> | null)?.error_code === PATTERN_SHAPE_CODE
  );
}

/**
 * Did this result satisfy the armed high-rung episode?
 *
 * `registryToolNames` is required for the fallback lane to close: when no true
 * high-rung tool is registered, `resolveHighRungExitTools` advertises
 * `workspace_search` and the pre-guard accepts it. Evaluating
 * `isEffectiveHighRungDiscoveryCall` without the registry would leave the very
 * exit the harness offered unable to clear the episode: the mode stays armed
 * and every follow-up `workspace_read` on the search hits is blocked again.
 */
export function clearsHighRungDiscoveryRecovery(
  toolName: string,
  content: string,
  toolCall?: ProviderToolCall,
  registryToolNames?: readonly string[],
  options?: { workspaceRoot?: string }
): boolean {
  if (isDiscoveryCraftRejectionContent(content)) return false;

  // Skill / host package work lives outside the workspace locate plane. A
  // successful read there proves the target was never high-rung's to serve —
  // clear so later shell dumps of the same package are not deferred forever.
  if (toolName === "read_skill_file" && isToolResultClearSuccess(content)) return true;

  if (
    (toolName === "shell_exec" || toolName === "shell_start") &&
    options?.workspaceRoot &&
    toolCall &&
    isToolResultClearSuccess(content)
  ) {
    const command = shellCommandFromToolCall(toolCall);
    if (
      command &&
      looksLikeShellFileReadCommand(command) &&
      !shellFileDumpTargetsWorkspace(command, options.workspaceRoot)
    ) {
      return true;
    }
  }

  const effectiveName = toolCall
    ? delegatedToolName(toolName, toolCall.function.arguments)
    : toolName;
  const isHighRungName =
    (toolCall && isEffectiveHighRungDiscoveryCall(toolCall, { registryToolNames })) ||
    effectiveName === "search_project_knowledge" ||
    toolName.includes("codegraph") ||
    effectiveName === "workspace_find_references" ||
    effectiveName === "workspace_read_symbol" ||
    effectiveName === "workspace_read_skeleton";
  if (!isHighRungName) return false;

  // Envelope-only failure check — never substring-scan dumps for `"success": false`.
  return isToolResultClearSuccess(content);
}
