/**
 * The Code tab's sidebar before layout (Swift `CodeWorkspaceTree` +
 * `CodeWorkspaceModel`): every code folder the window opened (the native
 * recents) plus the one in front. The one in front lists its runtime's own
 * catalog; the others their rows of the code runtime's every-workspace listing
 * (`listSessions({ scope: "all" })`). A code runtime
 * serves one workspace, so the chats of the others carry their status from
 * the shell's probe of their own runtimes (`probe_workspace_runtimes`).
 * Pure: the runtimes own the data.
 */

import { isRecord } from "../../domain/is-record.js";
import { DEFAULT_PROJECT_ICON_ID, nameColorId } from "../../domain/project-appearance.js";
import { workspacePathKey } from "../../domain/workspace-path.js";
import {
  EMPTY_SESSION_ACTIVITY,
  readSessionActivity,
  withUnseenCompletions,
  type SessionActivityMap
} from "../../application/session-activity.js";
import {
  isListedSession,
  type ChatProjectSummary,
  type SessionSummary
} from "../../application/session-store.js";
import { NO_FOLDER_RANKING, type CodeFolderRanking } from "../../application/code-folder-order.js";
import { chatProjectAttention, type ChatProjectAttention } from "./chat-project-tree.js";

/** What the shell's runtimes of the other workspaces say, keyed by `workspacePathKey`. */
export interface WorkspaceRuntimes {
  /** Workspaces with a parked runtime: opening them attaches at once. */
  pooled: ReadonlySet<string>;
  /** Workspaces whose runtime has a chat mid-run (or did not answer). */
  busy: ReadonlySet<string>;
  /** Those runtimes' own `sessionActivity` rows, `unseenCompletions` folded in. */
  activity: SessionActivityMap;
}

export const NO_WORKSPACE_RUNTIMES: WorkspaceRuntimes = {
  pooled: new Set(),
  busy: new Set(),
  activity: EMPTY_SESSION_ACTIVITY
};

/** Validates the probe's wire list; malformed rows are dropped. */
export function readWorkspaceRuntimes(raw: unknown): WorkspaceRuntimes {
  if (!Array.isArray(raw)) return NO_WORKSPACE_RUNTIMES;
  const pooled = new Set<string>();
  const busy = new Set<string>();
  let activity: Record<string, SessionActivityMap[string]> = {};
  for (const row of raw) {
    if (!isRecord(row) || typeof row.workspace !== "string" || row.workspace.length === 0) continue;
    const key = workspacePathKey(row.workspace);
    if (row.pooled === true) pooled.add(key);
    if (row.busy !== false) busy.add(key);
    const rows = withUnseenCompletions(
      readSessionActivity(row.sessionActivity, EMPTY_SESSION_ACTIVITY),
      row.unseenCompletions
    );
    activity = { ...activity, ...rows };
  }
  return { pooled, busy, activity };
}

/** A code folder the tree lists: from the native recents or the window's own. */
export interface CodeFolder {
  root: string;
  name: string;
  /** The recents record that authorizes opening it (none for a window handed its folder). */
  recentId?: string;
  /** ms epoch the folder was last opened. */
  lastOpened?: number;
}

export interface CodeProjectNode {
  /** `workspacePathKey` of the folder: the node's id. */
  id: string;
  folder: CodeFolder;
  /** The folder in the shape the shared project row draws: a folder glyph, the colour its name picks. */
  project: ChatProjectSummary;
  /** Its unarchived chats in the runtime's order. */
  sessions: SessionSummary[];
}

function folderProject(id: string, folder: CodeFolder, pinned: boolean): ChatProjectSummary {
  return {
    id,
    name: folder.name,
    workspaceRoot: folder.root,
    icon: DEFAULT_PROJECT_ICON_ID,
    color: nameColorId(folder.name),
    ...(pinned ? { pinned: true } : {})
  };
}

/** Every listed folder by id: the recents' record keeps the lease, the window's own entry its name. */
function foldersById(
  folders: readonly CodeFolder[],
  active: CodeFolder | null
): Map<string, CodeFolder> {
  const byId = new Map<string, CodeFolder>();
  for (const folder of active ? [active, ...folders] : folders) {
    const id = workspacePathKey(folder.root);
    const known = byId.get(id);
    if (!known) byId.set(id, folder);
    else if (!known.recentId && folder.recentId)
      byId.set(id, { ...known, ...folder, name: known.name });
  }
  return byId;
}

/**
 * The unarchived chats of each listed folder, and how many archived ones those folders hold. The
 * folder in front lists its runtime's own catalog (`activeSessions`) once it serves it; every other
 * chat lands under the folder holding it, and one of a folder not listed is not shown.
 */
function placeChats(
  byId: ReadonlyMap<string, CodeFolder>,
  activeId: string | null,
  activeSessions: readonly SessionSummary[] | null,
  sessions: readonly SessionSummary[]
): { chats: Map<string, SessionSummary[]>; archived: number } {
  const ownCatalog = activeId !== null && activeSessions !== null;
  const chats = new Map<string, SessionSummary[]>();
  let archived = 0;
  const place = (id: string, session: SessionSummary): void => {
    if (!isListedSession(session)) return;
    if (session.archivedAt !== undefined) archived += 1;
    else chats.set(id, [...(chats.get(id) ?? []), session]);
  };
  if (ownCatalog) for (const session of activeSessions) place(activeId, session);
  for (const session of sessions) {
    if (!session.workspaceRoot) continue;
    const id = workspacePathKey(session.workspaceRoot);
    if ((ownCatalog && id === activeId) || !byId.has(id)) continue;
    place(id, session);
  }
  return { chats, archived };
}

/**
 * `folders` in recents order (last opened first), the folder in front added when missing;
 * `activeSessions` the catalog of the folder in front — null while the runtime in front does not
 * serve it yet (a switch), when that folder's rows of the every-workspace listing `sessions`
 * stand in; otherwise those rows are ignored (the runtime's own catalog is the fresher one).
 * Pinned folders lead, then the user's order; a folder the user has not placed yet comes before the
 * placed ones, the last opened first — chat activity never moves a folder.
 */
export function buildCodeProjectTree(
  folders: readonly CodeFolder[],
  active: CodeFolder | null,
  activeSessions: readonly SessionSummary[] | null,
  sessions: readonly SessionSummary[],
  ranking: CodeFolderRanking = NO_FOLDER_RANKING
): CodeProjectNode[] {
  const byId = foldersById(folders, active);
  const activeId = active ? workspacePathKey(active.root) : null;
  const { chats } = placeChats(byId, activeId, activeSessions, sessions);
  const nodes = [...byId].map(([id, folder]): CodeProjectNode => ({
    id,
    folder,
    project: folderProject(id, folder, ranking.pinned.has(id)),
    sessions: chats.get(id) ?? []
  }));
  const place = (node: CodeProjectNode): number => ranking.order.indexOf(node.id);
  // A window's own folder without a recents record has no opening time: it is the newest.
  const opened = (node: CodeProjectNode): number =>
    node.folder.lastOpened ?? (node.id === activeId ? Number.MAX_SAFE_INTEGER : 0);
  return nodes.sort((left, right) => {
    const pinned = Number(right.project.pinned === true) - Number(left.project.pinned === true);
    if (pinned !== 0) return pinned;
    const [from, to] = [place(left), place(right)];
    if (from >= 0 && to >= 0) return from - to;
    if (from >= 0 || to >= 0) return from >= 0 ? 1 : -1;
    return opened(right) - opened(left) || left.folder.name.localeCompare(right.folder.name);
  });
}

/** Archived chats of the listed folders: what the Archive row counts beside the archived projects. */
export function codeArchivedCount(
  folders: readonly CodeFolder[],
  active: CodeFolder | null,
  activeSessions: readonly SessionSummary[] | null,
  sessions: readonly SessionSummary[]
): number {
  const activeId = active ? workspacePathKey(active.root) : null;
  return placeChats(foldersById(folders, active), activeId, activeSessions, sessions).archived;
}

/** The node holding chat `sessionId`. */
export function codeNodeContaining(
  nodes: readonly CodeProjectNode[],
  sessionId: string | null
): CodeProjectNode | null {
  if (!sessionId) return null;
  return nodes.find((node) => node.sessions.some((row) => row.id === sessionId)) ?? null;
}

/**
 * The status of one chat row: the runtime in front answers for its own workspace's chats, the
 * probed runtime for the others'.
 */
export function codeChatActivity(
  live: SessionActivityMap,
  runtimes: WorkspaceRuntimes
): SessionActivityMap {
  if (Object.keys(runtimes.activity).length === 0) return live;
  return { ...runtimes.activity, ...live };
}

/**
 * What a folder row says about its chats: the one in front reads the live `sessionActivity`; any
 * other reads the rows its runtime's probe returned, and counts as running when that runtime is
 * busy but its rows could not be read. A sleeping folder says nothing.
 */
export function codeProjectAttention(
  node: CodeProjectNode,
  activeId: string | null,
  live: SessionActivityMap,
  runtimes: WorkspaceRuntimes,
  openSessionId: string | null
): ChatProjectAttention {
  if (node.id === activeId) return chatProjectAttention(node.sessions, live, openSessionId);
  const result = chatProjectAttention(node.sessions, runtimes.activity, null);
  if (result.needsYou === 0 && result.running === 0 && runtimes.busy.has(node.id)) {
    return { ...result, running: 1 };
  }
  return result;
}

/** Whether a folder's runtime is warm: the one in front always is. */
export function codeFolderAsleep(
  node: CodeProjectNode,
  activeId: string | null,
  runtimes: WorkspaceRuntimes
): boolean {
  return node.id !== activeId && !runtimes.pooled.has(node.id);
}

/** The folder in front without a runtime: put to sleep, or one that cannot be reached. */
export type CodeFrontState = "asleep" | "failed" | null;

export function codeFrontState(view: {
  asleep?: boolean | undefined;
  connection: string;
}): CodeFrontState {
  if (view.asleep) return "asleep";
  return ["failed", "incompatible", "stopped"].includes(view.connection) ? "failed" : null;
}

/** What the row of one folder says about its runtime. */
export function codeRowState(
  node: CodeProjectNode,
  activeId: string | null,
  config: {
    frontState?: CodeFrontState | undefined;
    runtimes: WorkspaceRuntimes;
    activeSessions: readonly unknown[] | null;
  }
): { quiet: CodeFrontState; loading: boolean } {
  const own = node.id === activeId ? (config.frontState ?? null) : null;
  const asleep = codeFolderAsleep(node, activeId, config.runtimes);
  return {
    quiet: asleep ? "asleep" : own,
    // The folder in front lists nothing until its runtime serves it: loading, not empty.
    loading: node.id === activeId && own === null && config.activeSessions === null
  };
}

/** Whether "Put to sleep" is offered: a working chat is never the price of a slot. */
export type CodeSleepVerdict = "allowed" | "working" | "terminalRunning" | "asleep";

export function codeSleepVerdict(
  node: CodeProjectNode,
  activeId: string | null,
  activeIsWorking: boolean,
  runtimes: WorkspaceRuntimes,
  /** Folders whose runtime a terminal tab holds. */
  terminalRoots: readonly string[] = []
): CodeSleepVerdict {
  if (codeFolderAsleep(node, activeId, runtimes)) return "asleep";
  const working = node.id === activeId ? activeIsWorking : runtimes.busy.has(node.id);
  if (working) return "working";
  return terminalRoots.some((root) => workspacePathKey(root) === node.id)
    ? "terminalRunning"
    : "allowed";
}
