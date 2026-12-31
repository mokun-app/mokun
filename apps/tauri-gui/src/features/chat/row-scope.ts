/**
 * What a transcript row reads from the rest of the transcript, computed once
 * per messages array instead of by every row scanning it. A row's scope keeps
 * its object identity while its content is unchanged, so a memoized row
 * re-renders only when its own message or its scope changed.
 */

import {
  collectDiffHydrationSources,
  startsRun,
  type DiffHydrationSource
} from "../../application/diff-apply-plane.js";
import { turnCreatedFiles, type TurnCreatedFile } from "../../application/turn-created-files.js";
import type { ChatFileRoots, ArtifactEntry } from "../../application/artifact-catalog.js";
import { newestTurnStartIndex } from "../../domain/follow-ups.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { isLatestPlanApproval } from "./PlanApprovalCard.js";

export interface RowScope {
  /** Nearest preceding user message (regenerate / fork target, footer duration). */
  precedingUser: ChatMessage | null;
  /** The user message that started the row's run: its checkpoint holds the run's changed files. */
  runStart: ChatMessage | null;
  isLatestAssistant: boolean;
  isLatestPlanApproval: boolean;
  /** No user message follows the row: follow-up chips are offered only here. */
  isNewestTurn: boolean;
  /** A later answer followed the row: a failure notice here keeps its text and loses its buttons. */
  answeredLater: boolean;
  /** Write-tool rows of the run (assistant rows with a rail only). */
  hydrationSources: DiffHydrationSource[];
  /** Created-file cards (assistant rows when the chat surface offers them). */
  createdFiles: TurnCreatedFile[];
}

/** The chat surface's created-file catalog; absent where cards are not offered. */
export interface CreatedFilesCatalog {
  artifacts: ReadonlyArray<ArtifactEntry>;
  roots: ChatFileRoots | null;
}

const NO_FILES: TurnCreatedFile[] = [];
const NO_SOURCES: DiffHydrationSource[] = [];

function sameFlat<T extends object>(a: ReadonlyArray<T>, b: ReadonlyArray<T>): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index] as Record<string, unknown>;
    const entries = Object.entries(item);
    return (
      entries.length === Object.keys(other).length && entries.every(([k, v]) => other[k] === v)
    );
  });
}

function sameScope(a: RowScope, b: RowScope): boolean {
  return (
    a.precedingUser === b.precedingUser &&
    a.runStart === b.runStart &&
    a.isLatestAssistant === b.isLatestAssistant &&
    a.isLatestPlanApproval === b.isLatestPlanApproval &&
    a.isNewestTurn === b.isNewestTurn &&
    a.answeredLater === b.answeredLater &&
    sameFlat(a.hydrationSources, b.hydrationSources) &&
    sameFlat(a.createdFiles, b.createdFiles)
  );
}

/** The chronologically last assistant message of the transcript. */
function latestAssistantMessage(messages: readonly ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (candidate && candidate.role === "assistant") return candidate;
  }
  return null;
}

/**
 * Scope per message id; entries equal to `previous`'s are the previous objects. `transcript` is
 * every message, tool rows included: the rows drawn leave out the tools their rail paints, and the
 * review sheet still hydrates its diffs from them.
 */
export function buildRowScopes(
  messages: ReadonlyArray<ChatMessage>,
  catalog: CreatedFilesCatalog | undefined,
  previous?: ReadonlyMap<string, RowScope>,
  transcript: ReadonlyArray<ChatMessage> = messages
): Map<string, RowScope> {
  const scopes = new Map<string, RowScope>();
  const latestAssistant = latestAssistantMessage(messages);
  const latestAssistantId = latestAssistant?.id ?? null;
  const newestTurnStart = newestTurnStartIndex(messages);
  let precedingUser: ChatMessage | null = null;
  let runStart: ChatMessage | null = null;
  for (const [index, message] of messages.entries()) {
    const assistant = message.role === "assistant";
    const scope: RowScope = {
      precedingUser,
      runStart,
      isLatestAssistant: message.id === latestAssistantId,
      isLatestPlanApproval:
        message.planApproval === true && isLatestPlanApproval(messages, message),
      isNewestTurn: index >= newestTurnStart,
      answeredLater: latestAssistant !== null && latestAssistant.order > message.order,
      hydrationSources:
        assistant && message.turnPresentation
          ? collectDiffHydrationSources(
              transcript,
              runStart?.order ?? Number.NEGATIVE_INFINITY,
              message.order
            )
          : NO_SOURCES,
      createdFiles:
        assistant && catalog
          ? turnCreatedFiles(
              message.turnPresentation?.deliverableFiles,
              catalog.artifacts,
              catalog.roots
            )
          : NO_FILES
    };
    const before = previous?.get(message.id);
    scopes.set(message.id, before && sameScope(before, scope) ? before : scope);
    if (message.role === "user") precedingUser = message;
    if (startsRun(message)) runStart = message;
  }
  return scopes;
}

/** Scope of a row that stands alone (no transcript around it). */
export function standaloneRowScope(message: ChatMessage): RowScope {
  return {
    precedingUser: null,
    runStart: null,
    isLatestAssistant: message.role === "assistant",
    isLatestPlanApproval: false,
    isNewestTurn: true,
    answeredLater: false,
    hydrationSources: NO_SOURCES,
    createdFiles: NO_FILES
  };
}
