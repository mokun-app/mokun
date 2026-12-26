/**
 * Stream-time write-path policy — abort generation once a closed `path` is
 * known to violate workspace airlocks (skill owns_output → no artifacts/,
 * skill package read-only, …).
 *
 * Class of waste: models stream a full `workspace_create` with a wrong path and
 * only learn after the entire content is generated. Path usually appears first
 * in the JSON args (`{"path":"…","content":"…"}`); peeking the closed string
 * lets the harness cut the stream and inject the same BLOCKED recovery used by
 * post-call pre-guards — token rescue when args actually stream.
 *
 * Authoritative full-JSON path checks remain in turn/tool-call/per-call-guards.ts.
 * This plane is an early deny only.
 */

import { extractWritePathsFromArgs, toolCallWritesFiles } from "../../../tools/tool-effects.js";
import {
  buildSkillArtifactRefusal,
  buildSkillOffScopeDeliverableRefusal,
  buildSkillPackageWriteRefusal,
  shouldBlockSkillArtifactWrite,
  shouldBlockSkillOffScopeDeliverableWrite,
  shouldBlockSkillPackageWrite,
  type SkillWorkspacePolicy
} from "../../../skills/skill-workspace-policy.js";
import { renderBlockedRefusal } from "../../policy/steering-render.js";
import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";

export interface StreamWritePathPolicyContext {
  skillWorkspacePolicy?: SkillWorkspacePolicy;
}

export type StreamWritePathVerdict =
  | { action: "continue" }
  | {
      action: "abort";
      guardId: "skill_artifact_scope" | "skill_package_scope" | "skill_deliverable_scope";
      message: string;
      path: string;
      toolName: string;
    };

/** Unescape a JSON string body (contents between quotes). */
export function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
}

/**
 * Peek a closed `"path": "…"` value from partial tool arguments.
 * Returns undefined until the path string is fully closed.
 */
export function peekClosedPathFromPartialArgs(partialArgs: string): string | undefined {
  if (!partialArgs) return undefined;
  // Prefer the first top-level-ish "path" key; require a closed string.
  const match = partialArgs.match(/"path"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (!match?.[1]) return undefined;
  const path = unescapeJsonString(match[1]).trim();
  return path || undefined;
}

const CLOSED_STRING_PAIR = /"([A-Za-z_]\w*)"\s*:\s*"((?:\\.|[^"\\])*)"/g;

/** Every fully streamed `"key": "value"` string of partial arguments (first occurrence per key). */
function closedStringArguments(partialArgs: string): Record<string, string> {
  const args: Record<string, string> = {};
  for (const match of partialArgs.matchAll(CLOSED_STRING_PAIR)) {
    if (!(match[1]! in args)) args[match[1]!] = unescapeJsonString(match[2]!).trim();
  }
  return args;
}

/**
 * The write target a call has revealed so far, read through the same per-call
 * effects the guards use: `read_skill_file` writes to `to` and only reads `path`.
 */
function peekClosedWriteTarget(toolName: string, partialArgs: string): string | undefined {
  const args = closedStringArguments(partialArgs);
  if (!toolCallWritesFiles(toolName, args)) return undefined;
  return extractWritePathsFromArgs(toolName, args)[0] || args.path || undefined;
}

/**
 * Evaluate stream-time write-path policy for one tool call's partial args.
 */
export function evaluateStreamWritePath(
  toolName: string,
  partialArgs: string,
  ctx: StreamWritePathPolicyContext
): StreamWritePathVerdict {
  const path = peekClosedWriteTarget(toolName, partialArgs);
  if (!path) return { action: "continue" };
  return evaluateWriteTarget(toolName, path, ctx);
}

function evaluateWriteTarget(
  toolName: string,
  path: string,
  ctx: StreamWritePathPolicyContext
): StreamWritePathVerdict {
  const skillPolicy = ctx.skillWorkspacePolicy;
  if (shouldBlockSkillArtifactWrite(path, skillPolicy)) {
    return {
      action: "abort",
      guardId: "skill_artifact_scope",
      message: renderBlockedRefusal(buildSkillArtifactRefusal(skillPolicy)),
      path,
      toolName
    };
  }
  if (shouldBlockSkillPackageWrite(path, skillPolicy)) {
    return {
      action: "abort",
      guardId: "skill_package_scope",
      message: renderBlockedRefusal(buildSkillPackageWriteRefusal(skillPolicy)),
      path,
      toolName
    };
  }
  if (shouldBlockSkillOffScopeDeliverableWrite(path, skillPolicy)) {
    return {
      action: "abort",
      guardId: "skill_deliverable_scope",
      message: renderBlockedRefusal(buildSkillOffScopeDeliverableRefusal(path, skillPolicy)),
      path,
      toolName
    };
  }
  return { action: "continue" };
}

/**
 * Scan accumulated (possibly incomplete) tool calls; return the first abort.
 * `settled` holds the call indices whose write target was already found and
 * judged: the path argument is fixed once closed, so those calls are not
 * re-scanned on later chunks (the args grow per chunk, a rescan is O(args)).
 */
export function evaluateStreamWritePaths(
  toolCalls: Array<{ function?: { name?: string; arguments?: string } } | null | undefined>,
  ctx: StreamWritePathPolicyContext,
  settled?: Set<number>
): StreamWritePathVerdict {
  for (const [index, call] of toolCalls.entries()) {
    if (settled?.has(index)) continue;
    const name = call?.function?.name?.trim();
    if (!name) continue;
    const path = peekClosedWriteTarget(name, call?.function?.arguments ?? "");
    if (!path) continue;
    const verdict = evaluateWriteTarget(name, path, ctx);
    if (verdict.action === "abort") return verdict;
    settled?.add(index);
  }
  return { action: "continue" };
}

/**
 * RecoveryMode for a write cut mid-stream on a forbidden path. `abort` is
 * absent only when the stream handler lost the verdict — the contract then
 * names the redirect generically.
 */
export function buildStreamWritePathRecoveryMode(
  abort?: Extract<StreamWritePathVerdict, { action: "abort" }>
): RecoveryModeState {
  return {
    kind: "stream_retry",
    summary: abort
      ? `Generation stopped: \`${abort.toolName}\` targeted the forbidden path \`${abort.path}\` while its arguments were streaming. ${abort.message}`
      : "Generation stopped: a write tool targeted a forbidden path while its arguments were streaming.",
    requiredNextAction: "retry_deliverable_tool",
    exitCondition:
      "the write tool is called again with the redirected path before any content streams",
    forbiddenPatterns: ["retrying the same path"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.streamCutWrite
  };
}
