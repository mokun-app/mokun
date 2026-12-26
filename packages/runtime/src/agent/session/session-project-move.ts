import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { CHATS_DIR } from "../../chat/chat-session-layout.js";
import { canonicalizeSessionWorkspace } from "../../tools/workspace-write/session-workspace-scope.js";
import { dropKeptMoves, readKeptMoves } from "../../chat/chat-kept.js";
import { listSessions, type updateSessionRecord } from "../../sessions/session-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { normalizeWorkspaceGrants } from "../../tools/definitions/handlers/sandbox-roots.js";
import { resolveChatSessionTrees } from "../../sessions/project-deletion.js";
import { sessionWorkingFolder } from "../../sessions/session-grants.js";
import type { AgentStore } from "../store/agent-store.js";
import type { SessionData } from "../../sessions/session-data.js";

import { findChatProject } from "../../chat/chat-project-index.js";
import type { ProjectRecord } from "../../chat/chat-project-types.js";
import { classifyChatSession, isDesignProjectRoot } from "../../chat/chat-project-context.js";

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

interface MovePlan {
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

// ── Record ──────────────────────────────────────────────────────────────────

type PathRule = { pattern: RegExp; to: string };

function pathRule(from: string, to: string): PathRule {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Followed by anything but an id character: `chats/<id>` never matches `chats/<id>-copy`.
  return { pattern: new RegExp(`${escaped}(?![A-Za-z0-9_-])`, "g"), to };
}

/** Both spellings the transcript holds: the path itself and its file-URL form. */
function pathRules(from: string, to: string): PathRule[] {
  return [pathRule(from, to), pathRule(pathToFileURL(from).pathname, pathToFileURL(to).pathname)];
}

function rebaseValue(value: unknown, rules: readonly PathRule[]): unknown {
  if (typeof value === "string") {
    return rules.reduce(
      (text, rule) => (text.includes("/") ? text.replace(rule.pattern, () => rule.to) : text),
      value
    );
  }
  if (Array.isArray(value)) return value.map((entry) => rebaseValue(entry, rules));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, rebaseValue(entry, rules)])
    );
  }
  return value;
}

/** `folder` relative to the first of `roots` it lies inside (spelled as given or through links), else null. */
function relativeInside(folder: string, roots: readonly string[]): string | null {
  for (const root of roots) {
    for (const [inner, outer] of [
      [folder, root],
      [canonicalizeSessionWorkspace(folder), canonicalizeSessionWorkspace(root)]
    ] as const) {
      const relative = path.relative(outer, inner);
      if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
        return relative;
      }
    }
  }
  return null;
}

/** Folders of the source project the chat keeps no access to: its tree minus the chat's own, and its read-only paths. */
function sourceOwned(plan: MovePlan): string[] {
  const readOnly = (plan.source?.readOnlyPaths ?? []).flatMap((entry) => {
    const entryPath = (entry as { path?: unknown } | null)?.path;
    return typeof entryPath === "string" && path.isAbsolute(entryPath) ? [entryPath] : [];
  });
  return [plan.sourceRoot, ...readOnly];
}

/** Every spelling of the chat's folder a record or transcript may hold (the index's, the record's, the canonical one). */
function treeSpellings(plan: MovePlan, canonical: string): string[] {
  const roots = [plan.sourceRoot, plan.source?.rootPath].filter(
    (root): root is string => typeof root === "string"
  );
  return [
    ...new Set([
      canonical,
      ...roots.map((root) => path.join(path.resolve(root), CHATS_DIR, plan.sessionId))
    ])
  ];
}

interface RecordMove {
  dropped: string[];
  /** `library/<name>` entries the chat had kept in the source project. */
  keptLeft: string[];
}

/**
 * The persisted record in its new project. Its working-folder grant follows the
 * chat's own tree, stays when it lies outside the source project and is dropped
 * (asked again) when it points into it. The transcript's absolute paths into
 * the chat's tree follow the move; the context baseline of the old project is
 * dropped so the next turn builds the new one's.
 */
function rebaseRecord(
  data: SessionData,
  plan: MovePlan,
  trees: { from: string; spellings: readonly string[]; to: string },
  outcome: RecordMove
): void {
  const rules = trees.spellings.flatMap((spelling) => pathRules(spelling, trees.to));
  const owned = sourceOwned(plan);
  const place = (folder: string): string | null => {
    const inTree = relativeInside(folder, [trees.from, ...trees.spellings]);
    if (inTree !== null) return path.join(trees.to, inTree);
    return relativeInside(folder, owned) !== null ? null : folder;
  };
  const grants = normalizeWorkspaceGrants(data.grants).flatMap((grant) => {
    const moved = place(grant.path);
    if (moved === null) outcome.dropped.push(grant.path);
    return moved === null ? [] : [{ ...grant, path: moved }];
  });
  const folder = sessionWorkingFolder(data);
  const keptFolder = folder ? place(folder) : null;
  if (folder && keptFolder === null && !outcome.dropped.includes(folder))
    outcome.dropped.push(folder);
  delete data.workingFolder;
  delete data.grants;
  if (keptFolder) data.workingFolder = keptFolder;
  if (grants.length > 0) data.grants = grants;
  data.messages = rebaseValue(data.messages, rules) as SessionData["messages"];
  if (data.todos) data.todos = rebaseValue(data.todos, rules) as NonNullable<SessionData["todos"]>;
  delete data.contextEpoch;
  data.workspaceRoot = plan.targetRoot;
  data.projectName = path.basename(plan.targetRoot);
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
