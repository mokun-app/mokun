import type { SettingsPatch } from "../../settings/settings-patch.js";
import type {
  KnowledgeBudgetVerdict,
  ProjectKnowledgeFileStats,
  ProjectKnowledgeSourceStatus
} from "../../project-knowledge/project-knowledge-types.js";
import type { OsSandboxStatus } from "./wire-types.js";
import type { SecretStoreStatus } from "../../utils/secret-store-status.js";
import type { ChatgptPlanStatus } from "../../provider/chatgpt-plan/chatgpt-plan-session.js";
import type { LocalServerInfo } from "../../provider/local-server-discovery.js";
import type {
  PendingFolderGrant,
  RestoredGrantRefusalCode
} from "../../backup/restored-grant-store.js";
import type { IpcSwitchScope } from "../../contracts/switch-wire.js";
import type { AllowedCommandEntry } from "../../tools/shell/shell-allowlist-review.js";

/** Why a backup call failed when the client can act on it: ask for a password, or say it is wrong. */
export type BackupErrorCode =
  "password_required" | "password_too_short" | "wrong_password" | "corrupt";

export interface IpcSettingsMethods {
  // Memory. `workspaceRoot`: a chat project's folder (or the shared Chat Workspace); the call
  // reads or writes that project's memory instead of the focused chat's, and wins over `workspaceHash`.
  listMemories: {
    params: {
      workspaceHash?: string;
      workspaceRoot?: string;
      search?: string;
      maxResults?: number;
    };
    result: { memories: unknown[]; total: number };
  };
  deleteMemory: {
    params: { id: string; hard?: boolean; workspaceRoot?: string };
    result: { success: boolean; error?: string };
  };
  updateMemory: {
    params: {
      workspaceRoot?: string;
      id?: string;
      topic?: string;
      content?: string;
      tags?: string[];
      confidence?: number;
    };
    result: { success: boolean; memory?: unknown; error?: string };
  };
  /** A memory the user writes by hand: stored as theirs (`source: "user"`), which no model write retires. */
  createMemory: {
    params: {
      workspaceHash?: string;
      workspaceRoot?: string;
      category: string;
      topic: string;
      content: string;
      tags?: string[];
    };
    result: { success: boolean; memory?: unknown; error?: string };
  };
  /**
   * The workspace's live memories as one Markdown document (`memory/memory-export.ts`); the client
   * saves it. `title` in the result is the document's heading: the one sent, else the chat project's
   * name, and fits as the file's name.
   */
  exportMemories: {
    params: { workspaceHash?: string; workspaceRoot?: string; title?: string };
    result: {
      success: boolean;
      markdown?: string;
      title?: string;
      count?: number;
      error?: string;
    };
  };
  clearMemories: {
    params: { workspaceHash?: string; workspaceRoot?: string; hard?: boolean };
    result: { success: boolean; count?: number; error?: string };
  };
  getMemoryStats: {
    params: { workspaceHash?: string; workspaceRoot?: string };
    result: unknown;
  };
  /**
   * `enabled` is the "Search documents" switch of the project named by
   * `workspaceRoot` (a chat project's folder), else of the focused chat's; the
   * index and its counts are shared by all projects, `sources` are the named
   * project's own folders.
   */
  getProjectKnowledgeStatus: {
    params: { workspaceRoot?: string } | undefined;
    result: {
      available: boolean;
      enabled: boolean;
      fileCount: number;
      chunkCount: number;
      lastIndexedAt: number | null;
      lastError: string | null;
      /** Per folder the index keeps fresh (Customize › Index); live progress rides `folderIndexProgress`. */
      sources: ProjectKnowledgeSourceStatus[];
      /** Retained folders that are not active right now (idle chats, projects not opened yet). */
      other: ProjectKnowledgeFileStats | null;
      /** project-knowledge.db plus its -wal and -shm files on disk. */
      storageBytes: number;
      /** Chunks that already have a vector for the active embedding model. */
      embeddedChunkCount: number;
      /** Chunks that get a vector at all (source code does not); the total `embeddedChunkCount` counts towards. */
      embeddableChunkCount: number;
      embeddingsEnabled: boolean;
      /** Indexing is paused (persisted across restarts). */
      paused: boolean;
      /** Index size budget (per family and total); absent until the index has measured itself. */
      budget?: KnowledgeBudgetVerdict;
    };
  };
  /**
   * Delete every indexed row and give the disk space back. `rebuild: true`
   * resumes indexing and starts a full pass now; `rebuild: false` leaves
   * indexing paused until the user resumes.
   */
  clearProjectKnowledgeIndex: {
    params: { rebuild: boolean };
    result: { success: boolean; storageBytes: number; paused: boolean };
  };
  /** DocSync: libraries detected in the workspace and the docs fetched for them. */
  getDocSyncStatus: {
    params: undefined;
    result: {
      enabled: boolean;
      state: "idle" | "detecting" | "syncing" | "searching" | "ready" | "error";
      detected: Array<{ tech: string; version: string }>;
      synced: Array<{ tech: string; version: string; pages: number }>;
      errorMessage: string | null;
    };
  };
  /** Re-detect the stack and fetch docs now (returns at once; poll the status). */
  syncDocSync: { params: undefined; result: { success: boolean } };
  // Settings
  setModel: { params: { model: string; provider?: string }; result: { success: boolean } };
  setChatThinkingMode: {
    params: { mode: string };
    result: { success: boolean; reason?: string };
  };
  /** Live thinking catalog for Settings when no session snapshot is on the wire. */
  getThinkingVariants: { params: { modelId?: string; provider?: string }; result: unknown };
  /**
   * `workspaceRoot`: a chat project's folder; the result carries that project's own "This project" values.
   * `scope: "global"`: the app's own values (`mcpEnabled` / `skillsEnabled` / `shellAutoApprove` without any project's override).
   */
  getSettings: {
    params: { workspaceRoot?: string; scope?: IpcSwitchScope } | undefined;
    result: unknown;
  };
  /**
   * `workspaceRoot`: a chat project's folder; its project-scoped keys are saved
   * for that project alone, every other key applies as without it. The
   * switches (`mcpEnabled` / `skillsEnabled` / `shellAutoApprove`) are the app's
   * unless `scope: "project"` names the project (a chat project, the shared
   * space or the code workspace) that stores its own override of them;
   * `scope: "global"` saves for the app whatever `workspaceRoot` says, and only
   * a write that names it moves the app's `shellAutoApprove`.
   * `clearOverrides` (switch names, with `workspaceRoot`) then drops those
   * overrides: the project follows the app again.
   * `settings` is the whole settings object, also beside `clearOverrides`: a
   * key it lacks is removed, and one without `provider` is refused.
   */
  updateSettings: {
    params: {
      settings: unknown;
      replaceAllowedCommands?: boolean;
      workspaceRoot?: string;
      scope?: IpcSwitchScope;
      clearOverrides?: string[];
    };
    result: { success: boolean };
  };
  /**
   * A write of only the settings `patch` names, applied to what the runtime
   * holds once every earlier write is done; `updateSettings`' scope params.
   * `customProviders` is `{ [slotId]: { name?, baseUrl?, apiKey? } | null }`,
   * `enabledModels` `{ [provider]: { [model]: { contextTokens?, outputTokens?,
   * ref?, label? } | null } }`, `providerApiKeys` / `providerBaseUrls` /
   * `chatThinkingModeByModel` `{ [id]: string | null }`. A blank secret keeps the
   * stored one; `null` removes an entry or returns a setting to its default.
   */
  patchSettings: {
    params: {
      patch: SettingsPatch;
      /** The app that started this runtime hands over its stored provider keys with this write. */
      hostKeys?: boolean;
      replaceAllowedCommands?: boolean;
      workspaceRoot?: string;
      scope?: IpcSwitchScope;
      clearOverrides?: string[];
    };
    result: { success: boolean };
  };
  /**
   * Remove a provider from the Providers list: its checked models, its custom
   * slot, its place in `providerOrder` and the key the runtime holds go with
   * it (the client deletes the stored key first). When the live provider and
   * model cannot serve chats, they move to the first unpaused checked model;
   * `switchedTo` names the live pick the call changed, null when it did not.
   */
  removeProvider: {
    params: { provider: string };
    result: { ok: true; switchedTo: { provider: string; model: string } | null };
  };
  /** Reset workspace prefs to defaults while keeping API keys / provider URLs. */
  resetSettings: { params: undefined; result: unknown };
  /** OS-sandbox readiness for local execution; `recheck` re-measures after the user fixed the machine. */
  getOsSandboxStatus: { params: { recheck?: boolean } | undefined; result: OsSandboxStatus };
  /** Windows: one-time sandbox setup (one administrator prompt); elsewhere a re-measure. */
  setupOsSandbox: {
    params: undefined;
    result: { status: OsSandboxStatus; cancelled: boolean; error?: string };
  };
  getProjectHooks: { params: undefined; result: unknown };
  updateProjectHooks: { params: { json: string }; result: unknown };
  /** Layered permission rules of the workspace (files, rules, ignored allows, editable layers). */
  getPermissionRules: { params: undefined; result: unknown };
  /** Add one rule to a layer the user owns (`user` / `local`); returns the refreshed rules view. */
  addPermissionRule: {
    params: { layer: string; decision: "allow" | "ask" | "deny"; rule: string };
    result: unknown;
  };
  /** Remove one rule from a layer the user owns; returns the refreshed rules view. */
  removePermissionRule: {
    params: { layer: string; decision: "allow" | "ask" | "deny"; rule: string };
    result: unknown;
  };
  /** Approve hooks imported from Claude settings files (exactly the shown `imported.trust.hooksHash`). */
  trustImportedHooks: { params: { hooksHash: string }; result: unknown };
  /** Skill packages whose hooks the user approved for the current workspace. */
  listSkillHookTrust: { params: undefined; result: unknown };
  /** Withdraw one skill's hook approval (and its snapshot) for the current workspace. */
  revokeSkillHookTrust: { params: { skillId: string }; result: { revoked: boolean } };
  addAllowedCommand: { params: { prefix: string }; result: { success: boolean; reason?: string } };
  addAllowedCommands: {
    params: { prefixes: string[] };
    result: { success: boolean; reason?: string };
  };
  allowMcpTools: { params: { toolNames: string[] }; result: { success: boolean; reason?: string } };
  removeAllowedCommands: {
    params: { prefixes: string[] };
    result: { success: boolean; reason?: string };
  };
  /**
   * The allow list with where each prefix comes from and which of the user's own
   * do nothing (`cleanup`); the client offers those, `removeAllowedCommands` with
   * the ones the user confirmed removes them.
   */
  listAllowedCommands: { params: undefined; result: { commands: AllowedCommandEntry[] } };
  // Providers
  listProviders: { params: undefined; result: { providers: unknown[] } };
  testConnection: { params: { provider?: string } | undefined; result: unknown };
  getModels: {
    params: { provider?: string } | undefined;
    /** A failed listing answers no models, a sentence and its `ProviderFailureKind`. */
    result: { models: string[]; error?: string; errorKind?: string };
  };
  /**
   * Re-lists the Providers list's catalogs that are due, in the background, and
   * returns at once (`ModelDiscoveryService.revalidateOnOpen`). Sent when the
   * Providers page or the model picker opens.
   */
  revalidateProviderCatalogs: { params: undefined; result: { ok: true } };
  /** Model servers answering on this machine (`provider/local-server-discovery.ts`). */
  discoverLocalServers: { params: undefined; result: { servers: LocalServerInfo[] } };
  /** The ChatGPT plan sign-in: where it stands (`provider/chatgpt-plan/chatgpt-plan-session.ts`). */
  getChatgptPlanStatus: { params: undefined; result: ChatgptPlanStatus };
  /**
   * Opens the system browser (unless `openBrowser: false`) and returns at once
   * with `signing_in` and the link in `signInUrl`; clients poll the status.
   */
  startChatgptPlanSignIn: {
    params: { openBrowser?: boolean } | undefined;
    result: ChatgptPlanStatus;
  };
  cancelChatgptPlanSignIn: { params: undefined; result: ChatgptPlanStatus };
  /** Revokes the session at OpenAI when it can, then forgets the registration. */
  signOutChatgptPlan: {
    params: undefined;
    result: { status: ChatgptPlanStatus; revoked: boolean };
  };
  /** Where secrets live on this machine and whether the user agreed to local sealing (`utils/secret-store-status.ts`). */
  getSecretStoreStatus: { params: undefined; result: SecretStoreStatus };
  /** Records the user's answer to "seal secrets under a key kept on this machine"; returns the new status. */
  setLocalKeySecretConsent: { params: { localKey: boolean }; result: SecretStoreStatus };
  // Backup
  exportMokunBackup: {
    params: {
      destinationPath: string;
      includeLogs?: boolean;
      includeTraces?: boolean;
      includeLsp?: boolean;
      /** Seals the archive and keeps chat text exact; never stored or logged. */
      password?: string;
    };
    result: {
      success: boolean;
      fileCount?: number;
      bytes?: number;
      destinationPath?: string;
      encrypted?: boolean;
      /** `secrets`: secret-looking text in chats is replaced; `exact`: stored text kept. */
      redaction?: "exact" | "secrets";
      error?: string;
      errorCode?: BackupErrorCode;
    };
  };
  importMokunBackup: {
    params: { archivePath: string; mode?: "merge" | "replace"; password?: string };
    result: {
      success: boolean;
      importedSessions?: number;
      skippedSessions?: number;
      copiedFiles?: number;
      /** Workplan files written into project folders. */
      projectStateFiles?: number;
      /** Project folders the archive named that this machine did not know; their workplans stay out. */
      skippedProjectRoots?: string[];
      mode?: "merge" | "replace";
      /** Merge adds the memories the local database lacks; kept-local when it added none or could not write it. */
      memoryDb?: "restored" | "kept-local" | "not-in-archive";
      /** Servers, permission rules and allowlists the archive wrote; clients should say so. */
      restoredConsentConfig?: string[];
      /** Trust / seal / accepted records in the archive; never applied, the asks reappear. */
      skippedDecisions?: string[];
      /** Folder grants that stay off until the user confirms them. */
      pendingFolderGrants?: PendingFolderGrant[];
      /** Chats, projects and task plans of the archive left out because they could not be read. */
      unreadableChats?: number;
      unreadableProjects?: number;
      unreadableWorkplans?: number;
      error?: string;
      errorCode?: BackupErrorCode;
    };
  };
  /** Folder grants a restore held back. Host only: a grant names a folder on this computer. */
  listRestoredFolderGrants: {
    params: undefined;
    result: { success: boolean; grants: PendingFolderGrant[]; error?: string };
  };
  /** Grants the listed folders (all without `ids`); one that cannot be granted stays listed. */
  confirmRestoredFolderGrants: {
    params: { ids?: string[] };
    result: {
      success: boolean;
      confirmed?: string[];
      /** `code` is the reason to word; `error` is its English text. */
      failed?: Array<{ id: string; code: RestoredGrantRefusalCode; error: string }>;
      grants: PendingFolderGrant[];
      error?: string;
    };
  };
  /** Forgets the listed grants (all without `ids`); the folders themselves are untouched. */
  dropRestoredFolderGrants: {
    params: { ids?: string[] };
    result: { success: boolean; grants: PendingFolderGrant[]; error?: string };
  };
  /** "Share my setup" bundle (`backup/setup-bundle-*.ts`). */
  listSetupExportCandidates: { params: undefined; result: unknown };
  exportSetupBundle: {
    params: {
      /** Omitted = check only (secret findings), nothing written. */
      destinationPath?: string;
      name?: string;
      selection: {
        skills?: string[];
        commands?: string[];
        agents?: string[];
        mcpServers?: string[];
        hooks?: boolean;
      };
      decisions?: Record<string, "include" | "exclude">;
    };
    result: unknown;
  };
  previewSetupBundle: { params: { archivePath: string }; result: unknown };
  importSetupBundle: {
    params: { archivePath: string; expectedDigest: string; skip?: string[]; replace?: string[] };
    result: unknown;
  };
}
