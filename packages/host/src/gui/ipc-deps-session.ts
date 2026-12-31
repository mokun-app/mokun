import os from "node:os";
import {
  loadSessionWorktree,
  mergeBoundSessionWorktree,
  startSessionWorktree
} from "./session-worktree-lifecycle.js";
import path from "node:path";

import {
  chatSessionRoot,
  companionListRow,
  projectRowFields,
  IpcRequestError,
  listSessions,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  readSession,
  renameSession,
  rewindUndoRow,
  fileSession,
  timeSessionOp,
  type IpcServerDeps,
  type SessionListParams,
  type TurnFidelityPlane
} from "@mokun/runtime";
import { filterRunChats } from "@mokun/runtime";
import { existingAgentRunHub } from "@mokun/runtime";
import { archivedProjectRoots } from "@mokun/runtime";
import { classifyChatSession, isDesignProjectRoot } from "@mokun/runtime";
import { codeRootState, isServableCodeRoot } from "./companion-code-projects.js";
import { focusedProjectOf, hostFocusCell, type FocusCell } from "./focus-cell.js";
import { listFocusedProjectSessions } from "./session-search-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { effectiveWorkingFolder } from "@mokun/runtime";
import { loadSessionMigrating } from "./session-persist.js";
import { moveSessionToProject } from "./session-project-move.js";
import {
  chatProjectRootOfSession,
  discardBoundSessionWorktree
} from "./session-worktree-wiring.js";

type CreateSessionOptions = Parameters<NonNullable<IpcServerDeps["createSession"]>>[0];

/**
 * A chat without a user message is an empty one startup or a delete left, and stays off the
 * list, except the one on screen and one restored to its start whose "Undo" still stands.
 */
function isListedChat(
  ctx: GuiRuntimeContext,
  chat: { id: string; messageCount?: number },
  focusedId: string
): boolean {
  if (chat.id === focusedId || (chat.messageCount ?? 0) > 0) return true;
  const live = ctx.sessionHost?.get(chat.id);
  return live !== undefined && rewindUndoRow(live.store) !== undefined;
}

function listFocusedSessions(ctx: GuiRuntimeContext, cell: FocusCell) {
  const focusedId = cell.sessionId();
  // A list read never writes: the sidebar completes the live chat's row from
  // its own state (SessionListCatalog) and every real save publishes
  // `sessionListUpdated`. Flushing here made each list RPC rewrite the
  // transcript — which re-triggered the chat-mode dir watcher and its
  // broadcast, a self-sustaining save/refresh loop while idle.
  // The phone on the chat runtime lists the whole global store (project-grouped
  // there); the window the project on screen (one runtime serves several projects).
  const rows = filterRunChats(
    ctx,
    timeSessionOp(
      "list.scan",
      () => listFocusedProjectSessions(ctx, cell.audience, () => focusedProjectOf(ctx, cell).root),
      { sessionId: focusedId }
    ).filter((s) => isListedChat(ctx, s, focusedId)),
    focusedId
  );
  if (cell.audience === "host") return rows;
  return phoneListRows(ctx, rows, focusedId);
}

/**
 * For a phone: the chats it may see that `listed` leaves out although they exist (an empty
 * chat not on screen, an agent's run chat that does not matter right now). A code chat no
 * runtime can serve is not among them: the phone drops its copy of that one.
 */
function unlistedPhoneSessions(
  ctx: GuiRuntimeContext,
  cell: FocusCell,
  listed: ReadonlyArray<{ id: string }>
): string[] | undefined {
  if (cell.audience === "host") return undefined;
  const shown = new Set(listed.map((row) => row.id));
  return listFocusedProjectSessions(ctx, cell.audience)
    .filter((s) => !shown.has(s.id) && !isUnservedCodeRow(ctx, s.workspaceRoot))
    .map((s) => s.id);
}

function isUnservedCodeRow(ctx: GuiRuntimeContext, root: string | undefined): boolean {
  if (classifyChatSession(root, ctx.configDir).kind !== "code") return false;
  const state = root ? codeRootState(root, ctx.configDir) : "none";
  return state !== "served" && state !== "unmounted";
}

/**
 * The phone's rows. A code chat whose volume is not mounted stays listed, marked
 * `unavailable`: it is only away for now, and a row that leaves the list tells a phone to
 * drop its copy of the chat. One whose repo no runtime can serve is left out, unless it is
 * the focused one the chat view has to find.
 */
function phoneListRows(
  ctx: GuiRuntimeContext,
  rows: ReturnType<typeof listSessions>,
  focusedId: string
) {
  const states = new Map<string, ReturnType<typeof codeRootState>>();
  const stateOf = (root: string): ReturnType<typeof codeRootState> => {
    const state = states.get(root) ?? codeRootState(root, ctx.configDir);
    states.set(root, state);
    return state;
  };
  return rows.flatMap((s) => {
    const row = companionListRow(s, classifyChatSession(s.workspaceRoot, ctx.configDir), {
      design: s.workspaceRoot !== undefined && isDesignProjectRoot(s.workspaceRoot)
    });
    if (row.kind !== "code") return [row];
    const state = s.workspaceRoot ? stateOf(s.workspaceRoot) : "none";
    if (state === "unmounted") return [{ ...row, unavailable: true as const }];
    return state === "served" || s.id === focusedId ? [row] : [];
  });
}

/**
 * A host client's tree listing (`listSessions({ scope: "all" })`): the rows of every
 * project this runtime kind shows, each with its project's fields and its own
 * `workspaceRoot` (no path scrubbing — the host is the owner). A chat runtime lists
 * chat projects (design projects only on request), a code runtime the code sessions
 * of workspaces that still exist. Metadata only: no scope is opened, nothing written.
 */
function listAllProjectSessions(
  ctx: GuiRuntimeContext,
  cell: FocusCell,
  params: SessionListParams
) {
  const focusedId = cell.hasFocus() ? cell.sessionId() : "";
  const wantedKind = ctx.isChatMode ? "chat" : "code";
  const classified = new Map<string, ReturnType<typeof classifyChatSession>>();
  const designs = new Map<string, boolean>();
  const servable = new Map<string, boolean>();
  const archivedRoots = archivedProjectRoots(ctx.configDir);
  const rows = filterRunChats(
    ctx,
    timeSessionOp("list.scan", () => listSessions(), { sessionId: focusedId }).filter((s) =>
      isListedChat(ctx, s, focusedId)
    ),
    focusedId
  );
  return rows.flatMap((meta) => {
    const root = meta.workspaceRoot;
    if (!root) return [];
    if (!classified.has(root)) classified.set(root, classifyChatSession(root, ctx.configDir));
    const c = classified.get(root)!;
    if (c.kind !== wantedKind) return [];
    if (c.kind === "code") {
      if (!servable.has(root)) servable.set(root, isServableCodeRoot(root, ctx.configDir));
      if (!servable.get(root)) return [];
      return [{ ...meta, ...projectRowFields(c, false) }];
    }
    if (!designs.has(root)) designs.set(root, isDesignProjectRoot(root));
    const design = designs.get(root) === true;
    if (design && params.includeDesigns !== true) return [];
    const archived = archivedRoots.has(path.resolve(root));
    if (archived && params.includeArchivedProjects !== true) return [];
    return [
      { ...meta, ...projectRowFields(c, design), ...(archived ? { projectArchived: true } : {}) }
    ];
  });
}

/**
 * The folders a companion read of `sessionId` (default: the focused chat) is
 * scrubbed against: the repo, worktree and chat folders of that conversation, the
 * runtime's own, and the user's home.
 */
export function companionPathRootsOf(
  ctx: GuiRuntimeContext,
  sessionId?: string,
  cell: FocusCell = hostFocusCell(ctx)
): { roots: string[]; home: string } {
  const id = sessionId ?? (cell.hasFocus() ? cell.focused().sessionId : "");
  const roots: (string | null | undefined)[] = [ctx.workspaceRoot, ctx.configDir];
  if (id) {
    const projectRoot = chatProjectRootOfSession(ctx, id);
    roots.push(projectRoot, chatSessionRoot(projectRoot, id));
    const live = ctx.sessionHost.get(id);
    if (live) {
      roots.push(
        live.workspaceOverride,
        effectiveWorkingFolder(ctx, live)?.path,
        live.controller.workspaceRoot
      );
    } else {
      const stored = listSessions().find((meta) => meta.id === id);
      roots.push(stored?.workspaceRoot, stored?.worktreePath);
    }
  }
  return {
    roots: roots.filter((root): root is string => typeof root === "string" && root !== ""),
    home: os.homedir()
  };
}

/**
 * A phone's new conversation is shown in the phone's view only, so the Mac window keeps its
 * chat. On a code runtime it is the own repo's (named by project id, never a path); on the
 * chat runtime in the chat project the phone named, if any.
 */
function createPhoneSession(
  ctx: GuiRuntimeContext,
  options: CreateSessionOptions,
  cell: FocusCell
) {
  if (options?.projectId !== undefined && options.projectId !== ctx.workspaceHash) {
    throw new IpcRequestError(403, "This runtime does not serve that code project");
  }
  const workspace = ctx.isChatMode ? options?.workspaceRoot : ctx.workspaceRoot;
  const { sessionId } = cell.createSession(
    true,
    workspace,
    options?.incognito === true ? { incognito: true } : {}
  );
  return { sessionId };
}

function createSessionFromOptions(
  ctx: GuiRuntimeContext,
  options: CreateSessionOptions,
  cell: FocusCell
) {
  if (cell.audience === "phone") return createPhoneSession(ctx, options, cell);
  if (options?.projectId !== undefined) {
    throw new IpcRequestError(403, "This runtime does not serve that code project");
  }
  return cell.createSession(
    false,
    options?.workspaceRoot,
    options?.useWorktree === true ||
      options?.branchName ||
      options?.background === true ||
      options?.incognito === true
      ? {
          ...(options.useWorktree === true ? { useWorktree: true as const } : {}),
          ...(options.branchName ? { branchName: options.branchName } : {}),
          ...(options.background === true ? { background: true } : {}),
          ...(options.incognito === true ? { incognito: true } : {})
        }
      : undefined
  );
}

/** Session listing, loading, creation, filing and focus. */
export function sessionIpcDeps(
  ctx: GuiRuntimeContext,
  turnFidelity: TurnFidelityPlane,
  cell: FocusCell = hostFocusCell(ctx)
): Required<
  Pick<
    IpcServerDeps,
    | "listAllSessions"
    | "listSessions"
    | "unlistedSessionIds"
    | "loadSession"
    | "loadRestoredSessionMessages"
    | "loadRestoredSessionMessagePage"
    | "readSession"
    | "searchEverything"
    | "createSession"
    | "forkSession"
    | "provisionSessionWorktree"
    | "discardSessionWorktree"
    | "startSessionWorktree"
    | "loadSessionWorktree"
    | "mergeSessionWorktree"
    | "moveSessionToProject"
    | "switchSession"
    | "renameSession"
    | "fileSession"
    | "turnFidelity"
    | "companionPathRoots"
  >
> {
  return {
    // Library page titles: every project's chats (metadata reader, no transcripts).
    listAllSessions: () => listSessions(),
    listSessions: (params) =>
      params?.scope === "all" && cell.audience === "host"
        ? listAllProjectSessions(ctx, cell, params)
        : listFocusedSessions(ctx, cell),
    unlistedSessionIds: (listed) => unlistedPhoneSessions(ctx, cell, listed),
    loadSession: (id: string) => {
      cell.assertMayOpen(id);
      return loadSessionMigrating(ctx, id);
    },
    loadRestoredSessionMessages: (id: string) =>
      loadRestoredSessionMessages(id, (sessionId) => loadSessionMigrating(ctx, sessionId)),
    loadRestoredSessionMessagePage: (id, beforeOrder, limit) =>
      loadRestoredSessionMessagePage(id, beforeOrder, limit),
    readSession: (id: string) => readSession(id),
    searchEverything: (params) => ctx.globalSearchService.search(params),
    createSession: (options) => createSessionFromOptions(ctx, options, cell),
    forkSession: (input) => cell.forkSession(input.messageId, input.sessionId),
    provisionSessionWorktree: (sessionId, options) =>
      ctx.provisionSessionWorktree(sessionId, options),
    discardSessionWorktree: (input) => discardBoundSessionWorktree(ctx, input),
    startSessionWorktree: (input) => startSessionWorktree(ctx, input),
    loadSessionWorktree: (input) => loadSessionWorktree(ctx, input),
    mergeSessionWorktree: (input) => mergeBoundSessionWorktree(ctx, input),
    moveSessionToProject: (input) => moveSessionToProject(ctx, input, undefined, cell),
    switchSession: (id: string) => {
      cell.assertMayOpen(id);
      cell.switchTo(id);
    },
    renameSession: (id: string, title: string) => renameSession(id, title),
    fileSession: (id, change) => {
      const filed = fileSession(id, change);
      if (filed && change.archived === true) {
        existingAgentRunHub(ctx)?.ledger.settleChatRemoved(id, "archived");
        // A chat filed away does not stay on screen; a running one goes on behind it.
        if (cell.hasFocus() && cell.sessionId() === id) cell.createSession();
      }
      return filed;
    },
    turnFidelity,
    companionPathRoots: (sessionId) => companionPathRootsOf(ctx, sessionId, cell)
  };
}
