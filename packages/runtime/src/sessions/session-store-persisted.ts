/**
 * Builds the record a save persists: the save's partial state merged over the
 * stored one, with the transcript in persisted (redacted) form.
 */

import { redactSettingsForPersistence } from "../settings/settings-redaction.js";
import { resolvePersistedSessionTitle } from "./session-title.js";
import { resolvePersistedWorkspaceAttribution } from "../tools/workspace-write/session-workspace-scope.js";
import type { AppSettings } from "../settings/app-settings.js";
import { isPersistedContextEpoch } from "./context-epoch-persist.js";
import { normalizeSessionPins } from "./session-pins.js";
import { makeWorkspaceGrant } from "../tools/sandbox-roots.js";
import { sessionWorkingFolder } from "./session-grants.js";
import { carrySessionFiling } from "./session-list-filing.js";
import { carrySessionRunOrigin } from "./session-run-origin.js";
import type { SessionData, SessionSaveState } from "./session-data.js";

function trimmedOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Save-field contract: omit keeps the persisted value, null clears, a string replaces. */
function nextOptionalField(
  next: string | null | undefined,
  existing: string | undefined
): string | undefined {
  if (next === undefined) return existing;
  if (next === null) return undefined;
  return next.trim() || undefined;
}

/** The string fields a save may omit (keep), clear (null) or replace. */
function mergeOptionalFields(state: SessionSaveState, existing: SessionData | null) {
  return {
    workingFolder: nextOptionalField(
      state.workingFolder,
      sessionWorkingFolder(existing) ?? undefined
    ),
    activeModel: nextOptionalField(state.activeModel, trimmedOrUndefined(existing?.activeModel)),
    activeProvider: nextOptionalField(
      state.activeProvider,
      trimmedOrUndefined(existing?.activeProvider)
    ),
    chatThinkingMode: nextOptionalField(
      state.chatThinkingMode,
      trimmedOrUndefined(existing?.chatThinkingMode)
    ),
    approvalMode: nextOptionalField(state.approvalMode, trimmedOrUndefined(existing?.approvalMode)),
    repoRoot: nextOptionalField(state.repoRoot, trimmedOrUndefined(existing?.repoRoot)),
    worktreePath: nextOptionalField(state.worktreePath, trimmedOrUndefined(existing?.worktreePath)),
    gitBranch: nextOptionalField(state.gitBranch, trimmedOrUndefined(existing?.gitBranch))
  };
}

/** Composer MCP pins after the save: omitted keeps, null clears, an array replaces. */
function mergeComposerPins(
  state: SessionSaveState,
  existing: SessionData | null
): string[] | undefined {
  const next = state.chatMcpServers;
  const merged = normalizeSessionPins({
    chatMcpServers: next === undefined ? existing?.chatMcpServers : next === null ? [] : next
  }).chatMcpServers;
  return merged.length > 0 ? merged : undefined;
}

/**
 * Merge the save's partial state over the persisted record. Fields omitted
 * from `state` keep their stored value; the transcript is the caller's
 * `messages` in persisted (redacted) form.
 */
export function buildPersistedSession(args: {
  id: string;
  state: SessionSaveState;
  settings: AppSettings;
  workspaceRoot: string | undefined;
  existing: SessionData | null;
  storedUserCount: number;
  messages: SessionData["messages"];
  existingUpdatedAt: number | undefined;
  activity: boolean;
}): SessionData {
  const { id, state, settings, workspaceRoot, existing, messages, activity } = args;
  const autoTitle = resolvePersistedSessionTitle({
    ...(existing?.title ? { existingTitle: existing.title } : {}),
    messages: state.messages
  });
  // An empty list is saved too: without the field, a restore rebuilds from history.
  const todos = state.todos ?? existing?.todos;
  const activeTodoObligationEpochId =
    state.activeTodoObligationEpochId !== undefined
      ? state.activeTodoObligationEpochId
      : (existing?.activeTodoObligationEpochId ?? null);
  const contextEpoch =
    state.contextEpoch === undefined
      ? existing?.contextEpoch
      : state.contextEpoch === null
        ? undefined
        : isPersistedContextEpoch(state.contextEpoch)
          ? state.contextEpoch
          : existing?.contextEpoch;
  // Sticky workspace ownership — never yank a stamped chat onto the process
  // root during boot/list flushes (SessionScope plane).
  const workspaceAttr = resolvePersistedWorkspaceAttribution({
    existingWorkspaceRoot: existing?.workspaceRoot,
    candidateWorkspaceRoot: workspaceRoot
  });
  const optional = mergeOptionalFields(state, existing);
  const chatMcpServers = mergeComposerPins(state, existing);
  const filing = carrySessionFiling(
    existing,
    state.messages.filter((message) => message.role === "user").length,
    args.storedUserCount
  );
  return {
    id,
    ...(autoTitle ? { title: autoTitle } : {}),
    ...workspaceAttr,
    ...filing,
    ...carrySessionRunOrigin(existing),
    createdAt: existing?.createdAt ?? Date.now(),
    // Recency is conversation activity only (`transcriptHasNewActivity`).
    updatedAt: activity ? Date.now() : (args.existingUpdatedAt ?? Date.now()),
    settings: redactSettingsForPersistence(settings),
    messages,
    ...(todos ? { todos } : {}),
    ...(activeTodoObligationEpochId ? { activeTodoObligationEpochId } : {}),
    ...(contextEpoch ? { contextEpoch } : {}),
    ...(optional.workingFolder
      ? {
          workingFolder: optional.workingFolder,
          grants: [makeWorkspaceGrant("working-folder", optional.workingFolder, "write")]
        }
      : {}),
    ...(chatMcpServers ? { chatMcpServers } : {}),
    ...(optional.activeModel ? { activeModel: optional.activeModel } : {}),
    ...(optional.activeProvider ? { activeProvider: optional.activeProvider } : {}),
    ...(optional.chatThinkingMode ? { chatThinkingMode: optional.chatThinkingMode } : {}),
    ...(optional.approvalMode ? { approvalMode: optional.approvalMode } : {}),
    ...(optional.repoRoot ? { repoRoot: optional.repoRoot } : {}),
    ...(optional.worktreePath ? { worktreePath: optional.worktreePath } : {}),
    ...(optional.gitBranch ? { gitBranch: optional.gitBranch } : {})
  };
}
