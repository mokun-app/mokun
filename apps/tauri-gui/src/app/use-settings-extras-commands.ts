/**
 * Language-server, DocSync, allowed-command / MCP always-allow, permission rules, hooks (project + skill approvals), and advanced reset/import IPC
 * commands extracted from `use-app-commands.ts` to keep the container under the
 * structural-debt threshold. Pure plumbing: readers validate, the store executes.
 */

import { useCallback } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { requireDone } from "../application/command-outcome.js";
import {
  readDocSyncStatus,
  readLspServers,
  readOfficePackStatus,
  readOsSandboxStatus,
  readSkillHookApprovals,
  type DocSyncStatusView,
  type LspServerView,
  type OfficePackStatusView,
  type OsSandboxStatusView,
  type SkillHookApprovalView
} from "../domain/settings-extras.js";
import {
  readPermissionRules,
  type PermissionRuleDecision,
  type PermissionRuleEditOp,
  type PermissionRuleSource,
  type PermissionRulesView
} from "../domain/permission-rules.js";
import {
  PROJECT_HOOKS_TRUST_STATES,
  type ImportedProjectHooks,
  type ProjectHooksPayload,
  type ProjectHooksTrust
} from "../features/settings/ProjectHooksSettings.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

function readProjectHooksTrust(value: unknown): ProjectHooksTrust | undefined {
  if (!isRecord(value)) return undefined;
  const state = PROJECT_HOOKS_TRUST_STATES.find((known) => known === value.state);
  if (!state) return undefined;
  return typeof value.hooksHash === "string" && value.hooksHash.length > 0
    ? { state, hooksHash: value.hooksHash }
    : { state };
}

/** Claude Code hooks imported read-only; a malformed block reads as absent. */
function readImportedProjectHooks(value: unknown): ImportedProjectHooks | undefined {
  if (!isRecord(value)) return undefined;
  const trust = readProjectHooksTrust(value.trust);
  return {
    sources: Array.isArray(value.sources)
      ? value.sources.filter((source): source is string => typeof source === "string")
      : [],
    json: typeof value.json === "string" ? value.json : "",
    ...(trust ? { trust } : {})
  };
}

function readProjectHooksPayload(result: unknown): ProjectHooksPayload {
  const record = isRecord(result) ? result : {};
  const trust = readProjectHooksTrust(record.trust);
  const imported = readImportedProjectHooks(record.imported);
  return {
    path: typeof record.path === "string" ? record.path : "",
    json: typeof record.json === "string" ? record.json : "",
    ...(trust ? { trust } : {}),
    ...(imported ? { imported } : {})
  };
}

export interface SettingsExtrasCommands {
  listLspServers: () => Promise<LspServerView[]>;
  installLspServer: (id: string) => Promise<{ success: boolean; message: string }>;
  loadDocSyncStatus: () => Promise<DocSyncStatusView | null>;
  /** Re-detect the stack and fetch docs; returns at once — poll the status. */
  syncDocSync: () => Promise<boolean>;
  /** Measured OS-sandbox readiness; `recheck` re-probes after the user fixed the machine. */
  loadOsSandboxStatus: (recheck?: boolean) => Promise<OsSandboxStatusView | null>;
  /** Windows one-time sandbox setup (administrator prompt); elsewhere a re-measure. */
  setupOsSandbox: () => Promise<{
    status: OsSandboxStatusView | null;
    cancelled: boolean;
    error?: string;
  }>;
  /** Optional Office rendering pack: status, background install (poll status), removal. */
  loadOfficePack: () => Promise<OfficePackStatusView | null>;
  installOfficePack: () => Promise<OfficePackStatusView | null>;
  removeOfficePack: () => Promise<OfficePackStatusView | null>;
  loadAllowedCommands: () => Promise<string[]>;
  addAllowedCommands: (prefixes: string[]) => Promise<{ success: boolean; reason?: string }>;
  removeAllowedCommands: (prefixes: string[]) => Promise<{ success: boolean; reason?: string }>;
  /** Persist MCP tool names into the runtime's always-allow list. */
  allowMcpTools: (toolNames: string[]) => Promise<{ success: boolean; reason?: string }>;
  loadProjectHooks: () => Promise<ProjectHooksPayload>;
  saveProjectHooks: (json: string) => Promise<ProjectHooksPayload>;
  /** Approve the imported Claude hooks the user was shown (local clients only). */
  trustImportedHooks: (hooksHash: string) => Promise<ProjectHooksPayload>;
  /** Layered allow / ask / deny rules (`getPermissionRules`). */
  loadPermissionRules: () => Promise<PermissionRulesView>;
  /** Add / remove one rule in a layer the user owns; resolves to the refreshed view. */
  editPermissionRule: (
    op: PermissionRuleEditOp,
    layer: PermissionRuleSource,
    decision: PermissionRuleDecision,
    rule: string
  ) => Promise<PermissionRulesView>;
  loadSkillHookApprovals: () => Promise<SkillHookApprovalView[]>;
  revokeSkillHookApproval: (skillId: string) => Promise<boolean>;
  resetSettings: () => Promise<Record<string, unknown> | null>;
  importSettings: (settings: Record<string, unknown>) => Promise<void>;
}

async function importAllowedSettings(
  chatStore: ChatStore,
  settings: Record<string, unknown>
): Promise<void> {
  // `updateSettings` takes the whole settings object: the file's keys go over the current ones.
  const current = requireDone(await chatStore.command("getSettings", undefined));
  if (!isRecord(current)) throw new Error(uiText("settings.settingsFile.unavailable"));
  requireDone(
    await chatStore.command("updateSettings", {
      settings: { ...current, ...settings },
      replaceAllowedCommands: true
    })
  );
}

export function useSettingsExtrasCommands(chatStore: ChatStore): SettingsExtrasCommands {
  const listLspServers = useCallback(async (): Promise<LspServerView[]> => {
    const outcome = await chatStore.executeRaw("listLspServers", undefined);
    return outcome.kind === "ok" ? readLspServers(outcome.result) : [];
  }, [chatStore]);

  const installLspServer = useCallback(
    async (id: string): Promise<{ success: boolean; message: string }> => {
      const outcome = await chatStore.executeRaw("installLspServer", { id });
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) {
        return {
          success: false,
          message: outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message
        };
      }
      return {
        success: outcome.result.success === true,
        message: typeof outcome.result.message === "string" ? outcome.result.message : ""
      };
    },
    [chatStore]
  );

  const loadDocSyncStatus = useCallback(async (): Promise<DocSyncStatusView | null> => {
    const outcome = await chatStore.executeRaw("getDocSyncStatus", undefined);
    return outcome.kind === "ok" ? readDocSyncStatus(outcome.result) : null;
  }, [chatStore]);

  const syncDocSync = useCallback(async (): Promise<boolean> => {
    const outcome = await chatStore.executeRaw("syncDocSync", undefined);
    return outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true;
  }, [chatStore]);

  const loadOsSandboxStatus = useCallback(
    async (recheck?: boolean): Promise<OsSandboxStatusView | null> => {
      const outcome = await chatStore.executeRaw(
        "getOsSandboxStatus",
        recheck === true ? { recheck: true } : undefined
      );
      return outcome.kind === "ok" ? readOsSandboxStatus(outcome.result) : null;
    },
    [chatStore]
  );

  const setupOsSandbox = useCallback(async () => {
    const outcome = await chatStore.executeRaw("setupOsSandbox", undefined);
    if (outcome.kind !== "ok" || !isRecord(outcome.result)) {
      return {
        status: null,
        cancelled: false,
        error: outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message
      };
    }
    return {
      status: readOsSandboxStatus(outcome.result.status),
      cancelled: outcome.result.cancelled === true,
      ...(typeof outcome.result.error === "string" ? { error: outcome.result.error } : {})
    };
  }, [chatStore]);

  const officePackCall = useCallback(
    async (
      method: "getOfficeRenderingPack" | "installOfficeRenderingPack" | "removeOfficeRenderingPack"
    ): Promise<OfficePackStatusView | null> => {
      const outcome = await chatStore.executeRaw(method, undefined);
      return outcome.kind === "ok" ? readOfficePackStatus(outcome.result) : null;
    },
    [chatStore]
  );
  const loadOfficePack = useCallback(
    () => officePackCall("getOfficeRenderingPack"),
    [officePackCall]
  );
  const installOfficePack = useCallback(
    () => officePackCall("installOfficeRenderingPack"),
    [officePackCall]
  );
  const removeOfficePack = useCallback(
    () => officePackCall("removeOfficeRenderingPack"),
    [officePackCall]
  );

  const loadAllowedCommands = useCallback(async (): Promise<string[]> => {
    const outcome = await chatStore.executeRaw("getSettings", undefined);
    if (outcome.kind !== "ok" || !isRecord(outcome.result)) return [];
    const value = outcome.result.allowedCommands;
    return Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === "string")
      : [];
  }, [chatStore]);

  const mutateAllowList = useCallback(
    async (
      method: "addAllowedCommands" | "removeAllowedCommands" | "allowMcpTools",
      params: { prefixes: string[] } | { toolNames: string[] }
    ): Promise<{ success: boolean; reason?: string }> => {
      const outcome = await chatStore.executeRaw(method, params);
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) {
        return {
          success: false,
          reason: outcome.kind === "ok" ? uiText("app.errors.noResponse") : outcome.message
        };
      }
      return {
        success: outcome.result.success === true,
        ...(typeof outcome.result.reason === "string" ? { reason: outcome.result.reason } : {})
      };
    },
    [chatStore]
  );

  const addAllowedCommands = useCallback(
    (prefixes: string[]) => mutateAllowList("addAllowedCommands", { prefixes }),
    [mutateAllowList]
  );

  const removeAllowedCommands = useCallback(
    (prefixes: string[]) => mutateAllowList("removeAllowedCommands", { prefixes }),
    [mutateAllowList]
  );

  const allowMcpTools = useCallback(
    (toolNames: string[]) => mutateAllowList("allowMcpTools", { toolNames }),
    [mutateAllowList]
  );

  const loadProjectHooks = useCallback(async (): Promise<ProjectHooksPayload> => {
    const outcome = await chatStore.executeRaw("getProjectHooks", undefined);
    if (outcome.kind !== "ok") {
      throw new Error(outcome.message || uiText("app.errors.loadHooks"));
    }
    return readProjectHooksPayload(outcome.result);
  }, [chatStore]);

  const saveProjectHooks = useCallback(
    async (json: string): Promise<ProjectHooksPayload> => {
      const outcome = await chatStore.executeRaw("updateProjectHooks", { json });
      if (outcome.kind !== "ok") {
        throw new Error(outcome.message || uiText("app.errors.saveHooks"));
      }
      return readProjectHooksPayload(outcome.result);
    },
    [chatStore]
  );

  const trustImportedHooks = useCallback(
    async (hooksHash: string): Promise<ProjectHooksPayload> => {
      const outcome = await chatStore.executeRaw("trustImportedHooks", { hooksHash });
      if (outcome.kind !== "ok") {
        throw new Error(outcome.message || uiText("app.errors.approveHooks"));
      }
      return readProjectHooksPayload(outcome.result);
    },
    [chatStore]
  );

  const loadPermissionRules = useCallback(async (): Promise<PermissionRulesView> => {
    const outcome = await chatStore.executeRaw("getPermissionRules", undefined);
    if (outcome.kind !== "ok") {
      throw new Error(outcome.message || uiText("app.errors.loadPermissionRules"));
    }
    return readPermissionRules(outcome.result);
  }, [chatStore]);

  const editPermissionRule = useCallback(
    async (
      op: PermissionRuleEditOp,
      layer: PermissionRuleSource,
      decision: PermissionRuleDecision,
      rule: string
    ): Promise<PermissionRulesView> => {
      const method = op === "add" ? "addPermissionRule" : "removePermissionRule";
      const outcome = await chatStore.executeRaw(method, { layer, decision, rule });
      if (outcome.kind !== "ok") {
        throw new Error(outcome.message || uiText("app.errors.updatePermissionRules"));
      }
      return readPermissionRules(outcome.result);
    },
    [chatStore]
  );

  const loadSkillHookApprovals = useCallback(async (): Promise<SkillHookApprovalView[]> => {
    const outcome = await chatStore.executeRaw("listSkillHookTrust", undefined);
    if (outcome.kind !== "ok") {
      throw new Error(outcome.message || uiText("app.errors.loadSkillHookApprovals"));
    }
    return readSkillHookApprovals(outcome.result);
  }, [chatStore]);

  const revokeSkillHookApproval = useCallback(
    async (skillId: string): Promise<boolean> => {
      const outcome = await chatStore.executeRaw("revokeSkillHookTrust", { skillId });
      if (outcome.kind !== "ok") {
        throw new Error(outcome.message || uiText("app.errors.revokeSkillHookApproval"));
      }
      return isRecord(outcome.result) && outcome.result.revoked === true;
    },
    [chatStore]
  );

  const resetSettings = useCallback(async (): Promise<Record<string, unknown> | null> => {
    const outcome = await chatStore.executeRaw("resetSettings", undefined);
    return outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
  }, [chatStore]);

  const importSettings = useCallback(
    (settings: Record<string, unknown>) => importAllowedSettings(chatStore, settings),
    [chatStore]
  );

  return {
    listLspServers,
    installLspServer,
    loadDocSyncStatus,
    syncDocSync,
    loadOsSandboxStatus,
    setupOsSandbox,
    loadOfficePack,
    installOfficePack,
    removeOfficePack,
    loadAllowedCommands,
    addAllowedCommands,
    removeAllowedCommands,
    allowMcpTools,
    loadProjectHooks,
    saveProjectHooks,
    trustImportedHooks,
    loadPermissionRules,
    editPermissionRule,
    loadSkillHookApprovals,
    revokeSkillHookApproval,
    resetSettings,
    importSettings
  };
}
