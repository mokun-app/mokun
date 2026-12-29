/**
 * The persisted shape of one chat (`SessionData`) and the partial state a save
 * merges over it.
 */

import type { TodoItem } from "../tools/todo.js";
import type { AppSettings } from "../settings/app-settings.js";
import type { PersistedContextEpoch } from "./context-epoch-persist.js";
import type { WorkspaceGrant } from "../tools/sandbox-roots.js";
import type { SessionFilingFields } from "./session-list-filing.js";
import type { SessionRunFields } from "./session-run-origin.js";

/** Archive / pin metadata (`archivedAt` / `pinnedAt`) — see `session-list-filing.ts`. */
export interface SessionData extends SessionFilingFields, SessionRunFields {
  id: string;
  messages: Array<{
    role: string;
    text: string;
    createdAt: number;
    order?: number;
    [key: string]: unknown;
  }>;
  /** Active task list at the time the session was saved. */
  todos?: TodoItem[];
  /** Active ask obligation epoch for completion gating. */
  activeTodoObligationEpochId?: string | null;
  /**
   * Context Epoch plane — the ambient baseline and its values, so a restarted
   * chat keeps its system prompt byte for byte.
   */
  contextEpoch?: PersistedContextEpoch;
  settings: AppSettings;
  createdAt: number;
  updatedAt: number;
  /** Absolute path of the workspace this session belongs to. */
  workspaceRoot?: string;
  /** Human-readable project name derived from the workspace folder name. */
  projectName?: string;
  /** Auto-generated title from the first user message (truncated to 60 chars). */
  title?: string;
  /**
   * Main repository root when this session is bound to a git worktree.
   * `workspaceRoot` stays the project key for list/delete scope.
   */
  repoRoot?: string;
  /** Absolute worktree checkout path — effective cwd when set. */
  worktreePath?: string;
  /** Branch checked out in `worktreePath` (sidebar + merge-back). */
  gitBranch?: string;
  /** Chat working folder (legacy field, still written for older builds/clients). */
  workingFolder?: string;
  /** Workspace grants — canonical; migrated from `workingFolder` on read (session-grants.ts). */
  grants?: WorkspaceGrant[];
  /**
   * Chat-mode composer MCP pins for this session (not global AppSettings).
   * Older files may carry `chatToolGroups` or `chatSkills` — ignored on read.
   */
  chatMcpServers?: string[];
  /**
   * Live model id that served this chat (`AgentState.activeModel`), distinct
   * from settings.defaultModel. Debug/replay must not lie about which model
   * actually ran.
   */
  activeModel?: string;
  /**
   * Provider `activeModel` runs on — together they are the chat's composer
   * pick (`main` role), restored when the chat is opened again.
   */
  activeProvider?: string;
  /** The chat's own thinking level (`AgentState.chatThinkingMode`); absent = the app setting. */
  chatThinkingMode?: string;
  /** What the chat may do without asking (`AgentState.approvalMode`); absent = never picked. */
  approvalMode?: string;
}

export type SessionSaveState = {
  messages: Array<{ role: string; text: string; createdAt: number; [key: string]: unknown }>;
  todos?: TodoItem[];
  activeTodoObligationEpochId?: string | null;
  /** Pass null to clear; omit to keep the previously persisted epoch. */
  contextEpoch?: PersistedContextEpoch | null;
  /** Pass null to clear; omit to keep the previously persisted folder. */
  workingFolder?: string | null;
  /** Composer MCP pins — omit to keep; null clears; array replaces. */
  chatMcpServers?: string[] | null;
  /** Live served model; omit to keep previously persisted; null clears. */
  activeModel?: string | null;
  /** Provider of `activeModel`; omit to keep previously persisted; null clears. */
  activeProvider?: string | null;
  /** The chat's own thinking level — omit to keep; null clears. */
  chatThinkingMode?: string | null;
  /** The chat's approval mode — omit to keep; null clears. */
  approvalMode?: string | null;
  /** Worktree binding — omit to keep; null clears. */
  repoRoot?: string | null;
  worktreePath?: string | null;
  gitBranch?: string | null;
};
