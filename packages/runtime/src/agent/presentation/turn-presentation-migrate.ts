/**
 * Restore-time turnPresentation backfill for sessions recorded before the
 * finished-turn plane always persisted steps on the assistant.
 *
 * Runs lazily when a session is opened (boot / switch / peek) — not a bulk
 * rewrite of every session file on app launch.
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import { buildDeliverableFiles } from "./build-deliverable-files.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import {
  lastAssistantIndex,
  listUserTurnSpans,
  railedRows,
  reconstructTurnSteps,
  type TurnSpan
} from "./turn-presentation-reconstruct.js";
import { authoredAnswerText } from "../../utils/authored-answer-text.js";
import { backfillLegacyRows } from "./legacy-row-backfill.js";
import { supersedeToolRows } from "./superseded-tool-rows.js";
import { upgradeToolMessages } from "./turn-presentation-tool-backfill.js";
import {
  completeStoredRails,
  linkRailAnswers,
  type CompletedRails
} from "./turn-presentation-rail-backfill.js";
import { collapseSpanRails, paintsAnswer } from "./turn-rail-owner.js";
import { backfillFailureViews } from "./failure-view.js";
import { backfillSubAgentLinks } from "./sub-agent-links.js";
import { backfillLegacySubAgentRuns } from "./sub-agent-legacy-runs.js";
import { answerSourceList, turnToolCitations } from "./formatters/attachment-citations.js";
import { linkStoredAnswers } from "./formatters/citation-marker-links.js";
import type { LiveTurnPresentation, TurnStepSnapshot } from "../../contracts/presentation-types.js";

export interface TurnPresentationMigrateResult {
  messages: StoreMessage[];
  /** Assistants that received a new turnPresentation. */
  upgradedAssistants: number;
  /** Tool messages that received a synthesized presentation. */
  upgradedTools: number;
  /** Any message differs from the input: also groups, sub-agent links, answer sources and links. */
  changed: boolean;
}

/** A last assistant without a rail gets one rebuilt from the rows no earlier rail shows. */
function rebuildMissingRail(
  next: StoreMessage[],
  span: TurnSpan,
  assistantIndex: number,
  rails: CompletedRails
): boolean {
  const assistant = next[assistantIndex]!;
  if (hasTurnPresentation(assistant)) return false;
  const rest = { start: Math.max(span.start, rails.lastRailed + 1), end: span.end };
  const steps = reconstructTurnSteps(next, rest).filter(
    (step) => !step.toolCallId || !rails.covered.has(step.toolCallId)
  );
  if (steps.length === 0) return false;
  const turnPresentation = withDeliverableFiles(
    buildMigratedTurnPresentation(assistant, steps),
    next.slice(span.start, span.end)
  );
  next[assistantIndex] = { ...assistant, turnPresentation };
  return true;
}

/** Gives the turn's stored rail what rails written today have. True when the stored turn changed. */
function normalizeRailOwner(next: StoreMessage[], span: TurnSpan): boolean {
  const ownerIndex = railedRows(next, span).at(-1);
  if (ownerIndex === undefined) return false;
  const owner = next[ownerIndex]!;
  const normalized = normalizeTerminalTurnPresentation(owner, owner.turnPresentation!);
  const withGroups = withTurnGroups(normalized);
  const owned = withAnswerOwners(withGroups, next, span);
  const grouped = withDeliverableFiles(withDiffTotals(owned), next.slice(span.start, span.end));
  if (grouped === owner.turnPresentation) return false;
  next[ownerIndex] = { ...owner, turnPresentation: grouped };
  // Adding derived fields alone is not an upgrade of the stored turn; naming an answer's
  // owner is.
  return normalized !== owner.turnPresentation || owned !== withGroups;
}

/** Each user turn ends with one rail: completed, rebuilt where missing, on one row. */
function upgradeAssistantTurns(next: StoreMessage[]): number {
  let upgradedAssistants = 0;
  for (const span of listUserTurnSpans(next)) {
    const assistantIndex = lastAssistantIndex(next, span);
    if (assistantIndex < 0) continue;
    const rails = completeStoredRails(next, span, assistantIndex);
    const rebuilt = rebuildMissingRail(next, span, assistantIndex, rails);
    const folded = collapseSpanRails(next, span);
    upgradedAssistants += rails.changed + (rebuilt || folded ? 1 : 0);
    // A rail rebuilt here already has everything.
    if (rebuilt && !folded) continue;
    if (normalizeRailOwner(next, span)) upgradedAssistants += 1;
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
  const next = [...backfillLegacyRows([...messages])];
  supersedeToolRows(next);
  const upgradedTools = upgradeToolMessages(next);
  const upgradedAssistants = upgradeAssistantTurns(next);
  const answered = linkStoredAnswers(
    backfillAnswerSources(backfillSubAgentLinks(backfillLegacySubAgentRuns(next)))
  );
  const migrated = backfillFailureViews(linkRailAnswers(answered));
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
