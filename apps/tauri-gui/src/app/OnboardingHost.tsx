/**
 * Hosts first-run onboarding outside the workspace shell: connects the chat
 * runtime (the shared Chat Workspace, which needs no folder) so Settings,
 * providers and connectors answer, builds `OnboardingDeps` from the same IPC
 * adapters the Settings panes use, and lets go of the connection when the
 * user leaves. Where onboarding leads next is the root's to decide.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChatStore } from "../application/chat-store.js";
import { writeSettingsPatch } from "../application/settings-write.js";
import { isRecord } from "../domain/is-record.js";
import { hydrateChatAppearancePrefs } from "../features/chat/chat-appearance-prefs.js";
import { OnboardingView } from "../features/onboarding/OnboardingView.js";
import type { OnboardingLink } from "../features/onboarding/OnboardingChrome.js";
import type { OnboardingDeps } from "../features/onboarding/onboarding-deps.js";
import type { OnboardingExit } from "../features/onboarding/onboarding-steps.js";
import {
  createCredentialBridge,
  credentialsAvailable
} from "../infrastructure/tauri/credential-bridge.js";
import {
  desktopBridgeAvailable,
  openExternalUrl,
  prepareChatWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";
import { getDesktopCapabilities } from "../infrastructure/tauri/native-capabilities.js";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";
import { layers, type ThemeMode } from "../ui/theme/tokens.js";
import { useDismissable } from "../ui/accessibility/use-dismissable.js";
import { uiText } from "../i18n/ui-text.js";
import { MODAL_BACKDROP, WINDOW_BACKDROP_ATTRIBUTE } from "../ui/primitives/Dialog.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import { StandaloneWindowChrome } from "../features/shell/StandaloneWindowChrome.js";
import { useChatStore } from "./AppProviders.js";
import { useIpcActions } from "./use-ipc-actions.js";
import { createImportDeps } from "./import-ports.js";
import { loadChatToolCatalog } from "./chat-tool-catalog-port.js";
import { syncSettingsToRuntime } from "./sync-settings-secrets.js";

function settingsPorts(chatStore: ChatStore): OnboardingDeps["settings"] {
  return {
    load: async () => {
      const outcome = await chatStore.executeRaw("getSettings", undefined);
      return outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
    },
    save: async (settings, patch) => {
      await writeSettingsPatch(chatStore, patch, () => settings);
      hydrateChatAppearancePrefs(settings);
    }
  };
}

function openUrl(url: string): void {
  void openExternalUrl(url).catch(() => undefined);
}

async function terminalCommandInstalled(): Promise<boolean> {
  return desktopBridgeAvailable() && (await getDesktopCapabilities())?.terminalCommand === true;
}

/** The app under the onboarding overlay: out of the tab order and the accessibility tree while it covers it. */
export function InertWhile({ on, children }: { on: boolean; children: ReactNode }): JSX.Element {
  return (
    <div inert={on} aria-hidden={on || undefined} style={{ display: "contents" }}>
      {children}
    </div>
  );
}

/** Onboarding above the live shell: it rides the shell's own store and never unmounts the app. */
export function OnboardingOverlay({
  mode,
  platform,
  onFinish
}: {
  mode: ThemeMode;
  platform: DesktopPlatform;
  onFinish: (exit: OnboardingExit) => void;
}): JSX.Element {
  const chatStore = useChatStore();
  const panelRef = useRef<HTMLDivElement | null>(null);
  // The shared modal owner: Tab wraps in here, Escape leaves like "Skip setup" on the last
  // step, focus goes back to what had it.
  useDismissable(panelRef, {
    onEscape: () => onFinish({ kind: "welcome" }),
    trapFocus: true,
    initialFocus: (panel) => panel
  });
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={uiText("onboarding.welcome.title")}
      tabIndex={-1}
      style={{ position: "fixed", inset: 0, zIndex: layers.overlay }}
    >
      <div
        aria-hidden="true"
        {...{ [WINDOW_BACKDROP_ATTRIBUTE]: "" }}
        style={{ position: "absolute", inset: 0, ...MODAL_BACKDROP }}
      />
      <StandaloneWindowChrome mode={mode} platform={platform} fixedSize />
      {/* Positioned above the backdrop: an in-flow body would paint beneath its own scrim. */}
      <div style={{ position: "relative", zIndex: layers.content }}>
        <OnboardingBody chatStore={chatStore} owned={false} mode={mode} onFinish={onFinish} />
      </div>
    </div>
  );
}

export function OnboardingLayer({
  open,
  ...overlay
}: { open: boolean } & Parameters<typeof OnboardingOverlay>[0]): JSX.Element | null {
  return open ? <OnboardingOverlay {...overlay} /> : null;
}

export function OnboardingHost({
  transport,
  mode,
  onFinish
}: {
  transport: TransportAdapter;
  mode: ThemeMode;
  onFinish: (exit: OnboardingExit) => void;
}): JSX.Element | null {
  const chatStore = useMemo(() => new ChatStore(transport), [transport]);
  return <OnboardingBody chatStore={chatStore} owned mode={mode} onFinish={onFinish} />;
}

function OnboardingBody({
  chatStore,
  owned,
  mode,
  onFinish
}: {
  chatStore: ChatStore;
  /** True when this body opened the connection and so closes it again. */
  owned: boolean;
  mode: ThemeMode;
  onFinish: (exit: OnboardingExit) => void;
}): JSX.Element {
  const actions = useIpcActions(chatStore);
  const [link, setLink] = useState<OnboardingLink>(owned ? "connecting" : "ready");
  const [attempt, setAttempt] = useState(0);
  const { stream } = useSyncExternalStore(
    (onChange) => chatStore.subscribe(onChange),
    () => chatStore.getSnapshot()
  );

  // The first start after an install can take most of a minute while the OS scans the fresh
  // files: the window shows its steps at once and the runtime-bound ones wait on `link`.
  useEffect(() => {
    if (!owned) return;
    let cancelled = false;
    setLink("connecting");
    void (async () => {
      try {
        if (desktopBridgeAvailable()) await prepareChatWorkspace();
        await chatStore.connect("", "chat");
        if (!cancelled) setLink("ready");
      } catch {
        // Unreachable runtime: the steps say so and stay skippable.
        if (!cancelled) setLink("failed");
      }
    })();
    return () => {
      cancelled = true;
      void chatStore.disconnect();
    };
  }, [chatStore, owned, attempt]);

  const deps = useMemo<OnboardingDeps>(() => {
    const settings = settingsPorts(chatStore);
    return {
      providers: actions.providersActions,
      mcp: actions.mcpActions,
      settings,
      setup: {
        settings,
        providers: actions.providersActions,
        credentials: credentialsAvailable() ? createCredentialBridge() : null,
        syncToRuntime: (change) => syncSettingsToRuntime(chatStore, change),
        chooseModel: async (model, provider) => {
          const outcome = await chatStore.executeRaw("setModel", { model, provider });
          return (
            outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true
          );
        }
      },
      loadToolCatalog: () => loadChatToolCatalog(chatStore),
      terminalCommandInstalled,
      import: createImportDeps({ chatStore, providers: actions.providersActions, openUrl }),
      openUrl
    };
  }, [chatStore, actions]);

  return (
    <OnboardingView
      mode={mode}
      deps={deps}
      link={link}
      localEngine={stream.localEngine}
      connectedProviders={stream.connectedProviders}
      onRetry={() => setAttempt((count) => count + 1)}
      onFinish={onFinish}
    />
  );
}
