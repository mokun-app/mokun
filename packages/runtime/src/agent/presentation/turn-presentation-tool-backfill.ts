/**
 * Restore-time backfill of tool rows: what the live path stamps on a call's row and clients
 * would otherwise derive from its name and text.
 */
import type { MessagePresentation } from "../../contracts/presentation-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { stoppedCallText } from "../../tools/tool-result/tool-result-outcome.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { observeRowWrites } from "./build-deliverable-files.js";
import { isWriteDiffStep } from "./build-files-changed-summary.js";
import { deriveStepDetail } from "./display-detail.js";
import { sealStepDetail } from "./display-detail-gate.js";
import { citedPagesDetail, listsPages } from "./display-detail-web.js";
import { deriveStepOutcome } from "./display-outcome.js";
import { resolveWriteDiffStats } from "./diff-stats.js";
import { isPreview } from "./preview-step.js";
import { isToolMessage, synthesizeToolPresentation } from "./turn-presentation-reconstruct.js";

interface StoredCall {
  name: string;
  argumentsJson: string;
}

/** The call's arguments, parsed only when something is derived from them. */
type ArgumentsReader = () => Record<string, unknown> | undefined;

function argumentsReader(call: StoredCall | undefined): ArgumentsReader {
  let parsed: Record<string, unknown> | undefined;
  return () =>
    call && (parsed ??= parseNormalizedToolArguments(call.argumentsJson, { toolName: call.name }));
}

/**
 * A row stored without a call id gets one derived from its own id, so its step can name it.
 * A row without an id of its own (an import not restored yet) keeps none: it would share one.
 */
function withCallId(message: StoreMessage): StoreMessage {
  if (message.toolCallId || !message.id) return message;
  return { ...message, toolCallId: `migrated_call_${message.id}` };
}

function leftRunning(presentation: MessagePresentation): boolean {
  return presentation.phase === "running" || presentation.phase === "pending";
}

/** The text of a call left running is its step title, which the model would read as its result. */
function withStoppedResult(message: StoreMessage, answered: ReadonlySet<string>): StoreMessage {
  if (!message.presentation || !leftRunning(message.presentation)) return message;
  if (message.toolCallId && answered.has(message.toolCallId)) return message;
  return { ...message, modelText: stoppedCallText(message.toolName) };
}

/** A restored session has no live executor: a call left running was cancelled. */
function settled(message: StoreMessage, presentation: MessagePresentation): MessagePresentation {
  if (!leftRunning(presentation)) return presentation;
  return {
    ...presentation,
    phase: "cancelled",
    summary: presentation.summary || "Cancelled before the session was restored",
    completedAt: presentation.completedAt ?? message.createdAt
  };
}

/**
 * A restored tool row recorded before `detail` existed gets the one the live
 * path would have built; so does a web row stored before its pages were listed.
 */
function withResultDetail(
  message: StoreMessage,
  presentation: MessagePresentation,
  args: ArgumentsReader
): MessagePresentation {
  const output = message.modelText ?? message.text;
  const { toolName } = message;
  if (!toolName || !output) return presentation;
  const stored = presentation.detail;
  const listed = listsPages(toolName) || toolName === "deep_research";
  if (stored && (!listed || stored.list || stored.failure)) return presentation;
  const input = {
    toolName,
    output,
    args: args(),
    failed: message.isError === true || presentation.phase === "failed"
  };
  const detail = deriveStepDetail(input);
  if (stored) return detail?.list ? { ...presentation, detail } : presentation;
  const outcome = presentation.outcome ? undefined : deriveStepOutcome(input);
  if (!detail && !outcome) return presentation;
  const phrases = outcome ? { ...presentation.phrases, outcome: outcome.phrase } : undefined;
  return {
    ...presentation,
    ...(detail ? { detail } : {}),
    ...(outcome ? { outcome: outcome.text } : {}),
    ...(phrases ? { phrases } : {})
  };
}

/** A web row whose result yields no body, or a research body naming no page, lists its citations. */
function withCitedPages(
  message: StoreMessage,
  presentation: MessagePresentation
): MessagePresentation {
  const { toolName } = message;
  // The runtime draws every web tool with the web icon; only those rows cite pages to list.
  if (presentation.icon !== "web" || message.isError || presentation.phase === "failed") {
    return presentation;
  }
  const stored = presentation.detail;
  if (stored && (toolName !== "deep_research" || stored.list || stored.failure)) {
    return presentation;
  }
  const cited = citedPagesDetail(message.citations);
  if (!cited) return presentation;
  const list = sealStepDetail(cited, undefined).list;
  return list ? { ...presentation, detail: { ...stored, list } } : presentation;
}

function withBackfilledDetail(
  message: StoreMessage,
  presentation: MessagePresentation,
  args: ArgumentsReader
): MessagePresentation {
  if (isPreview(presentation)) return presentation;
  return withCitedPages(message, withResultDetail(message, presentation, args));
}

function withLineCounts(
  message: StoreMessage,
  presentation: MessagePresentation,
  args: ArgumentsReader
): MessagePresentation {
  const { additions, deletions, fileChanges } = presentation;
  if (additions !== undefined || deletions !== undefined || fileChanges) return presentation;
  const callArgs = message.toolName === "workspace_create" ? args() : undefined;
  const stats = resolveWriteDiffStats({
    toolName: message.toolName!,
    output: message.modelText ?? message.text,
    ...(callArgs ? { args: callArgs } : {})
  });
  if (!stats) return presentation;
  return {
    ...presentation,
    ...(stats.additions > 0 ? { additions: stats.additions } : {}),
    ...(stats.deletions > 0 ? { deletions: stats.deletions } : {})
  };
}

/** The line counts and written files of a call that succeeded. */
function withWriteFacts(
  message: StoreMessage,
  presentation: MessagePresentation,
  call: StoredCall | undefined,
  args: ArgumentsReader
): MessagePresentation {
  if (!message.toolName || message.isError || presentation.phase !== "completed") {
    return presentation;
  }
  if (isPreview(presentation)) return presentation;
  const counted = withLineCounts(message, presentation, args);
  if (counted.writtenFiles) return counted;
  const writtenFiles = observeRowWrites(message, call?.argumentsJson);
  return writtenFiles.length > 0 ? { ...counted, writtenFiles } : counted;
}

/** Whether the row's line counts belong in a diff total, by the rule its step follows. */
function withDiffFlag(message: StoreMessage, presentation: MessagePresentation) {
  const counts = isWriteDiffStep({
    kind: "tool",
    phase: presentation.phase,
    icon: presentation.icon,
    ...(message.toolName ? { toolName: message.toolName } : {}),
    ...(presentation.phrases ? { phrases: presentation.phrases } : {})
  });
  if (!counts || presentation.countsInDiff) return presentation;
  return { ...presentation, countsInDiff: true as const };
}

function upgradeToolRow(
  message: StoreMessage,
  call: StoredCall | undefined,
  answered: ReadonlySet<string>
): StoreMessage {
  const row = withStoppedResult(withCallId(message), answered);
  const args = argumentsReader(call);
  const stored = row.presentation;
  let presentation = stored ? settled(row, stored) : synthesizeToolPresentation(row, args());
  // A cancelled call has no body and changed nothing.
  if (presentation.phase !== "cancelled") {
    presentation = withBackfilledDetail(row, presentation, args);
    presentation = withWriteFacts(row, presentation, call, args);
  }
  presentation = withDiffFlag(row, presentation);
  return presentation === stored ? row : { ...row, presentation };
}

/** The calls a row holds a result of; an old chat stored the start and the result as two rows. */
function answeredCalls(messages: readonly StoreMessage[]): Set<string> {
  return new Set(
    messages.flatMap(({ role, toolCallId, presentation }) =>
      role === "tool" && toolCallId && !(presentation && leftRunning(presentation))
        ? [toolCallId]
        : []
    )
  );
}

/** Tool rows: call id, settled phase, presentation and the facts read off the result. Returns the upgrade count. */
export function upgradeToolMessages(next: StoreMessage[]): number {
  let upgraded = 0;
  const calls = new Map<string, StoredCall>();
  const answered = answeredCalls(next);
  for (let i = 0; i < next.length; i++) {
    const message = next[i]!;
    if (message.role === "assistant") {
      for (const call of message.toolCalls ?? []) {
        calls.set(call.id, { name: call.function.name, argumentsJson: call.function.arguments });
      }
    }
    if (!isToolMessage(message)) continue;
    const row = upgradeToolRow(message, calls.get(message.toolCallId ?? ""), answered);
    if (row === message) continue;
    next[i] = row;
    upgraded += 1;
  }
  return upgraded;
}
