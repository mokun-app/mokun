/**
 * Rebuild turn steps from stored messages for sessions recorded before finished
 * turns persisted their presentation (restore-time backfill, see
 * `turn-presentation-migrate.ts`).
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  buildAnswerPresentation,
  buildThinkingPresentation
} from "./build-thinking-presentation.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { outlineStamp } from "./conversation-outline.js";
import { coalesceTurnSteps } from "./build-turn-collapse-summary.js";
import { stepPhrasesOf } from "./live-step-fields.js";
import type { MessagePresentation, TurnStepSnapshot } from "../../contracts/presentation-types.js";
import { truncateWithin } from "../../utils/text-utils.js";
import { toolClosesTurn } from "../../tools/tool-effects.js";

export function isToolMessage(message: StoreMessage): boolean {
  return message.role === "tool" || Boolean(message.toolName);
}

export interface TurnSpan {
  start: number;
  end: number;
}

export function listUserTurnSpans(messages: readonly StoreMessage[]): TurnSpan[] {
  const spans: TurnSpan[] = [];
  const firstUser = messages.findIndex((message) => message.role === "user");
  const opening = firstUser < 0 ? messages.length : firstUser;
  // Tool rows before the first user row (a run without a typed request) are a turn too.
  if (messages.slice(0, opening).some(isToolMessage)) spans.push({ start: 0, end: opening });
  let start = -1;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]!.role !== "user") continue;
    if (start >= 0) {
      spans.push({ start, end: i });
    }
    start = i + 1;
  }
  if (start >= 0 && start < messages.length) {
    spans.push({ start, end: messages.length });
  }
  return spans;
}

/** Indices of the span's assistant rows that carry a rail, in transcript order. */
export function railedRows(messages: readonly StoreMessage[], span: TurnSpan): number[] {
  const railed: number[] = [];
  for (let i = span.start; i < span.end; i++) {
    const message = messages[i]!;
    if (message.role === "assistant" && message.turnPresentation?.steps?.length) railed.push(i);
  }
  return railed;
}

export function lastAssistantIndex(messages: readonly StoreMessage[], span: TurnSpan): number {
  for (let i = span.end - 1; i >= span.start; i--) {
    if (messages[i]!.role === "assistant") return i;
  }
  return -1;
}

export function reconstructTurnSteps(
  messages: readonly StoreMessage[],
  span: TurnSpan
): TurnStepSnapshot[] {
  const steps: TurnStepSnapshot[] = [];
  for (let i = span.start; i < span.end; i++) {
    const message = messages[i]!;
    if (message.role === "assistant") {
      const thinking = reconstructThinkingStep(message);
      if (thinking) steps.push(thinking);
      if (hasWorkAfter(messages, span, i)) {
        const answer = reconstructAnswerStep(message);
        if (answer) steps.push(answer);
      }
      continue;
    }
    if (isToolMessage(message)) {
      const tool = reconstructToolStep(message);
      if (tool) steps.push(tool);
    }
  }
  return coalesceTurnSteps(steps);
}

/** A tool other than a presentation-only one (follow-up chips) runs later in the span. */
function hasWorkAfter(
  messages: readonly StoreMessage[],
  span: TurnSpan,
  fromIndex: number
): boolean {
  for (let i = fromIndex + 1; i < span.end; i++) {
    const message = messages[i]!;
    if (isToolMessage(message) && !toolClosesTurn(message.toolName ?? "")) return true;
  }
  return false;
}

function reconstructThinkingStep(message: StoreMessage): TurnStepSnapshot | null {
  const preview = displayableReasoning(message.reasoning);
  if (!preview) return null;
  const mp =
    message.presentation?.kind === "thinking"
      ? message.presentation
      : buildThinkingPresentation({
          reasoningPreview: preview,
          phase: "completed",
          startedAt: message.presentation?.startedAt ?? message.createdAt,
          ...(message.presentation?.completedAt !== undefined
            ? { completedAt: message.presentation.completedAt }
            : {})
        });
  const duration = resolveThinkingDurationMs(message, mp);
  return {
    id: `recon_think_${message.id}`,
    kind: "thinking",
    phase: "completed",
    title: mp.title || "Thought",
    summary: mp.summary || truncatePreview(preview, 72),
    icon: mp.icon ?? "tool",
    reasoning: preview,
    startedAt: mp.startedAt ?? message.createdAt,
    ...(mp.completedAt !== undefined ? { completedAt: mp.completedAt } : {}),
    ...(duration !== undefined ? { thinkingDurationMs: duration } : {})
  };
}

function reconstructAnswerStep(message: StoreMessage): TurnStepSnapshot | null {
  const text = message.text.trim();
  if (!text) return null;
  if (message.presentation?.kind && message.presentation.kind !== "answer") return null;
  const mp =
    message.presentation?.kind === "answer"
      ? message.presentation
      : buildAnswerPresentation({ text, phase: "completed" });
  return {
    id: `recon_answer_${message.id}`,
    kind: "answer",
    phase: "completed",
    title: mp.title || "Answer",
    // The full prose — the message presentation's summary is a capped label.
    summary: text,
    messageId: message.id,
    icon: mp.icon ?? "tool",
    startedAt: mp.startedAt ?? message.createdAt,
    completedAt: mp.completedAt ?? message.createdAt
  };
}

export function reconstructToolStep(message: StoreMessage): TurnStepSnapshot | null {
  if (!isToolMessage(message) || message.audience === "control") return null;
  const mp =
    message.presentation ?? (message.toolName ? synthesizeToolPresentation(message) : null);
  if (!mp) return null;
  // A call its result called off stays cancelled: its envelope still reads as an error to `isError`.
  const phase =
    mp.phase === "cancelled"
      ? "cancelled"
      : message.isError === true
        ? "failed"
        : mp.phase === "running"
          ? "completed"
          : mp.phase;
  return {
    id: `recon_tool_${message.id}`,
    kind: "tool",
    phase,
    title: mp.title,
    summary: mp.summary,
    ...(mp.subtitle ? { subtitle: mp.subtitle } : {}),
    ...stepPhrasesOf(mp.phrases),
    icon: mp.icon,
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.toolName ? { toolName: message.toolName } : {}),
    ...outlineStamp(mp),
    ...(mp.argsPreview ? { argsPreview: mp.argsPreview } : {}),
    ...(mp.targetPath ? { targetPath: mp.targetPath } : {}),
    ...(mp.targetPaths ? { targetPaths: mp.targetPaths } : {}),
    ...(mp.mcpServer ? { mcpServer: mp.mcpServer } : {}),
    ...(mp.command ? { command: mp.command } : {}),
    ...(mp.program ? { program: mp.program } : {}),
    ...(mp.outcome ? { outcome: mp.outcome } : {}),
    ...(mp.tone ? { tone: mp.tone } : {}),
    ...(mp.subAgentId ? { subAgentId: mp.subAgentId } : {}),
    startedAt: mp.startedAt ?? message.createdAt,
    ...(mp.completedAt !== undefined ? { completedAt: mp.completedAt } : {}),
    ...(mp.additions !== undefined ? { additions: mp.additions } : {}),
    ...(mp.deletions !== undefined ? { deletions: mp.deletions } : {}),
    ...(mp.fileChanges ? { fileChanges: mp.fileChanges } : {}),
    ...(mp.diff ? { diff: mp.diff } : {}),
    ...(mp.actions?.length ? { actions: mp.actions } : {}),
    ...(mp.mcpApp && phase !== "failed" ? { mcpApp: mcpAppBinding(mp.mcpApp) } : {})
  };
}

/** The step carries the view's binding only; the preserved result stays on the message. */
function mcpAppBinding(view: NonNullable<MessagePresentation["mcpApp"]>) {
  const { serverId, toolName, resourceUri } = view;
  return { serverId, toolName, resourceUri };
}

export function synthesizeToolPresentation(
  message: StoreMessage,
  args?: Record<string, unknown>
): MessagePresentation {
  const toolName = message.toolName ?? "tool";
  return buildToolPresentation({
    toolName,
    ...(args ? { args } : {}),
    phase: message.isError === true ? "failed" : "completed",
    isError: message.isError === true,
    startedAt: message.createdAt,
    ...(typeof message.text === "string" ? { rawOutput: message.text } : {})
  });
}

function displayableReasoning(reasoning: string | undefined): string {
  if (!reasoning) return "";
  const trimmed = reasoning.trim();
  if (!trimmed) return "";
  // Drop empty / placeholder reasoning stubs that never belonged on the rail.
  if (/^(thinking|thought)\.?$/i.test(trimmed)) return "";
  return trimmed;
}

function resolveThinkingDurationMs(
  message: StoreMessage,
  mp: MessagePresentation
): number | undefined {
  if (typeof mp.thinkingDurationMs === "number" && mp.thinkingDurationMs > 0) {
    return mp.thinkingDurationMs;
  }
  const start = mp.startedAt ?? message.createdAt;
  const end = mp.completedAt;
  if (typeof end !== "number") return undefined;
  // Store timestamps are epoch ms (Date.now()).
  const ms = Math.max(0, Math.round(end - start));
  return ms >= 500 ? ms : undefined;
}

function truncatePreview(text: string, limit: number): string {
  const first =
    text
      .split(/\n+/)
      .find((line) => line.trim().length > 0)
      ?.trim() ?? text;
  return truncateWithin(first, limit);
}
