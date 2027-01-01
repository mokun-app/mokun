/**
 * The snapshot `mokun_app_status` reports for one chat: its project's
 * effective settings, the chat's model pick and approval mode, and how the
 * project's connectors stand. The host only reads values; the runtime's
 * allowlist (`app-help/app-status.ts`) decides what reaches the model. Reads
 * never start an MCP stack: a project whose connectors have not started yet
 * reports them as starting.
 */

import {
  appThinkingModeForModel,
  attachMcpToolInventory,
  DEFAULT_APPROVAL_MODE,
  isSelfHostedProviderUrl,
  resolveEffectiveThinkingLevel,
  type AppConnectorState,
  type AppStatusSnapshot
} from "@mokun/runtime";

import { projectDisabled } from "@mokun/runtime";
import { ensurePermissionSettings } from "./permission-settings-wiring.js";
import { getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { McpServerListEntry } from "@mokun/runtime";
import { memoryEnabledFor, projectOf, projectRootOf } from "@mokun/runtime";
import { projectSettingsFor } from "@mokun/runtime";
import type { SessionScope } from "./session-scope.js";
import { lookupReasoningCapability } from "./model-catalog-wiring.js";
import { thinkingSurfaceOf } from "./thinking-surface.js";
import { mainConnectionOf, mainPickOf } from "@mokun/runtime";

export interface ConnectorHealth {
  awaitingSignIn: ReadonlySet<string>;
  failed: (server: string) => boolean;
}

export function connectorState(
  server: McpServerListEntry & { connected: boolean },
  turnedOff: readonly string[],
  health: ConnectorHealth
): AppConnectorState {
  if (!server.enabled || turnedOff.includes(server.name)) return "off";
  if (health.awaitingSignIn.has(server.name)) return "needs_sign_in";
  if (server.connected) return "connected";
  return health.failed(server.name) ? "failed" : "starting";
}

function connectorsOf(
  ctx: GuiRuntimeContext,
  root: string,
  turnedOff: readonly string[]
): AppStatusSnapshot["connectors"]["servers"] {
  const stack = ctx.mcpStacks.peek(root);
  const bridgeHealth = stack?.bridge.getHealth();
  const health: ConnectorHealth = {
    awaitingSignIn: new Set(bridgeHealth?.listAwaitingAuthorization() ?? []),
    failed: (server) => (bridgeHealth?.getSnapshot(server).lastFailureAt ?? null) !== null
  };
  const servers = ctx.mcpServerManager
    .forWorkspace(root)
    .listServers(ctx.isChatMode ? "chat" : "code");
  return attachMcpToolInventory(servers, stack?.tools ?? []).map((server) => ({
    name: server.name,
    state: connectorState(server, turnedOff, health)
  }));
}

export function appStatusFor(ctx: GuiRuntimeContext, scope: SessionScope): AppStatusSnapshot {
  const root = projectRootOf(ctx, scope);
  const settings = projectSettingsFor(ctx, root);
  const pick = mainPickOf(ctx, scope.store);
  const turnedOff = projectDisabled(ctx, root);
  const thinking = pick.model
    ? resolveEffectiveThinkingLevel(
        scope.store.getState(),
        appThinkingModeForModel(
          settings,
          { modelId: pick.model, provider: pick.provider },
          thinkingSurfaceOf(ctx, scope)
        ),
        {
          modelId: pick.model,
          provider: pick.provider,
          discovered: lookupReasoningCapability(ctx, pick.model)
        }
      )
    : undefined;
  // A chat that never picked a mode runs the permission settings' default, else the app's.
  const approvalMode =
    scope.store.getState().approvalMode ??
    ensurePermissionSettings(ctx, getEffectiveWorkspaceRoot(ctx, scope))?.defaultMode ??
    DEFAULT_APPROVAL_MODE;
  const providers = [...new Set((settings.enabledModels ?? []).map((entry) => entry.provider))]
    .filter((provider) => provider.length > 0)
    .sort();
  const local = isSelfHostedProviderUrl(
    mainConnectionOf(ctx, scope.store, { redact: true }).baseUrl
  );
  return {
    surface: ctx.isChatMode ? "chat" : "code",
    ...(pick.model ? { model: { id: pick.model, provider: pick.provider, local } } : {}),
    providers,
    ...(thinking ? { thinking } : {}),
    approvalMode,
    ...(settings.shellOsSandboxMode ? { sandbox: settings.shellOsSandboxMode } : {}),
    ...(settings.writeReviewMode ? { writeReview: settings.writeReviewMode } : {}),
    memory: memoryEnabledFor(ctx, projectOf(ctx, scope)),
    skills: {
      enabled: settings.skillsEnabled,
      installed: scope.skillService.listMeta().filter((skill) => skill.source !== "builtin").length,
      turnedOff: turnedOff.skills.length
    },
    connectors: {
      enabled: settings.mcpEnabled,
      servers: connectorsOf(ctx, root, turnedOff.mcpServers)
    },
    ...(settings.notificationLevel ? { notifications: settings.notificationLevel } : {}),
    ...(settings.agentsPaused !== undefined ? { agentsPaused: settings.agentsPaused } : {})
  };
}
