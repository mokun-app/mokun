/**
 * What a start composer shares with the chat's composer: the model and
 * thinking pick (app-wide settings, not a chat's), the skill and MCP rows of
 * the add menu and the slash palette. One builder, so a project's home and the
 * Code start view cannot drift from the chat they open.
 */

import { openProviderPane } from "../features/providers/provider-pane-intent.js";
import { useEffect } from "react";
import { cacheStartCatalog, readStartCatalog } from "../application/start-catalog-cache.js";
import type { CustomizePaneId } from "../application/shell-modal.js";
import type { ClientCapabilities } from "../domain/capabilities.js";
import type { ComposerCommandView } from "../domain/composer-commands.js";
import type { StartComposerPort } from "../features/chat/StartComposer.js";
import {
  desktopBridgeAvailable,
  pickChatAttachments
} from "../infrastructure/tauri/desktop-bridge.js";
import { loadMcpChoices, loadSkillChoices } from "./chat-pane-node.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ComposerAppState } from "./use-composer-app-state.js";
import type { UtilityActions } from "./use-ipc-actions.js";

/** The native multi-file picker; none in a browser. */
export function nativeAttachmentPicker(): StartComposerPort["pickAttachments"] {
  return desktopBridgeAvailable()
    ? async () => (await pickChatAttachments()).map(({ grantId, name }) => ({ grantId, name }))
    : undefined;
}

/**
 * Keeps the last model catalog this computer saw, so the Code start view (no
 * runtime yet) can offer the same model and thinking pick. The pick is only
 * held there and applied to the new chat once its runtime is up.
 */
export function useCacheStartCatalog(port: StartComposerPort): void {
  useEffect(() => {
    if (port.modelOptions && port.modelOptions.length > 0) cacheStartCatalog(port);
  }, [
    port.modelOptions,
    port.activeModel,
    port.activeProvider,
    port.thinkingVariants,
    port.thinkingMode
  ]);
}

export function startComposerPort(input: {
  commands: AppCommands;
  composerState: ComposerAppState;
  actions: UtilityActions;
  composerCommands: ComposerCommandView[];
  capabilities: ClientCapabilities;
  presentSettings: (category?: string) => void;
  presentCustomize: (pane?: CustomizePaneId | null) => void;
}): StartComposerPort {
  const { commands, composerState, actions } = input;
  return {
    activeModel: commands.settings.activeModel ?? commands.view.models.activeModel,
    activeProvider: commands.view.models.activeProvider ?? commands.activeProvider,
    availableModels: commands.settings.availableModels,
    modelOptions: commands.modelOptions,
    thinkingVariants: composerState.thinkingVariants,
    thinkingMode: composerState.thinkingMode,
    showTokenCounts: composerState.showTokenCounts,
    onOpenProviders: () => openProviderPane(input.presentSettings, { kind: "allModels" }),
    onLoadSkills: () => loadSkillChoices(actions.skillsActions),
    onLoadMcpServers: () => loadMcpChoices(actions.mcpActions),
    onOpenSkills: () => input.presentCustomize("skills"),
    onOpenMcp: () => input.presentCustomize("mcp"),
    pickAttachments: nativeAttachmentPicker(),
    commands: input.composerCommands,
    capabilities: input.capabilities
  };
}

/** The Code start view's port: the last cached catalog, no runtime reads (so no branch name). */
export function cachedStartPort(): StartComposerPort {
  const catalog = readStartCatalog();
  return {
    ...(catalog ?? {}),
    pickAttachments: nativeAttachmentPicker(),
    worktree: { branch: null }
  };
}

/** The port a project home's start composer takes, and the catalog copy the Code start view reads. */
export function useStartComposerPort(
  input: Parameters<typeof startComposerPort>[0]
): StartComposerPort {
  const port = startComposerPort(input);
  useCacheStartCatalog(port);
  return port;
}
