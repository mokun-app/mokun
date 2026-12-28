// ── Standing grants ────────────────────────────────────────────────────────
// The "always" answers behind the settings pages and the permission dialog:
// which project a call means, and taking a grant back in the open chats too.
import {
  changeProjectCommands,
  listAppGrants,
  listProjectGrants,
  listProjectOverrides,
  loadPermissionSettings,
  namedProjectRoot,
  projectRootOf,
  revokeStoredGrants,
  storedWorkspaceRoots,
  type IpcServerDeps
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { ensurePermissionSettings, permissionRulesIpcDeps } from "./permission-settings-wiring.js";
import type { SettingsUpdater } from "./settings-apply.js";

type StandingGrantsPort = NonNullable<IpcServerDeps["standingGrants"]>;

function projectOfAsk(ctx: GuiRuntimeContext, toolCallId: string): string {
  const scope = ctx.sessionHost
    .liveScopes()
    .find((live) => live.store.getState().pendingPermission?.toolCallId === toolCallId);
  if (!scope) throw new Error("That approval no longer applies");
  return projectRootOf(ctx, scope);
}

function userAllowRules(ctx: GuiRuntimeContext): string[] {
  const loaded =
    ensurePermissionSettings(ctx, ctx.workspaceRoot) ??
    loadPermissionSettings({ configDir: ctx.configDir, workspaceRoot: ctx.workspaceRoot });
  return loaded.rules
    .filter((rule) => rule.source === "user" && rule.decision === "allow")
    .map((rule) => rule.raw);
}

export function standingGrantsPort(
  ctx: GuiRuntimeContext,
  settingsUpdater: SettingsUpdater
): StandingGrantsPort {
  const generalChatsRoot = ctx.isChatMode ? ctx.workspaceRoot : undefined;
  return {
    projectOf: ({ scope, workspaceRoot, toolCallId }) => {
      if (scope !== "project") return undefined;
      if (toolCallId) return projectOfAsk(ctx, toolCallId);
      const named = ctx.isChatMode ? namedProjectRoot(ctx, workspaceRoot) : ctx.workspaceRoot;
      if (!named)
        throw new Error('scope "project" needs the project it belongs to (workspaceRoot)');
      return named;
    },
    allowInProject: (project, prefixes) =>
      changeProjectCommands(ctx.configDir, project, { add: prefixes }),
    list: (project) => {
      const input = {
        configDir: ctx.configDir,
        generalChatsRoot,
        userAllowRules: userAllowRules(ctx)
      };
      return project === undefined
        ? listAppGrants(input)
        : listProjectGrants({ ...input, project });
    },
    revoke: async (project, grants) => {
      const place = { configDir: ctx.configDir, project };
      const { commands, siteRules, widening } = revokeStoredGrants(place, grants);
      for (const scope of ctx.sessionHost.liveScopes()) {
        if (projectRootOf(ctx, scope) === project) scope.shellGrants.withdraw(widening);
      }
      const { editPermissionRule } = permissionRulesIpcDeps(ctx);
      for (const rule of siteRules) {
        editPermissionRule?.({ op: "remove", layer: "user", decision: "allow", rule });
      }
      if (commands.length === 0) return;
      const gone = new Set(commands);
      await settingsUpdater.changeSettings(
        (current) => ({
          ...current,
          allowedCommands: (current.allowedCommands ?? []).filter((prefix) => !gone.has(prefix))
        }),
        { replaceAllowedCommands: true }
      );
    },
    generalChatsRoot,
    projectOverrides: () => {
      settingsUpdater.syncInMemorySettingsFromGlobalProvider();
      return listProjectOverrides({
        configDir: ctx.configDir,
        app: ctx.settings,
        codeRoots: storedWorkspaceRoots(ctx.sessionsDir),
        generalChatsRoot
      });
    }
  };
}
