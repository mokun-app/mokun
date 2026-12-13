/**
 * Moving a chat to another chat project (`moveSessionToProject`; Swift
 * `ChatSessionMoveModel` / `SessionMoveRefusal`). The runtime decides whether
 * the move may happen; this decodes its answer, words a refusal in the UI
 * language and names what did not come along.
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { isRecord } from "../domain/is-record.js";
import { SHARED_CHAT_PROJECT_ID } from "../domain/new-chat-target.js";
import { uiText } from "../i18n/ui-text.js";
import type { ChatProjectSummary } from "./session-store.js";

export interface SessionMoveResult {
  sessionId: string;
  projectId: string;
  /** The target project's folder, the chat's new `workspaceRoot`. */
  projectRoot: string;
  /** Folder grants of the chat that pointed into the source project; the runtime dropped them. */
  droppedFolders: string[];
  /** Files the chat kept in the project (`library/<name>`) that stayed in the source project. */
  keptFilesLeft: string[];
}

export type SessionMoveOutcome =
  | { kind: "moved"; result: SessionMoveResult }
  | { kind: "refused"; text: string };

const REFUSAL_KEYS = {
  unavailable: "chatTree.refusal.unavailable",
  session_not_found: "chatTree.refusal.sessionNotFound",
  not_a_chat: "chatTree.refusal.notAChat",
  project_not_found: "chatTree.refusal.projectNotFound",
  session_running: "chatTree.refusal.sessionRunning",
  session_waiting: "chatTree.refusal.sessionWaiting",
  session_incognito: "chatTree.refusal.sessionIncognito",
  design_project: "chatTree.refusal.designProject",
  same_project: "chatTree.refusal.sameProject",
  target_exists: "chatTree.refusal.targetExists",
  move_failed: "chatTree.refusal.moveFailed"
} as const;

/** The reason in the UI language; a code newer than this client shows the runtime's own sentence. */
export function moveRefusalText(code: string, runtimeError: string): string {
  if (Object.hasOwn(REFUSAL_KEYS, code)) {
    return uiText(REFUSAL_KEYS[code as keyof typeof REFUSAL_KEYS]);
  }
  return runtimeError.length > 0 ? runtimeError : uiText("chatTree.refusal.other");
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function readSessionMoveOutcome(outcome: ExecuteOutcome): SessionMoveOutcome {
  if (outcome.kind !== "ok") return { kind: "refused", text: outcome.message };
  const wire = outcome.result;
  if (!isRecord(wire) || wire.success !== true) {
    const code = isRecord(wire) && typeof wire.code === "string" ? wire.code : "";
    const error = isRecord(wire) && typeof wire.error === "string" ? wire.error : "";
    return { kind: "refused", text: moveRefusalText(code, error) };
  }
  return {
    kind: "moved",
    result: {
      sessionId: typeof wire.sessionId === "string" ? wire.sessionId : "",
      projectId: typeof wire.projectId === "string" ? wire.projectId : "",
      projectRoot: typeof wire.projectRoot === "string" ? wire.projectRoot : "",
      droppedFolders: strings(wire.droppedFolders),
      keptFilesLeft: strings(wire.keptFilesLeft)
    }
  };
}

export function moveSessionParams(
  sessionId: string,
  projectId: string,
  copyMemories: boolean
): { sessionId: string; projectId: string; copyMemories?: true } {
  return { sessionId, projectId, ...(copyMemories ? { copyMemories: true as const } : {}) };
}

export function isSharedChatProject(project: Pick<ChatProjectSummary, "id" | "isSharedChatSpace">) {
  return project.isSharedChatSpace === true || project.id === SHARED_CHAT_PROJECT_ID;
}

/** "Chats" for the shared space, which is no project row. */
export function moveProjectName(project: ChatProjectSummary): string {
  return isSharedChatProject(project) ? uiText("chatTree.chats") : project.name;
}

function lastComponent(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/** "Moved to B · Folder access not carried over: data · Stayed in A: report": what did not come along. */
export function movedText(
  target: ChatProjectSummary,
  source: ChatProjectSummary | null,
  result: Pick<SessionMoveResult, "droppedFolders" | "keptFilesLeft">
): string {
  const parts: string[] = [uiText("chatTree.moved.to", { target: moveProjectName(target) })];
  if (result.droppedFolders.length > 0) {
    parts.push(
      uiText("chatTree.moved.folders", {
        folders: result.droppedFolders.map(lastComponent).join(", ")
      })
    );
  }
  if (result.keptFilesLeft.length > 0) {
    parts.push(
      uiText("chatTree.moved.kept", {
        origin: source ? moveProjectName(source) : uiText("chatTree.moved.previous"),
        files: result.keptFilesLeft.map(lastComponent).join(", ")
      })
    );
  }
  return parts.join(" · ");
}

/** The other chat projects, pinned then recent, and the shared space last. */
export function moveTargets(
  projects: readonly ChatProjectSummary[],
  sourceProjectId: string
): ChatProjectSummary[] {
  const others = projects.filter((project) => !project.design && project.id !== sourceProjectId);
  const named = others
    .filter((project) => !isSharedChatProject(project))
    .sort(
      (left, right) =>
        Number(right.pinned === true) - Number(left.pinned === true) ||
        (right.updatedAt ?? 0) - (left.updatedAt ?? 0) ||
        left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" })
    );
  return [...named, ...others.filter(isSharedChatProject)];
}
