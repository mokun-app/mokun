/**
 * The Chat tab's sidebar before layout (Swift `ChatProjectTree`): every chat
 * project in the runtime's order (pinned first, then the user's) with its unarchived
 * chats, and the shared space's chats as one run. Pure: built from
 * `listSessions({ scope: "all" })` rows and the project index. The chats keep
 * the runtime's order inside each project (pinned, then recent); the Code
 * tab's list never mixes workspaces and does not come through here.
 */

import {
  sessionRowStatus,
  type SessionActivityMap,
  type SessionRowStatus
} from "../../application/session-activity.js";
import {
  isListedSession,
  type ChatProjectSummary,
  type SessionSummary
} from "../../application/session-store.js";
import { SHARED_CHAT_PROJECT_ID } from "../../domain/new-chat-target.js";
import { trimTrailing } from "../../domain/char-trim.js";

/**
 * Projects shown before "Show more": about five collapsed rows fit under the
 * nav rows of a 760 pt window beside the open project's chats.
 * @provenance design
 */
export const VISIBLE_PROJECT_LIMIT = 5;
/**
 * Chats shown inside an expanded project before "Show more chats".
 * @provenance design
 */
export const VISIBLE_CHAT_LIMIT = 8;

export interface ChatProjectNode {
  project: ChatProjectSummary;
  /** The project's unarchived chats in the runtime's order. */
  sessions: SessionSummary[];
}

export interface ChatProjectTree {
  projects: ChatProjectNode[];
  /** The shared space's chats, pinned first then in the runtime's order: the "Chats" section, never a project row. */
  shared: SessionSummary[];
  /** Archived chats of every chat project (the Archive row). */
  archivedCount: number;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** A folder path in one spelling, so a row and a project index agree on it. */
function normalizedRoot(path: string): string {
  return trimTrailing(path.replace(/\\/g, "/"), "/");
}

/**
 * The project a row belongs to: the runtime's `projectId`, else the project
 * whose folder holds it. A row with no folder at all is a shared-space chat.
 */
export function projectIdOfSession(
  session: SessionSummary,
  idByRoot: ReadonlyMap<string, string>
): string | null {
  const id = text(session.projectId);
  if (id) return id;
  const root = text(session.workspaceRoot);
  if (!root) return SHARED_CHAT_PROJECT_ID;
  return idByRoot.get(normalizedRoot(root)) ?? null;
}

const NO_PROJECTS: ReadonlySet<string> = new Set();

/** A pinned chat first, then the rest, each in the order given: the sidebar's one continuous run. */
export function pinnedFirst(sessions: readonly SessionSummary[]): SessionSummary[] {
  return [
    ...sessions.filter((session) => session.pinnedAt !== undefined),
    ...sessions.filter((session) => session.pinnedAt === undefined)
  ];
}

/**
 * `sessions` are the catalog rows (archived ones included, they only count);
 * `projects` the project index, the only source of project rows. Design projects never belong to
 * this tree.
 */
export function buildChatProjectTree(
  sessions: readonly SessionSummary[],
  projects: readonly ChatProjectSummary[],
  /** Archived projects: their chats are not listed, whatever the catalog still carries. */
  archivedProjectIds: ReadonlySet<string> = NO_PROJECTS
): ChatProjectTree {
  const known = projects.filter((project) => !project.design);
  const idByRoot = new Map<string, string>();
  for (const project of known) {
    if (project.workspaceRoot) idByRoot.set(normalizedRoot(project.workspaceRoot), project.id);
  }
  const byProject = new Map<string, SessionSummary[]>();
  let archivedCount = 0;
  for (const session of sessions) {
    if (session.projectDesign || !isListedSession(session)) continue;
    if (session.archivedAt !== undefined) {
      archivedCount += 1;
      continue;
    }
    const id = projectIdOfSession(session, idByRoot);
    if (id === null || archivedProjectIds.has(id)) continue;
    // Only the project index mints a row: a chat naming a project it does not list is dropped.
    if (id !== SHARED_CHAT_PROJECT_ID && !known.some((project) => project.id === id)) continue;
    byProject.set(id, [...(byProject.get(id) ?? []), session]);
  }
  const nodes = known
    .filter(
      (project) => project.isSharedChatSpace !== true && project.id !== SHARED_CHAT_PROJECT_ID
    )
    .map((project): ChatProjectNode => ({ project, sessions: byProject.get(project.id) ?? [] }));
  const sharedRows = byProject.get(SHARED_CHAT_PROJECT_ID) ?? [];
  return {
    projects: nodes,
    shared: pinnedFirst(sharedRows),
    archivedCount
  };
}

/** The project holding chat `sessionId`; the shared space's id for a chat without a project. */
export function projectIdContaining(
  tree: ChatProjectTree,
  sessionId: string | null
): string | null {
  if (!sessionId) return null;
  if (tree.shared.some((row) => row.id === sessionId)) {
    return SHARED_CHAT_PROJECT_ID;
  }
  return (
    tree.projects.find((node) => node.sessions.some((row) => row.id === sessionId))?.project.id ??
    null
  );
}

/** One chat row of the tree, wherever it sits. */
export function sessionInTree(tree: ChatProjectTree, sessionId: string): SessionSummary | null {
  for (const node of tree.projects) {
    const hit = node.sessions.find((row) => row.id === sessionId);
    if (hit) return hit;
  }
  return tree.shared.find((row) => row.id === sessionId) ?? null;
}

export interface Cut<T> {
  visible: T[];
  /** What "Show N more" would reveal. */
  hidden: number;
}

export function cutOff<T>(
  items: readonly T[],
  limit: number,
  showsAll: boolean,
  isKept: (item: T) => boolean
): Cut<T> {
  if (showsAll || items.length <= limit) return { visible: [...items], hidden: 0 };
  const visible = items.filter((item, index) => index < limit || isKept(item));
  return { visible, hidden: items.length - visible.length };
}

/** The first projects, plus the open chat's project when it is further down: it is never hidden. */
export function visibleProjects(
  tree: ChatProjectTree,
  options: { showsAll: boolean; openProjectId: string | null; limit?: number }
): Cut<ChatProjectNode> {
  return cutOff(
    tree.projects,
    options.limit ?? VISIBLE_PROJECT_LIMIT,
    options.showsAll,
    (node) => node.project.id === options.openProjectId
  );
}

/** The first chats of a project, plus the open chat when it is further down. */
export function visibleChats(
  sessions: readonly SessionSummary[],
  options: { showsAll: boolean; openSessionId: string | null; limit?: number }
): Cut<SessionSummary> {
  return cutOff(
    sessions,
    options.limit ?? VISIBLE_CHAT_LIMIT,
    options.showsAll,
    (row) => row.id === options.openSessionId
  );
}

/**
 * What a project row says about its chats, from the runtime's
 * `sessionActivity` (with `unseenCompletions` folded in as `done`): the same
 * meanings the chat rows' status marks carry, never re-derived from transcripts.
 */
export interface ChatProjectAttention {
  /** Chats waiting for the user's approval or answer. */
  needsYou: number;
  running: number;
  /** A run finished in the background and its chat was not opened since. */
  hasUnseenResult: boolean;
}

export function chatProjectAttention(
  sessions: readonly SessionSummary[],
  activity: SessionActivityMap,
  openSessionId: string | null
): ChatProjectAttention {
  const result: ChatProjectAttention = { needsYou: 0, running: 0, hasUnseenResult: false };
  for (const session of sessions) {
    const status: SessionRowStatus | null = sessionRowStatus(activity[session.id]);
    if (status === "needsApproval" || status === "needsInput") result.needsYou += 1;
    else if (status === "running") result.running += 1;
    // The chat on screen has its result in view.
    else if (
      status === null &&
      activity[session.id]?.done === true &&
      session.id !== openSessionId
    ) {
      result.hasUnseenResult = true;
    }
  }
  return result;
}

/**
 * The project the client should serve for the open chat, once per (chat,
 * project) pair: null while the row has no project yet, when it is already
 * served, or when the project is unknown or a design.
 */
export function projectToFollow(
  session: Pick<SessionSummary, "projectId"> | null,
  projects: readonly ChatProjectSummary[],
  servedRoot: string
): ChatProjectSummary | null {
  const id = text(session?.projectId);
  if (!id) return null;
  const project = projects.find((candidate) => candidate.id === id);
  if (!project?.workspaceRoot || project.design) return null;
  return normalizedRoot(project.workspaceRoot) === normalizedRoot(servedRoot) ? null : project;
}
