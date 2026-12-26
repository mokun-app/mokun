import fs from "node:fs";
import path from "node:path";

import { CHATS_DIR } from "../../workspace/chat-session-layout.js";
import { canonicalizeSessionWorkspace } from "../../tools/workspace-write/session-workspace-scope.js";
import { dropKeptMoves, readKeptMoves } from "../../workspace/chat-kept.js";
import { listSessions, type updateSessionRecord } from "../../sessions/session-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { resolveChatSessionTrees } from "../../sessions/project-deletion.js";
import type { AgentStore } from "../store/agent-store.js";

import { findChatProject } from "../../chat/chat-project-index.js";
import type { ProjectRecord } from "../../chat/chat-project-types.js";
import { classifyChatSession, isDesignProjectRoot } from "../../chat/chat-project-context.js";
import { treeSpellings, type RecordMove, rebaseRecord } from "./session-path-rebase.js";

// ── Move a chat to another chat project ─────────────────────────────────────
// The chat's files (`<project>/chats/<id>/`, whole tree) and its record move;
// what belongs to the source project (library, documents, memories, its
// read-only paths) stays. The record rewrite is the commit point: a failed
// step before it puts the files back, so the chat is in exactly one project.
// Every part runs synchronously, so no other request sees the chat between
// its disposal and its re-focus.

/** Why `moveSessionToProject` moved nothing; the client words each in its own language. */
export type MoveSessionToProjectCode =
  | "unavailable"
  | "session_not_found"
  | "not_a_chat"
  | "project_not_found"
  | "session_running"
  | "session_waiting"
  | "session_incognito"
  | "design_project"
  | "same_project"
  | "target_exists"
  | "move_failed";

export type MoveSessionToProjectResult =
  | {
      success: true;
      sessionId: string;
      projectId: string;
      /** The target project's folder (the chat's new `workspaceRoot`). */
      projectRoot: string;
      /** False for a chat that never wrote a file (it had no folder to move). */
      movedFiles: boolean;
      /** Folder grants of the chat that pointed into the source project: dropped, asked again. */
      droppedFolders: string[];
      /**
       * Library entries (`library/<name>`) this chat had kept: they stay with the
       * source project (the chat has no grant there), the chat's record of them is
       * dropped, and the chat no longer finds them under its old paths. Absent when none.
       */
      keptFilesLeft?: string[];
      /** A copy across volumes could not remove the source folder; it is safe to delete. */
      sourceLeftover?: true;
      /** With `copyMemories`: how many of the chat's memories the target project now holds. */
      memoriesCopied?: number;
    }
  | { success: false; code: MoveSessionToProjectCode; error: string };

/** What the move reads of a live chat. */
export interface MovableScope {
  readonly sessionId: string;
  readonly incognito?: boolean;
  readonly store: AgentStore;
}

/** What the move asks of the process that holds the live chats. `S` is that process's own chat type. */
export interface SessionMoveHost<S extends MovableScope = MovableScope> {
  isChatMode: boolean;
  configDir: string;
  sessionHost: {
    get(sessionId: string): S | undefined;
    hasFocus(): boolean;
    readonly focused: S;
    dispose(sessionId: string, options: { save: boolean }): void;
  };
  /** Running, or waiting on the user. */
  isBusy(scope: S): boolean;
  saveScope(scope: S): void;
  updateRecord: typeof updateSessionRecord;
  /** Copy the memories the chat wrote in the source project to the target project. */
  copyMemories(plan: { sessionId: string; sourceRoot: string; targetRoot: string }): {
    copied: number;
  };
  /** Show the chat again after the move. */
  refocus(sessionId: string): void;
}

type MoveInput = { sessionId: string; projectId: string; copyMemories?: boolean };
type Refusal = Extract<MoveSessionToProjectResult, { success: false }>;

/** The file operations of the move; tests replace them to fail a step. */
export interface MoveFileOps {
  rename(from: string, to: string): void;
  copyTree(from: string, to: string): void;
  remove(target: string): void;
}

const NODE_FILE_OPS: MoveFileOps = {
  rename: (from, to) => fs.renameSync(from, to),
  copyTree: (from, to) =>
    fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }),
  remove: (target) => fs.rmSync(target, { recursive: true, force: true })
};

function refuse(code: MoveSessionToProjectCode, error: string): Refusal {
  return { success: false, code, error };
}

export interface MovePlan {
  sessionId: string;
  sourceRoot: string;
  source: ProjectRecord | undefined;
  target: ProjectRecord;
  targetRoot: string;
}

function isDesign(record: ProjectRecord | undefined, root: string): boolean {
  return Boolean(record?.design) || isDesignProjectRoot(root);
}

/** The chat's busy state as a refusal, if it has one. */
function busyRefusal<S extends MovableScope>(
  ctx: SessionMoveHost<S>,
  sessionId: string
): Refusal | null {
  const scope = ctx.sessionHost.get(sessionId);
  if (!scope) return null;
  if (scope.incognito) return refuse("session_incognito", "An incognito chat cannot be moved");
  if (!ctx.isBusy(scope)) return null;
  const state = scope.store.getState();
  return state.generating || state.isLoading
    ? refuse("session_running", "Stop the running turn before moving this chat")
    : refuse("session_waiting", "Answer the open question before moving this chat");
}

function planMove<S extends MovableScope>(
  ctx: SessionMoveHost<S>,
  input: MoveInput
): MovePlan | Refusal {
  if (!ctx.isChatMode) {
    return refuse("unavailable", "Only the chat runtime moves chats between projects");
  }
  const busy = busyRefusal(ctx, input.sessionId);
  if (busy) return busy;
  // A chat that just finished may not have reached the store yet.
  const live = ctx.sessionHost.get(input.sessionId);
  if (live) ctx.saveScope(live);
  const stored = listSessions().find((meta) => meta.id === input.sessionId);
  if (!stored) return refuse("session_not_found", "Unknown chat");
  const sourceRoot = stored.workspaceRoot;
  if (!sourceRoot || classifyChatSession(sourceRoot, ctx.configDir).kind !== "chat") {
    return refuse("not_a_chat", "This conversation does not belong to a chat project");
  }
  const target = findChatProject(ctx.configDir, input.projectId);
  if (!target) return refuse("project_not_found", "Unknown chat project");
  const targetRoot = canonicalizeSessionWorkspace(target.rootPath);
  const source = findChatProject(
    ctx.configDir,
    classifyChatSession(sourceRoot, ctx.configDir).projectId
  );
  if (isDesign(source, sourceRoot) || isDesign(target, targetRoot)) {
    return refuse("design_project", "Designs are moved from the Design tab");
  }
  if (canonicalizeSessionWorkspace(sourceRoot) === targetRoot) {
    return refuse("same_project", "The chat is already in that project");
  }
  return { sessionId: input.sessionId, sourceRoot, source, target, targetRoot };
}

// ── Files ───────────────────────────────────────────────────────────────────

interface TreeMove {
  /** The source is no longer needed (a copy across volumes leaves it behind until the record committed). */
  finish(): boolean;
  /** Put everything back as it was. */
  undo(): void;
}

function isCrossDevice(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "EXDEV";
}

/**
 * Move `from` to `to` (which must not exist): a rename on one volume, else a
 * copy into a staging folder beside `to` renamed into place, the source
 * removed by `finish` only. A step that throws leaves the source as it was and
 * no trace at `to`.
 */
function moveTree(from: string, to: string, ops: MoveFileOps): TreeMove {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    ops.rename(from, to);
    return { finish: () => true, undo: () => ops.rename(to, from) };
  } catch (error) {
    if (!isCrossDevice(error)) throw error;
  }
  const staging = path.join(path.dirname(to), `.moving-${path.basename(to)}`);
  try {
    ops.remove(staging);
    ops.copyTree(from, staging);
    ops.rename(staging, to);
  } catch (error) {
    ops.remove(staging);
    ops.remove(to);
    throw error;
  }
  return {
    finish: () => {
      try {
        ops.remove(from);
        return !fs.existsSync(from);
      } catch (error) {
        noteSuppressedError("session-project-move.remove-source", error, "best-effort");
        return false;
      }
    },
    undo: () => ops.remove(to)
  };
}

/** `chats/<id>` of a project, checked against its real parent (a symlinked `chats/` is refused). */
function sessionTree(
  ctx: Pick<SessionMoveHost, "configDir">,
  root: string,
  sessionId: string
): string {
  const tree = resolveChatSessionTrees(ctx.configDir, sessionId, [root]).find(
    (entry) => path.basename(path.dirname(entry)) === CHATS_DIR
  );
  if (!tree) throw new Error("The project is not a managed chat folder");
  return tree;
}

function assertParentInside(root: string, tree: string): void {
  const parent = path.dirname(tree);
  if (fs.realpathSync(parent) !== path.join(fs.realpathSync(root), CHATS_DIR)) {
    throw new Error("The target chat folder resolves outside its project");
  }
}

// ── The move ────────────────────────────────────────────────────────────────

function reopen<S extends MovableScope>(
  ctx: SessionMoveHost<S>,
  sessionId: string,
  wasFocused: boolean
): void {
  if (!wasFocused) return;
  try {
    ctx.refocus(sessionId);
  } catch (error) {
    noteSuppressedError("session-project-move.refocus", error, "best-effort");
  }
}

/** Move chat `sessionId` to the chat project `projectId` (a project id, or `default-chat`). */
export function moveSessionBetweenProjects<S extends MovableScope>(
  ctx: SessionMoveHost<S>,
  input: MoveInput,
  ops: MoveFileOps = NODE_FILE_OPS
): MoveSessionToProjectResult {
  const plan = planMove(ctx, input);
  if ("success" in plan) return plan;
  const from = sessionTree(ctx, plan.sourceRoot, plan.sessionId);
  const to = sessionTree(ctx, plan.targetRoot, plan.sessionId);
  if (fs.existsSync(to)) {
    return refuse("target_exists", "The target project already has a folder for this chat");
  }
  const wasFocused =
    ctx.sessionHost.hasFocus() && ctx.sessionHost.focused.sessionId === plan.sessionId;
  // Saved and released first: nothing writes the old record or folder after this.
  ctx.sessionHost.dispose(plan.sessionId, { save: true });
  const movedFiles = fs.existsSync(from);
  const outcome: RecordMove = { dropped: [], keptLeft: [] };
  let tree: TreeMove | undefined;
  try {
    if (movedFiles) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      assertParentInside(plan.targetRoot, to);
      tree = moveTree(from, to, ops);
    }
    const committed = ctx.updateRecord(plan.sessionId, (data) => {
      outcome.dropped = [];
      rebaseRecord(data, plan, { from, spellings: treeSpellings(plan, from), to }, outcome);
      return true;
    });
    if (!committed) throw new Error("The chat record could not be updated");
    // Its kept files stay with the source project; the record's rows would name the target's library.
    outcome.keptLeft = [
      ...new Set(readKeptMoves(to).map((move) => move.to.split("/").slice(0, 2).join("/")))
    ];
    dropKeptMoves(to);
  } catch (error) {
    undoQuietly(tree);
    reopen(ctx, plan.sessionId, wasFocused);
    return refuse("move_failed", unknownErrorMessage(error));
  }
  const leftover = tree ? !tree.finish() : false;
  const memories = input.copyMemories === true ? ctx.copyMemories(plan) : undefined;
  reopen(ctx, plan.sessionId, wasFocused);
  return {
    success: true,
    sessionId: plan.sessionId,
    projectId: plan.target.id,
    projectRoot: plan.targetRoot,
    movedFiles,
    droppedFolders: outcome.dropped,
    ...(outcome.keptLeft.length > 0 ? { keptFilesLeft: outcome.keptLeft } : {}),
    ...(leftover ? { sourceLeftover: true } : {}),
    ...(memories ? { memoriesCopied: memories.copied } : {})
  };
}

function undoQuietly(tree: TreeMove | undefined): void {
  try {
    tree?.undo();
  } catch (error) {
    noteSuppressedError("session-project-move.undo", error, "best-effort");
  }
}
