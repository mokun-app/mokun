/**
 * The finish_reason=length gate on write tools: which cut calls still run
 * (parseable or repaired payloads), which are held back, and the strategy the
 * recovery arms. Also the lenient reading of a cut call's arguments.
 */

import { existsSync } from "node:fs";
import { resolve as resolvePath, sep } from "node:path";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { parseJsonLenient } from "../../dialect/json-repair.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  isWriteCompletionCall,
  resolveWriteCompletionStrategy,
  writeCompletionToolName,
  type WriteCompletionStrategy
} from "./write-completion-policy.js";

/** True when streamed bytes already parse as a JSON object (not jsonrepair). */
export function writeArgsParseNatively(argumentsJson: string): boolean {
  try {
    return isRecord(JSON.parse(argumentsJson));
  } catch (error) {
    noteSuppressedError("truncated-write-gate.writeArgsParseNatively", error, "probe");
    return false;
  }
}

/**
 * Path from write-tool args, including truncated JSON where `"path"` landed
 * before the token limit cut the content string.
 */
export function extractWritePathLenient(argumentsJson: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(argumentsJson);
  } catch {
    parsed = undefined;
  }
  if (isRecord(parsed) && typeof parsed.path === "string" && parsed.path.trim()) {
    return parsed.path.trim();
  }
  const repaired = parseJsonLenient(argumentsJson, {
    extractFromProse: true,
    expectRoot: "object"
  });
  if (repaired.ok && isRecord(repaired.value) && typeof repaired.value.path === "string") {
    const path = repaired.value.path.trim();
    if (path) return path;
  }
  const match = /"path"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(argumentsJson);
  const raw = match?.[1];
  if (!raw) return undefined;
  try {
    const decoded = JSON.parse(`"${raw}"`) as string;
    return decoded.trim() || undefined;
  } catch {
    return raw.trim() || undefined;
  }
}

export function isExecutableWritePayload(toolName: string, args: Record<string, unknown>): boolean {
  switch (toolName) {
    case "workspace_create":
    case "workspace_append":
      return (
        typeof args.path === "string" &&
        args.path.trim().length > 0 &&
        (typeof args.content === "string" ||
          (toolName === "workspace_append" &&
            typeof args.from === "string" &&
            args.from.trim().length > 0))
      );
    case "workspace_replace":
      if (Array.isArray(args.edits) && args.edits.length > 0) return true;
      return (
        typeof args.path === "string" &&
        args.path.trim().length > 0 &&
        typeof args.new_string === "string"
      );
    case "create_artifact":
    case "update_artifact":
      return (
        typeof args.content === "string" ||
        typeof args.html === "string" ||
        typeof args.body === "string"
      );
    default:
      return false;
  }
}

/**
 * Native or jsonrepair-closed args with the fields the write handler needs.
 * Truncated CSS/HTML that jsonrepair can close is a first chunk, not a drop.
 */
export function isExecutableWriteToolCall(toolName: string, argumentsJson: string): boolean {
  const call = { function: { name: toolName, arguments: argumentsJson } };
  if (!isWriteCompletionCall(call)) return false;
  const repaired = parseJsonLenient(argumentsJson, {
    extractFromProse: true,
    expectRoot: "object"
  });
  if (!repaired.ok || !isRecord(repaired.value)) return false;
  return isExecutableWritePayload(writeCompletionToolName(call), repaired.value);
}

/** True when `relative` names a file inside `workspaceRoot` that exists on disk. */
export function writePathExistsOnDisk(workspaceRoot: string, relative: string): boolean {
  if (!relative.trim()) return false;
  try {
    const root = resolvePath(workspaceRoot);
    const target = resolvePath(root, relative);
    if (target !== root && !target.startsWith(`${root}${sep}`)) return false;
    return existsSync(target);
  } catch (error) {
    noteSuppressedError("truncated-write-gate.writePathExistsOnDisk", error, "probe");
    return false;
  }
}

/**
 * A cut prefix may only add bytes (a new file's first chunk, an append). Where it
 * would take the place of bytes already there — a create over an existing file,
 * a replace's half `new_string`, an artifact rewrite — it never runs.
 */
function cutPrefixReplacesExisting(toolName: string, pathExists: boolean): boolean {
  if (toolName === "workspace_replace" || toolName === "update_artifact") return true;
  return toolName === "workspace_create" && pathExists;
}

export type TruncatedWriteGateDecision =
  | {
      action: "execute";
      toolCallsToKeep: ProviderToolCall[];
      /** A cut prefix landed, or a cut call was held back — arm `strategy`'s recovery. */
      steer: boolean;
      strategy: WriteCompletionStrategy;
    }
  | {
      action: "retry";
      strategy: WriteCompletionStrategy;
    }
  | { action: "none" };

/** Cut write calls whose arguments only parse after repair, minus those already valid. */
function salvageRawWrites(
  rawWrites: readonly ProviderToolCall[],
  executableFromValid: readonly ProviderToolCall[]
): ProviderToolCall[] {
  const salvaged: ProviderToolCall[] = [];
  for (const tc of rawWrites) {
    if (executableFromValid.some((entry) => entry.id === tc.id)) continue;
    if (!isExecutableWriteToolCall(tc.function.name, tc.function.arguments)) continue;
    const repaired = parseJsonLenient(tc.function.arguments, {
      extractFromProse: true,
      expectRoot: "object"
    });
    if (!repaired.ok) continue;
    salvaged.push({
      ...tc,
      function: { ...tc.function, arguments: repaired.text }
    });
  }
  return salvaged;
}

/**
 * finish_reason=length on a write: keep parseable (incl. repaired) calls so
 * the already-generated payload lands. Drop+retry of that dump is the stall —
 * except where a cut prefix would replace existing bytes (`cutPrefixReplacesExisting`).
 */
export function resolveTruncatedWriteGate(input: {
  validToolCalls: readonly ProviderToolCall[];
  rawToolCalls: readonly ProviderToolCall[];
  pathExists: (relative: string) => boolean;
  sessionHasFile: (relative: string) => boolean;
  usesArtifactTool: boolean;
  hasDataAnalysisPath: boolean;
  artifactRecovery?: { skillOwnsOutput?: boolean; workspaceRoot?: string };
}): TruncatedWriteGateDecision {
  const rawWrites = input.rawToolCalls.filter(isWriteCompletionCall);
  const validWrites = input.validToolCalls.filter(isWriteCompletionCall);
  if (rawWrites.length === 0 && validWrites.length === 0) {
    return { action: "none" };
  }

  const executableFromValid = validWrites.filter((tc) =>
    isExecutableWriteToolCall(tc.function.name, tc.function.arguments)
  );
  const salvagedFromRaw = salvageRawWrites(rawWrites, executableFromValid);
  const existsFor = (tc: ProviderToolCall): boolean => {
    const target = extractWritePathLenient(tc.function.arguments);
    return Boolean(target) && (input.pathExists(target!) || input.sessionHasFile(target!));
  };
  const isCut = (tc: ProviderToolCall): boolean => {
    const raw = input.rawToolCalls.find((candidate) => candidate.id === tc.id);
    return raw ? !writeArgsParseNatively(raw.function.arguments) : false;
  };
  const heldBack = [...executableFromValid, ...salvagedFromRaw].filter(
    (tc) => isCut(tc) && cutPrefixReplacesExisting(writeCompletionToolName(tc), existsFor(tc))
  );
  const executable = [...executableFromValid, ...salvagedFromRaw].filter(
    (tc) => !heldBack.includes(tc)
  );
  const executableIds = new Set(executable.map((tc) => tc.id));
  const toolCallsToKeep = [
    ...input.validToolCalls.filter((tc) => !isWriteCompletionCall(tc) || executableIds.has(tc.id)),
    ...salvagedFromRaw.filter((tc) => executableIds.has(tc.id))
  ];

  const primary = heldBack[0] ?? executable[0] ?? validWrites[0] ?? rawWrites[0]!;
  const primaryPath = extractWritePathLenient(primary.function.arguments);
  const pathExists = existsFor(primary);
  const strategy = resolveWriteCompletionStrategy({
    reason: "truncated",
    pathExists,
    usesArtifactTool: input.usesArtifactTool,
    hasDataAnalysisPath: input.hasDataAnalysisPath,
    ...(primaryPath ? { path: primaryPath } : {}),
    ...(primary.function.name ? { toolName: writeCompletionToolName(primary) } : {}),
    ...(input.usesArtifactTool ? (input.artifactRecovery ?? {}) : {})
  });

  if (executable.length > 0) {
    const prefixSaved = heldBack.length === 0 && executable.some(isCut);
    return {
      action: "execute",
      toolCallsToKeep,
      steer: prefixSaved || heldBack.length > 0,
      strategy: prefixSaved ? { ...strategy, prefixSaved: true } : strategy
    };
  }

  return { action: "retry", strategy };
}
