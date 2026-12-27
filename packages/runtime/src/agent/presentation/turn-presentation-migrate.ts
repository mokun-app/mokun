/**
 * Restore-time turnPresentation backfill for sessions recorded before the
 * finished-turn plane always persisted steps on the assistant.
 *
 * Runs lazily when a session is opened (boot / switch / peek) — not a bulk
 * rewrite of every session file on app launch.
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import { buildDeliverableFiles } from "./build-deliverable-files.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import {
  isToolMessage,
  lastAssistantIndex,
  listUserTurnSpans,
  reconstructTurnSteps,
  synthesizeToolPresentation,
  type TurnSpan
} from "./turn-presentation-reconstruct.js";
import { authoredAnswerText } from "../../utils/authored-answer-text.js";
import { isPreview } from "./preview-step.js";
import { backfillFailureViews } from "./failure-view.js";
import { backfillSubAgentLinks } from "./sub-agent-links.js";
import { answerSourceList, turnToolCitations } from "./formatters/attachment-citations.js";
import { linkStoredAnswers } from "./formatters/citation-marker-links.js";
import { deriveStepDetail } from "./display-detail.js";
import { deriveStepOutcome } from "./display-outcome.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";

export interface TurnPresentationMigrateResult {
  messages: StoreMessage[];
  /** Assistants that received a new turnPresentation. */
  upgradedAssistants: number;
  /** Tool messages that received a synthesized presentation. */
  upgradedTools: number;
  /** Any message differs from the input: also groups, sub-agent links, answer sources and links. */
  changed: boolean;
}

/** Tool rows: a call left running becomes cancelled, a missing presentation or detail is derived. Returns the upgrade count. */
function upgradeToolMessages(next: StoreMessage[]): number {
  let upgradedTools = 0;
  const callsById = new Map<string, { name: string; argumentsJson: string }>();
  for (let i = 0; i < next.length; i++) {
    const message = next[i]!;
    if (message.role === "assistant") {
      for (const call of message.toolCalls ?? []) {
        callsById.set(call.id, {
          name: call.function.name,
          argumentsJson: call.function.arguments
        });
      }
    }
    if (!isToolMessage(message) || !message.toolName) continue;
    if (
      message.presentation &&
      (message.presentation.phase === "running" || message.presentation.phase === "pending")
    ) {
      next[i] = {
        ...message,
        presentation: {
          ...message.presentation,
          phase: "cancelled",
          summary: message.presentation.summary || "Cancelled before the session was restored",
          completedAt: message.presentation.completedAt ?? message.createdAt
        }
      };
      upgradedTools += 1;
      continue;
    }
    // A stored presentation with nothing left to derive is final: its call arguments stay unparsed.
    if (message.presentation && pendingDetailOutput(message, message.presentation) === undefined) {
      continue;
    }
    const call = message.toolCallId ? callsById.get(message.toolCallId) : undefined;
    const args = call
      ? parseNormalizedToolArguments(call.argumentsJson, { toolName: call.name })
      : undefined;
    const presentation = message.presentation ?? synthesizeToolPresentation(message, args);
    const detailed = withBackfilledDetail(message, presentation, args);
    if (message.presentation && detailed === presentation) continue;
    next[i] = { ...message, presentation: detailed };
    upgradedTools += 1;
  }
  return upgradedTools;
}

/** Each user turn's last assistant gets its turn presentation: normalized when stored, rebuilt from its rows when not. Returns the upgrade count. */
function upgradeAssistantTurns(next: StoreMessage[]): number {
  let upgradedAssistants = 0;
  for (const span of listUserTurnSpans(next)) {
    const assistantIndex = lastAssistantIndex(next, span);
    if (assistantIndex < 0) continue;
    const assistant = next[assistantIndex]!;
    if (hasTurnPresentation(assistant)) {
      const normalized = normalizeTerminalTurnPresentation(assistant, assistant.turnPresentation!);
      const withGroups = withTurnGroups(normalized);
      const owned = withAnswerOwners(withGroups, next, span);
      const grouped = withDeliverableFiles(withDiffTotals(owned), next.slice(span.start, span.end));
      if (grouped !== assistant.turnPresentation) {
        next[assistantIndex] = { ...assistant, turnPresentation: grouped };
        // Adding derived fields alone is not an upgrade of the stored turn; naming an
        // answer's owner is.
        if (normalized !== assistant.turnPresentation || owned !== withGroups) {
          upgradedAssistants += 1;
        }
      }
      continue;
    }

    const steps = reconstructTurnSteps(next, span);
    if (steps.length === 0) continue;

    const turnPresentation = withDeliverableFiles(
      buildMigratedTurnPresentation(assistant, steps),
      next.slice(span.start, span.end)
    );
    next[assistantIndex] = { ...assistant, turnPresentation };
    upgradedAssistants += 1;
  }
  return upgradedAssistants;
}

export function migrateTurnPresentations(
  messages: readonly StoreMessage[]
): TurnPresentationMigrateResult {
  if (messages.length === 0) {
    return { messages: [], upgradedAssistants: 0, upgradedTools: 0, changed: false };
  }
  // Upgraded messages are replaced, never edited: the rest keep their identity.
  const next = [...messages];
  const upgradedTools = upgradeToolMessages(next);
  const upgradedAssistants = upgradeAssistantTurns(next);
  const answered = linkStoredAnswers(backfillAnswerSources(backfillSubAgentLinks(next)));
  const migrated = backfillFailureViews(answered);
  return {
    messages: migrated,
    upgradedAssistants,
    upgradedTools,
    changed: migrated.some((message, i) => message !== messages[i])
  };
}

/**
 * An answer step of a rail stored before steps named their message gets the id of the span's
 * assistant whose prose it paints: the same text, or — for rails that kept only the 4000-char
 * label — the label's cut prefix. Matched here once, so no client ever pairs text with text.
 */
function withAnswerOwners(
  presentation: LiveTurnPresentation,
  messages: readonly StoreMessage[],
  span: TurnSpan
): LiveTurnPresentation {
  const inSpan = new Set(messages.slice(span.start, span.end).map((message) => message.id));
  // A name no row of the turn carries (a chat resumed before restore kept stored ids) is as
  // unowned as no name.
  const unowned = (step: TurnStepSnapshot) =>
    step.kind === "answer" && (!step.messageId || !inSpan.has(step.messageId));
  if (!presentation.steps.some(unowned)) return presentation;
  const taken = new Set(
    presentation.steps.flatMap((step) => (unowned(step) ? [] : (step.messageId ?? [])))
  );
  const prose = messages
    .slice(span.start, span.end)
    .filter((message) => message.role === "assistant" && message.text.trim());
  let changed = false;
  const steps = presentation.steps.map((step) => {
    if (!unowned(step)) return step;
    const owner = prose.find(
      (message) =>
        !taken.has(message.id) &&
        [message.text, authoredAnswerText(message)].some((text) =>
          paintsAnswer(step.summary, text.trim())
        )
    );
    if (!owner) return step;
    taken.add(owner.id);
    changed = true;
    return { ...step, messageId: owner.id };
  });
  return changed ? { ...presentation, steps } : presentation;
}

function paintsAnswer(summary: string, text: string): boolean {
  const painted = summary.trim();
  if (painted === text) return true;
  return (
    painted.endsWith("…") && text.length > painted.length && text.startsWith(painted.slice(0, -1))
  );
}

/**
 * An answer stored before answers carried the turn's tool sources gets them: the sources the
 * runtime's consumer rule hands it (`turnToolCitations`), numbered ahead of its own like a
 * live commit. An answer that already holds them is left as it is.
 */
function backfillAnswerSources(messages: StoreMessage[]): StoreMessage[] {
  let next: StoreMessage[] | undefined;
  let turnStart = 0;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.role === "user") turnStart = i + 1;
    if (message.role !== "assistant" || !message.text.trim() || message.toolCalls?.length) continue;
    const pending = turnToolCitations(messages.slice(turnStart, i));
    if (pending.length === 0) continue;
    const own = message.citations ?? [];
    const sources = answerSourceList(pending, own);
    if (sources.length === own.length && sources.every((source, k) => source.url === own[k]?.url)) {
      continue;
    }
    next ??= [...messages];
    next[i] = { ...message, citations: sources };
  }
  return next ?? messages;
}

/** A restored session has no live executor; unfinished persisted steps are terminal cancellations. */
function normalizeTerminalTurnPresentation(
  message: StoreMessage,
  presentation: LiveTurnPresentation
): LiveTurnPresentation {
  let changed = false;
  const steps = presentation.steps.map((step) => {
    if (step.phase !== "running" && step.phase !== "pending") return step;
    changed = true;
    return {
      ...step,
      phase: "cancelled" as const,
      completedAt: step.completedAt ?? message.createdAt,
      ...(step.kind === "tool" && !step.summary
        ? { summary: "Cancelled before the session was restored" }
        : {})
    };
  });
  if (!changed) return presentation;
  return { ...presentation, steps, ...turnCollapseFields(steps) };
}

/** A turn stored before step groups existed gets the ones the live path would have built. */
function withTurnGroups(presentation: LiveTurnPresentation): LiveTurnPresentation {
  if (presentation.groups) return presentation;
  const groups = buildTurnGroups(presentation.steps);
  return groups.length > 0 ? { ...presentation, groups } : presentation;
}

/** A turn stored before cards came from the runtime gets the files its tool results wrote. */
function withDeliverableFiles(
  presentation: LiveTurnPresentation,
  turnMessages: readonly StoreMessage[]
): LiveTurnPresentation {
  if (presentation.deliverableFiles) return presentation;
  const deliverableFiles = buildDeliverableFiles(turnMessages);
  return deliverableFiles ? { ...presentation, deliverableFiles } : presentation;
}

/** A turn stored before steps said whether they count toward a diff total gets the flag. */
function withDiffTotals(presentation: LiveTurnPresentation): LiveTurnPresentation {
  const steps = withDiffCounts(presentation.steps);
  return steps.some((step, i) => step !== presentation.steps[i])
    ? { ...presentation, steps }
    : presentation;
}

function hasTurnPresentation(message: StoreMessage): boolean {
  return (message.turnPresentation?.steps?.length ?? 0) > 0;
}

/** The tool output a missing step detail is derived from; undefined when there is nothing to derive. */
function pendingDetailOutput(
  message: StoreMessage,
  presentation: MessagePresentation
): string | undefined {
  if (presentation.detail || !message.toolName || isPreview(presentation)) return undefined;
  return (message.modelText ?? message.text) || undefined;
}

/** A restored tool row recorded before `detail` existed gets the one the live path would have built. */
function withBackfilledDetail(
  message: StoreMessage,
  presentation: MessagePresentation,
  args: Record<string, unknown> | undefined
): MessagePresentation {
  const output = pendingDetailOutput(message, presentation);
  if (output === undefined || !message.toolName) return presentation;
  const input = {
    toolName: message.toolName,
    output,
    args,
    failed: message.isError === true || presentation.phase === "failed"
  };
  const detail = deriveStepDetail(input);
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

function buildMigratedTurnPresentation(
  assistant: StoreMessage,
  steps: TurnStepSnapshot[]
): LiveTurnPresentation {
  const startedAt =
    steps
      .map((step) => step.startedAt)
      .find((value): value is number => typeof value === "number") ?? assistant.createdAt;
  const filesChanged = buildFilesChangedSummary(steps);
  return {
    turnId: `migrated_${assistant.id}`,
    startedAt,
    steps: withDiffCounts(steps),
    ...turnCollapseFields(steps),
    ...(filesChanged ? { filesChanged } : {})
  };
}
