/** The runtime calls of Shell & security, addressed to the level the page speaks for. */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { commandOutcomeOf, requireDone } from "../application/command-outcome.js";
import { appScopedPort, projectScopedPort, type RuntimePort } from "../application/project-port.js";
import { writeSettingsPatch } from "../application/settings-write.js";
import { isRecord } from "../domain/is-record.js";
import { readProjectShellOverrides, type ShellSecurityLevel } from "../domain/shell-security.js";
import { readStandingGrants, standingGrantRef } from "../domain/standing-grants.js";
import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import type {
  ShellSecurityPort,
  StandingGrantsActions
} from "../features/settings/shell-security-port.js";
import type { SettingsExtrasCommands } from "./use-settings-extras-commands.js";

/** The sandbox, rules and hooks of the runtime in front: the same at every level. */
export type ShellRuntimeCommands = Pick<
  SettingsExtrasCommands,
  | "loadOsSandboxStatus"
  | "setupOsSandbox"
  | "loadPermissionRules"
  | "editPermissionRule"
  | "loadProjectHooks"
  | "saveProjectHooks"
  | "trustImportedHooks"
  | "loadSkillHookApprovals"
  | "revokeSkillHookApproval"
>;

const answer = async (
  port: RuntimePort,
  method: string,
  params?: Record<string, unknown>
): Promise<unknown> => requireDone(commandOutcomeOf(await port.executeRaw(method, params)));

function settingsRecord(port: RuntimePort): SettingsRecordPort {
  return {
    load: async () => {
      const record = await answer(port, "getSettings");
      return isRecord(record) ? record : null;
    },
    save: (next, patch) => writeSettingsPatch(port, patch, () => next)
  };
}

function grantActions(port: RuntimePort): StandingGrantsActions {
  return {
    load: async () => readStandingGrants(await answer(port, "listStandingGrants")),
    revoke: async (grants) =>
      readStandingGrants(
        await answer(port, "revokeStandingGrants", { grants: grants.map(standingGrantRef) })
      ),
    allowCommands: async (prefixes) => {
      await answer(port, "addAllowedCommands", { prefixes: [...prefixes] });
    }
  };
}

export function useShellSecurityPort(input: {
  chatStore: ChatStore;
  commands: ShellRuntimeCommands;
  level: ShellSecurityLevel;
  /** The chat project the page speaks for. */
  projectId?: string | undefined;
  /** The open code project's own settings; every other level reads the app's. */
  settings?: SettingsRecordPort | undefined;
}): ShellSecurityPort {
  const { chatStore, commands, level, projectId, settings } = input;
  const {
    loadOsSandboxStatus,
    setupOsSandbox,
    loadPermissionRules,
    editPermissionRule,
    loadProjectHooks,
    saveProjectHooks,
    trustImportedHooks,
    loadSkillHookApprovals,
    revokeSkillHookApproval
  } = commands;
  const scoped = useMemo(() => {
    const app = appScopedPort(chatStore);
    const own = level === "app" ? app : projectScopedPort(chatStore, projectId ?? null, "project");
    return {
      settings: settings ?? settingsRecord(app),
      grants: grantActions(own),
      loadOverrides: async () =>
        readProjectShellOverrides(await answer(app, "listProjectOverrides"))
    };
  }, [chatStore, level, projectId, settings]);
  const runtime = useMemo(
    () => ({
      sandbox: { load: loadOsSandboxStatus, setUp: setupOsSandbox },
      rules: { load: loadPermissionRules, edit: editPermissionRule },
      hooks: {
        load: loadProjectHooks,
        save: saveProjectHooks,
        trustImported: trustImportedHooks,
        loadSkillApprovals: loadSkillHookApprovals,
        revokeSkillApproval: revokeSkillHookApproval
      }
    }),
    [
      loadOsSandboxStatus,
      setupOsSandbox,
      loadPermissionRules,
      editPermissionRule,
      loadProjectHooks,
      saveProjectHooks,
      trustImportedHooks,
      loadSkillHookApprovals,
      revokeSkillHookApproval
    ]
  );
  return useMemo(() => ({ ...scoped, ...runtime }), [scoped, runtime]);
}
