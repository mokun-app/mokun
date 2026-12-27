// ── Which runtime a phone's conversation lives in ─────────────────────────
// Every conversation has one writer on the Mac: a chat-project chat the chat runtime,
// a code (or legacy, rootless) conversation the code runtime of its repo. Two runtimes
// on one session would silently overwrite each other (last write wins), so a phone
// listener opens and creates only what its own runtime owns. The phone reaches a code
// conversation through the owning code runtime's listener (`/code/<projectId>/…`,
// `companion-proxy.ts`), never through the chat runtime.
import { statSync } from "node:fs";
import path from "node:path";

import {
  IpcRequestError,
  getSessionsDir,
  listSessions,
  noteSuppressedError,
  sessionStoredExists
} from "@mokun/runtime";

import { classifyChatSession } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** `chat`: the chat runtime hosts it. `code`: a code runtime does (or none, for a legacy chat). */
export type SessionRoute = "chat" | "code";

type RouteContext = Pick<GuiRuntimeContext, "configDir" | "unsavedSessions">;

/** The route of a conversation with this recorded workspace; a session with no record is new, a chat. */
function routeOfRecordedWorkspace(
  ctx: Pick<RouteContext, "configDir">,
  record: { known: boolean; workspaceRoot?: string | undefined }
): SessionRoute {
  if (!record.known) return "chat";
  return classifyChatSession(record.workspaceRoot, ctx.configDir).kind === "chat" ? "chat" : "code";
}

function recordedWorkspaceOf(ctx: RouteContext, sessionId: string) {
  const unsaved = ctx.unsavedSessions?.peek(sessionId)?.workspaceOverride;
  if (unsaved) return { known: true, workspaceRoot: unsaved };
  const meta = listSessions().find((candidate) => candidate.id === sessionId);
  return { known: meta !== undefined, workspaceRoot: meta?.workspaceRoot };
}

export function sessionRoute(ctx: RouteContext, sessionId: string): SessionRoute {
  return routeOfRecordedWorkspace(ctx, recordedWorkspaceOf(ctx, sessionId));
}

/** Every stored conversation that is not a chat: what the phone loses with code chats off. */
export function codeConversationIds(configDir: string): ReadonlySet<string> {
  const routes = new Map<string | undefined, SessionRoute>();
  const ids = new Set<string>();
  for (const { id, workspaceRoot } of listSessions()) {
    let route = routes.get(workspaceRoot);
    if (!route) {
      route = routeOfRecordedWorkspace({ configDir }, { known: true, workspaceRoot });
      routes.set(workspaceRoot, route);
    }
    if (route === "code") ids.add(id);
  }
  return ids;
}

/** What changes when the store is written; null while it cannot be told. */
function sessionStoreStamp(): string | null {
  const database = path.join(getSessionsDir(), "sessions.db");
  try {
    const main = statSync(database);
    const log = statSync(`${database}-wal`, { throwIfNoEntry: false });
    return [main.mtimeMs, main.size, log?.mtimeMs, log?.size].join(":");
  } catch (error) {
    noteSuppressedError("companion-session-route.stamp", error, "probe");
    return null;
  }
}

/** `codeConversationIds`, read again only once the store was written: cheap enough per frame. */
export function followCodeConversationIds(configDir: string): () => ReadonlySet<string> {
  let seen: string | null = null;
  let ids: ReadonlySet<string> = new Set();
  return () => {
    const stamp = sessionStoreStamp();
    if (stamp === null || stamp !== seen) {
      ids = codeConversationIds(configDir);
      seen = stamp;
    }
    return ids;
  };
}

/** Fail closed: the chat runtime's phone listener opens no code conversation. */
export function assertChatListenerMayOpenSession(ctx: RouteContext, sessionId: string): void {
  if (sessionRoute(ctx, sessionId) === "chat") return;
  throw new IpcRequestError(403, "Code conversations cannot be opened from the chat runtime");
}

/**
 * A code runtime's phone listener shows this repo's conversations and new ones, never a
 * chat or another repo's: a second runtime would hold a session this one does not own.
 */
export function assertCodeListenerMayOpenSession(
  ctx: RouteContext & Pick<GuiRuntimeContext, "workspaceHash">,
  sessionId: string
): void {
  const recorded = recordedWorkspaceOf(ctx, sessionId);
  if (!recorded.known) return;
  const c = classifyChatSession(recorded.workspaceRoot, ctx.configDir);
  if (c.kind === "code" && c.projectId === ctx.workspaceHash) return;
  throw new IpcRequestError(403, "This conversation belongs to another runtime");
}

/**
 * A phone opens only a conversation that is there: live, kept unsaved or stored. Opening
 * any other id would create an empty chat on the computer, so a phone that still shows a
 * deleted chat would bring it back; a new one starts with `createSession` alone. Worded as
 * the answer the apps already read as a gone chat.
 */
export function assertPhoneSessionExists(
  ctx: Pick<GuiRuntimeContext, "sessionHost" | "unsavedSessions">,
  sessionId: string
): void {
  if (ctx.sessionHost.get(sessionId) || ctx.unsavedSessions.peek(sessionId)) return;
  if (sessionStoredExists(sessionId)) return;
  const message = `Session ${sessionId} is not open in this runtime`;
  throw new IpcRequestError(404, message, "session_not_open");
}
