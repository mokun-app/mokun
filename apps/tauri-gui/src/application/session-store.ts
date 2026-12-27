/**
 * Session/project catalog, selection and search state.
 *
 * Authority: `packages/runtime/src/ipc/protocol.ts` (`IpcMethodMap` session
 * methods) for operation shapes; Swift `SessionSummary`
 * (`MokunModels+Settings.swift`) for field semantics. The runtime stays the
 * source of truth and confirms every mutation before these transitions run.
 *
 * One runtime hosts several live chats: selecting a
 * chat focuses it and never cancels another chat's run, so there is no
 * read-only browse overlay. `selectedSessionId` is the focused chat; the
 * snapshot's `sessionId` re-syncs it. Deleting the selected session never
 * clears the selection locally — the runtime refocuses and the next snapshot
 * says which chat is shown.
 *
 * Order and filing (Archive / Pin) are runtime-owned (`session-list-filing.ts`):
 * `listSessions` arrives in the one sidebar order — pinned, recent, then
 * archived (most recently archived first) — and the catalog keeps it.
 */
import type { DesignFactView } from "../domain/design-catalog.js";
import { isRecord } from "../domain/is-record.js";

/** Which agent started a chat and how; absent on chats the user started. */
export interface SessionRunOrigin {
  agent: string;
  /** `unknown`: a kind newer than this client; shown neutrally. */
  trigger: "mention" | "schedule" | "folder" | "manual" | "test" | "external" | "unknown";
  /** ISO time of the occurrence a schedule run was made for. */
  scheduledFor?: string;
  /** ISO time the run started; with `scheduledFor` it tells "caught up" from "on time". */
  startedAt?: string;
  /** A preview: built-in writes were only listed. */
  dryRun?: true;
  /** Paths of the new files a folder run was started for. */
  newFiles?: string[];
  /** What was typed after `@name`, or what an outside start sent. */
  extraText?: string;
}

export interface SessionSummary {
  id: string;
  title: string | null;
  /** ms epoch — synthetic rows must also use ms so recency sort stays comparable. */
  updatedAt: number;
  messageCount?: number;
  projectName?: string;
  workspaceRoot?: string;
  /** `listSessions({ scope: "all" })` rows: the chat project the row belongs to and its look. */
  projectId?: string;
  projectIcon?: string;
  projectColor?: string;
  projectPinned?: boolean;
  gitBranch?: string;
  worktreePath?: string;
  /** ms epoch; present = archived (shown in the Archived list, not the main list). */
  archivedAt?: number;
  /** ms epoch; present = pinned (leads the main list). */
  pinnedAt?: number;
  /** A chat created here that the runtime has not catalogued (no message sent yet): never a sidebar row. */
  unsent?: true;
  /** The start of the last answer as one plain line (`listSessions`); absent for a chat without one. */
  preview?: string;
  /** Set on agent run chats. */
  origin?: SessionRunOrigin;
  /** Set on chats read in from another assistant (`importAssistants`): read-only. */
  importedFrom?: { app: string; batchId: string };
  /** ISO time the user first opened a run chat. */
  openedAt?: string;
  [key: string]: unknown;
}

export interface ChatProjectSummary {
  id: string;
  name: string;
  workspaceRoot?: string;
  icon?: string;
  color?: string;
  pinned?: boolean;
  /** Place in the runtime's listing (`listProjects` rows come in this order). */
  order?: number;
  summary?: string;
  /** A design's first message while it waits for delivery (the project's runtime sends it). */
  pendingBrief?: string;
  documentCount?: number;
  readOnlyPathCount?: number;
  updatedAt?: number;
  isSharedChatSpace?: boolean;
  /** Archived: out of the lists, its automations paused (`updateChatProject` `archived`). */
  archived?: boolean;
  /** ms epoch the project was archived. */
  archivedAt?: number;
  /** The folder every chat of the project may read and write (the project's, never a chat's own). */
  workingFolder?: { path: string; label: string };
  /** Swift `WorkspaceInstructionFile.marker` when present. */
  instructionMarker?: string;
  /** Design tab projects only (`domain/design-catalog.ts`). */
  design?: DesignFactView;
  /** A chat project's design system: the pack system's id. */
  designSystem?: string;
  /** A chat project's design system: the title of the library system copied into it. */
  importedDesignSystem?: string;
  [key: string]: unknown;
}

/** Whether a sidebar lists the row: a created-but-unsent chat has none until its first message. */
export function isListedSession(session: SessionSummary): boolean {
  return session.unsent !== true;
}

export interface SessionStoreState {
  /** Valid catalog entries in the runtime's sidebar order (never re-sorted here). */
  sessions: SessionSummary[];
  /** The focused chat: switch/create/fork success and snapshots set it. */
  selectedSessionId: string | null;
  projects: ChatProjectSummary[];
  /** The runtime has answered a listing at least once: an empty catalog is then really empty. */
  listed?: true;
}

export const INITIAL_SESSION_STORE: SessionStoreState = {
  sessions: [],
  selectedSessionId: null,
  projects: []
};

function hasId(value: unknown): value is { id: string } {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0;
}

function filingTime(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

const RUN_TRIGGERS = ["mention", "schedule", "folder", "manual", "test", "external"];

function readRunOrigin(value: unknown): SessionRunOrigin | undefined {
  if (!isRecord(value) || typeof value.agent !== "string" || value.agent.length === 0) {
    return undefined;
  }
  if (typeof value.trigger !== "string") return undefined;
  // An origin kind this client has no wording for keeps the record, shown neutrally.
  const trigger = RUN_TRIGGERS.includes(value.trigger) ? value.trigger : "unknown";
  return {
    agent: value.agent,
    trigger: trigger as SessionRunOrigin["trigger"],
    ...(typeof value.scheduledFor === "string" ? { scheduledFor: value.scheduledFor } : {}),
    ...(typeof value.startedAt === "string" ? { startedAt: value.startedAt } : {}),
    ...(value.dryRun === true ? { dryRun: true as const } : {}),
    ...(Array.isArray(value.newFiles)
      ? { newFiles: value.newFiles.filter((path): path is string => typeof path === "string") }
      : {}),
    ...(typeof value.extraText === "string" ? { extraText: value.extraText } : {})
  };
}

function readImportedFrom(value: unknown): SessionSummary["importedFrom"] {
  if (!isRecord(value) || typeof value.app !== "string" || typeof value.batchId !== "string") {
    return undefined;
  }
  return { app: value.app, batchId: value.batchId };
}

function readSessionSummary(value: unknown): SessionSummary | null {
  if (!hasId(value)) return null;
  const { updatedAt, title, archivedAt, pinnedAt, origin, openedAt, importedFrom, ...rest } =
    value as Record<string, unknown>;
  const archived = filingTime(archivedAt);
  const pinned = filingTime(pinnedAt);
  const runOrigin = readRunOrigin(origin);
  const imported = readImportedFrom(importedFrom);
  return {
    ...rest,
    id: value.id,
    title: typeof title === "string" ? title : null,
    updatedAt: typeof updatedAt === "number" ? updatedAt : 0,
    ...(archived !== undefined ? { archivedAt: archived } : {}),
    ...(pinned !== undefined ? { pinnedAt: pinned } : {}),
    ...(runOrigin ? { origin: runOrigin } : {}),
    ...(imported ? { importedFrom: imported } : {}),
    ...(runOrigin && typeof openedAt === "string" ? { openedAt } : {})
  } as SessionSummary;
}

/**
 * A provisional (not yet catalogued) row goes where the runtime would put a
 * fresh chat: first among the unpinned active rows. The next refresh replaces it.
 */
function withProvisional(sessions: SessionSummary[], row: SessionSummary): SessionSummary[] {
  const rest = sessions.filter((s) => s.id !== row.id);
  const at = rest.findIndex((s) => s.pinnedAt === undefined || s.archivedAt !== undefined);
  return at < 0 ? [...rest, row] : [...rest.slice(0, at), row, ...rest.slice(at)];
}

/** Main list vs Archived list — a filter over the runtime order, never a sort. */
export function splitSessionCatalog(sessions: readonly SessionSummary[]): {
  active: SessionSummary[];
  archived: SessionSummary[];
} {
  return {
    active: sessions.filter((s) => s.archivedAt === undefined),
    archived: sessions.filter((s) => s.archivedAt !== undefined)
  };
}

/**
 * The Archive row shows only when the open project holds an archived chat; while the
 * Archive page is open it stays, so the page never strands the user. The runtime scopes
 * the catalog to the served workspace, so the count is per project.
 */
export function archiveRowVisible(archivedCount: number, archivePageOpen: boolean): boolean {
  return archivedCount > 0 || archivePageOpen;
}

/** Replace the catalog wholesale (listSessions / sessionListUpdated). */
export function catalogReplaced(state: SessionStoreState, sessions: unknown): SessionStoreState {
  if (!Array.isArray(sessions)) return state;
  const valid: SessionSummary[] = [];
  for (const entry of sessions) {
    const summary = readSessionSummary(entry);
    if (summary) valid.push(summary);
  }
  // Provisional selected session: the backend only catalogues sessions after
  // their first message, but the Swift client keeps the fresh chat visible
  // (selected) from the moment it is created. Mirror that: keep the selected
  // id's provisional row when the catalog does not know it yet.
  const selected = state.selectedSessionId;
  if (selected && !valid.some((s) => s.id === selected)) {
    const existing = state.sessions.find((s) => s.id === selected);
    if (existing) return { ...state, listed: true, sessions: withProvisional(valid, existing) };
  }
  return { ...state, listed: true, sessions: valid };
}

/** Focus a chat (after switchSession success or a snapshot naming it). */
export function sessionSelected(state: SessionStoreState, id: string): SessionStoreState {
  if (id.length === 0) return state;
  if (state.selectedSessionId === id) return state;
  return { ...state, selectedSessionId: id };
}

/**
 * Handle createSession success: the runtime always creates a real chat and
 * focuses it, even while another chat generates. Provisional catalog entry,
 * selected; the provisional row (ms `updatedAt`) is replaced by the next
 * catalog refresh.
 */
export function sessionCreated(
  state: SessionStoreState,
  sessionId: string,
  projectId?: string
): SessionStoreState {
  if (sessionId.length === 0) return state;
  const provisional: SessionSummary = {
    id: sessionId,
    title: null,
    updatedAt: Date.now(),
    unsent: true,
    ...(projectId ? { projectId } : {})
  };
  const sessions = withProvisional(state.sessions, provisional);
  return { ...state, sessions, selectedSessionId: sessionId };
}

/** Fork success behaves like a create: the new chat is focused. */
export function sessionForked(state: SessionStoreState, sessionId: string): SessionStoreState {
  const created = sessionCreated(state, sessionId);
  // A fork carries its history: its row is real from the start.
  return {
    ...created,
    sessions: created.sessions.map((row) => {
      if (row.id !== sessionId) return row;
      const { unsent: _unsent, ...listed } = row;
      return listed;
    })
  };
}

export function sessionRenamed(
  state: SessionStoreState,
  id: string,
  title: string
): SessionStoreState {
  if (id.length === 0) return state;
  if (!state.sessions.some((s) => s.id === id)) return state;
  return {
    ...state,
    sessions: state.sessions.map((s) => (s.id === id ? { ...s, title } : s))
  };
}

/**
 * Archive / pin success, applied until the next catalog refresh brings the
 * runtime's row and order. Archived rows move behind the active ones; the
 * relative order inside each group is untouched (no client comparator).
 */
export function sessionFiled(
  state: SessionStoreState,
  id: string,
  change: { archived?: boolean; pinned?: boolean },
  now: number = Date.now()
): SessionStoreState {
  const row = state.sessions.find((s) => s.id === id);
  if (!row) return state;
  const next: SessionSummary = { ...row };
  if (change.archived === true) next.archivedAt = row.archivedAt ?? now;
  if (change.archived === false) delete next.archivedAt;
  if (change.pinned === true) next.pinnedAt = row.pinnedAt ?? now;
  if (change.pinned === false) delete next.pinnedAt;
  const others = state.sessions.filter((s) => s.id !== id);
  const { active, archived } = splitSessionCatalog(others);
  const sessions =
    next.archivedAt !== undefined
      ? [...active, next, ...archived]
      : next.pinnedAt !== undefined
        ? [next, ...active, ...archived]
        : withProvisional([...active, ...archived], next);
  return { ...state, sessions };
}

/**
 * Move success, applied until the next catalog refresh brings the row's new
 * project fields: the chat keeps its place, its selection and its order.
 */
export function sessionMoved(
  state: SessionStoreState,
  id: string,
  to: { projectId: string; projectRoot: string }
): SessionStoreState {
  if (!state.sessions.some((s) => s.id === id)) return state;
  return {
    ...state,
    sessions: state.sessions.map((s) => {
      if (s.id !== id) return s;
      const next: SessionSummary = { ...s, projectId: to.projectId, workspaceRoot: to.projectRoot };
      delete next.projectName;
      delete next.projectIcon;
      delete next.projectColor;
      delete next.projectPinned;
      return next;
    })
  };
}

/**
 * Delete success: drop the catalog row (mirroring Swift cache eviction). The selection is intentionally preserved —
 * the focused chat arrives via snapshot/switch, not local delete.
 */
export function sessionDeleted(state: SessionStoreState, id: string): SessionStoreState {
  if (id.length === 0) return state;
  if (!state.sessions.some((s) => s.id === id)) return state;
  return {
    ...state,
    sessions: state.sessions.filter((s) => s.id !== id)
  };
}

export function projectsReplaced(state: SessionStoreState, projects: unknown): SessionStoreState {
  if (!Array.isArray(projects)) return state;
  const valid: ChatProjectSummary[] = [];
  for (const entry of projects) {
    if (!hasId(entry)) continue;
    const name = (entry as { name?: unknown }).name;
    if (typeof name !== "string") continue;
    valid.push(entry as ChatProjectSummary);
  }
  return { ...state, projects: valid };
}

/**
 * Project delete success: drop the project and every session the runtime
 * reports removed. Selection is preserved, as in sessionDeleted.
 */
export function projectDeleted(
  state: SessionStoreState,
  projectId: string,
  deletedSessionIds: string[]
): SessionStoreState {
  if (projectId.length === 0) return state;
  const removed = new Set(deletedSessionIds);
  return {
    ...state,
    projects: state.projects.filter((p) => p.id !== projectId),
    sessions: state.sessions.filter((s) => !removed.has(s.id))
  };
}
