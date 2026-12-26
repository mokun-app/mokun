/**
 * Tracks successful file writes within a sub-agent turn: records them onto
 * the run-lifetime `filesModifiedInSubAgent` / append-fingerprint maps (used
 * by the duplicate-write guards in `sub-agent-write-conflicts.ts`) and
 * hands them to the shared write-ledger renderer.
 */

import { messageContentText } from "../../provider/openai-provider-types.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { resolveObservedWritePaths, toolCallWritesFiles } from "../../tools/tool-effects.js";
import { isPartialReplaceCommit } from "../../tools/workspace/workspace-write.js";
import { renderWriteLedger } from "../turn/write/write-ledger-message.js";
import { isNoopWriteResult } from "../turn/write/write-churn-policy.js";
import { isToolError } from "../turn/tool-call/tool-result-report.js";
import { fingerprintAppendContent, parseToolContent } from "../turn/tool-call/tool-call-parsing.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Scans this turn's write-tool calls for successful writes, records them
 * onto the run-lifetime tracking maps (mutated in place), and returns the
 * list for the write-ledger message.
 */
export function collectSuccessfulWrites(
  toolCalls: ProviderToolCall[],
  toolResults: ProviderMessage[],
  filesModifiedInSubAgent: Map<string, string>,
  appendFingerprintsInSubAgent: Map<string, Set<string>>
): Array<{ path: string; tool: string }> {
  const successfulWrites: Array<{ path: string; tool: string }> = [];
  for (let i = 0; i < toolCalls.length; i++) {
    const toolCall = toolCalls[i]!;
    const result = toolResults[i];
    if (!toolCallWritesFiles(toolCall.function.name, toolCall.function.arguments)) continue;
    if (result && isPreviewedCall(result)) continue;
    const resultContent = messageContentText(result?.content);
    if (isToolError(resultContent) && !isPartialReplaceCommit(resultContent)) {
      continue;
    }
    // Changed nothing (0-line diff, or a handler's `unchanged`): not a saved change.
    if (isNoopWriteResult(resultContent)) continue;
    try {
      const paths = resolveObservedWritePaths({
        toolName: toolCall.function.name,
        argumentsJson: toolCall.function.arguments,
        resultContent
      });
      for (const path of paths) {
        successfulWrites.push({ path, tool: toolCall.function.name });
        filesModifiedInSubAgent.set(path, toolCall.function.name);
        if (toolCall.function.name === "workspace_append") {
          const fingerprint = fingerprintAppendContent(
            parseToolContent(toolCall.function.arguments)
          );
          if (fingerprint) {
            const fingerprints = appendFingerprintsInSubAgent.get(path) ?? new Set<string>();
            fingerprints.add(fingerprint);
            appendFingerprintsInSubAgent.set(path, fingerprints);
          }
        }
      }
    } catch (error) {
      noteSuppressedError("sub-agent-write-tracking.collectSuccessfulWrites", error);
    }
  }
  return successfulWrites;
}

/** Results that count as a call that ran; a fact beside the message, never on the wire. */
const ranMessages = new WeakSet<ProviderMessage>();

/**
 * States that the call counts as run whatever its text reads: a program's own
 * report (`reportProgramResult`).
 */
export function markRanCall(message: ProviderMessage): ProviderMessage {
  ranMessages.add(message);
  return message;
}

const previewedMessages = new WeakSet<ProviderMessage>();

/** States that the call was previewed: it counts as run, and nothing happened on disk. */
export function markPreviewedCall(message: ProviderMessage): ProviderMessage {
  previewedMessages.add(message);
  return markRanCall(message);
}

export function isPreviewedCall(result: ProviderMessage): boolean {
  return previewedMessages.has(result);
}

/** Results of calls refused before they ran (see `markRefusedCall`); a fact beside the message, never on the wire. */
const refusedMessages = new WeakSet<ProviderMessage>();

/**
 * States that the call never ran: a guard, a hook, the permission chain, the
 * airlock or the agent's own contract refused it, or the handler refused as the
 * harness. A call answered as not found, cancelled or thrown is not one.
 */
export function markRefusedCall(message: ProviderMessage): ProviderMessage {
  refusedMessages.add(message);
  return message;
}

/** True when every call of the turn was refused before it ran; no result text is read. */
export function allToolCallsRefused(toolResults: ProviderMessage[]): boolean {
  return toolResults.length > 0 && toolResults.every((r) => refusedMessages.has(r));
}

/** A result that reads as a failure; one marked as run never does. */
function isFailedResult(result: ProviderMessage): boolean {
  return (
    typeof result.content === "string" && !ranMessages.has(result) && isToolError(result.content)
  );
}

/** True when a call of the turn ran and did not fail. */
export function ranSuccessfully(toolResults: ProviderMessage[]): boolean {
  return toolResults.some((r) => !refusedMessages.has(r) && !isFailedResult(r));
}

/**
 * True when every tool result this turn is a failure or block — judged by the
 * result envelope the parent loop reads, never by words inside a read file. A
 * program that ran and reported (any exit status) is not a failed call.
 */
export function allToolResultsFailed(toolResults: ProviderMessage[]): boolean {
  return toolResults.every(isFailedResult);
}

/** The "saved changes so far" nudge appended after a successful write batch. */
export function buildWriteLedgerMessage(
  successfulWrites: Array<{ path: string; tool: string }>
): ProviderMessage {
  return { role: "system" as const, content: renderWriteLedger(successfulWrites, "sub_agent") };
}
