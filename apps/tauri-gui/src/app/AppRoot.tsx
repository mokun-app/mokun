/**
 * Welcome/composition root: picks the boot workspace through the native
 * bridge (folder picker, shared chat workspace, durable recent leases) and
 * mounts `App` behind the transport providers once a workspace is known.
 * Extracted from `App.tsx` to keep the container under the structural-debt
 * trigger.
 */

import type { JSX } from "react";
import { useMemo, useState } from "react";
import { App } from "./App.js";
import { AppProviders } from "./AppProviders.js";
import { WelcomeView } from "../features/welcome/WelcomeView.js";
import { SecretStorePromptHost } from "./SecretStorePromptHost.js";
import { InertWhile, OnboardingHost, OnboardingLayer } from "./OnboardingHost.js";
import { useWelcomeRecents } from "./use-welcome-recents.js";
import { useOnboardingRoot } from "./use-onboarding-root.js";
import { useCodeStart } from "./use-code-start.js";
import { useWelcomeActions } from "./use-welcome-actions.js";
import type { OnboardingMode } from "../application/onboarding-store.js";
import { StandaloneWindowChrome } from "../features/shell/StandaloneWindowChrome.js";
import { useClientCapabilities } from "./use-client-capabilities.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import {
  mergeWelcomeRecents,
  type WelcomeProjectRecord
} from "../features/welcome/welcome-recents.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import {
  isCodeWorkspace,
  readWorkspace,
  workspaceNameFromPath,
  type WorkspaceState
} from "../application/workspace-store.js";
import { bootWorkspace, useCodeWorkspace, useGoneFolder } from "./use-code-workspace.js";
import {
  readPersistedDesignTab,
  readPersistedSurface,
  readPersistedTheme,
  resolveThemeMode
} from "../application/app-shell-store.js";
import type { ClientSurface } from "../application/design-shell.js";
import { usePrefersDark, usePrefersMoreContrast } from "./app-chrome.js";
import { unavailableTransport } from "../infrastructure/runtime/unavailable-transport.js";
import { isTauriRuntime } from "../infrastructure/tauri/tauri-transport.js";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";

export interface AppRootProps {
  transport?: TransportAdapter;
  workspaceRoot?: string;
  workspaceName?: string;
  /** Deterministic fixture input for visual parity captures. */
  welcomeRecentSpaces?: WelcomeRecentSpace[];
  /** Fixture chat / design project records merged into the start screen's Recent list. */
  welcomeProjects?: WelcomeProjectRecord[];
  welcomeGreeting?: string;
  /** Dev-only platform override for parity captures of Windows/Linux chrome. */
  platformOverride?: DesktopPlatform;
  /** First-run onboarding: `auto` once per version, `force` always, `off` never (tests, captures). */
  onboardingMode?: OnboardingMode;
}

export function AppRoot({
  transport,
  workspaceRoot,
  workspaceName,
  welcomeRecentSpaces = [],
  welcomeProjects = [],
  welcomeGreeting,
  platformOverride,
  onboardingMode = "off"
}: AppRootProps): JSX.Element {
  const resolved = useMemo(() => transport ?? unavailableTransport(), [transport]);
  const native = useMemo(() => isTauriRuntime(), []);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(() => {
    if (workspaceRoot) {
      return { root: workspaceRoot, name: workspaceName ?? workspaceNameFromPath(workspaceRoot) };
    }
    const stored = readWorkspace();
    if (!stored) return null;
    // Fail closed in the native shell: a persisted display path without a
    // native lease cannot re-enter the connect path — require re-selection.
    if (native && !stored.recentId) return null;
    return bootWorkspace(stored);
  });
  const code = useCodeWorkspace(native, workspace, setWorkspace, !!workspaceRoot);
  const { adopt } = code;
  const hasWorkspace = workspace !== null;
  const lastSurface: ClientSurface = readPersistedDesignTab() ? "design" : readPersistedSurface();
  const { recentSpaces, setRecentSpaces, projectRecents, refreshRecentSpaces } = useWelcomeRecents(
    welcomeRecentSpaces,
    welcomeProjects
  );

  const {
    openFolder,
    openChat,
    openRecent,
    removeRecent,
    busy: welcomeBusy,
    setBusy: setWelcomeBusy,
    error: pickError
  } = useWelcomeActions({ adopt, hasWorkspace, refreshRecentSpaces, setRecentSpaces });

  const capabilities = useClientCapabilities(platformOverride);
  const prefersDark = usePrefersDark();
  usePrefersMoreContrast();
  const mode: ThemeMode = resolveThemeMode(readPersistedTheme(), prefersDark);

  const codeStart = useCodeStart({
    mode,
    platform: capabilities.platform,
    native,
    hasWorkspace,
    recentSpaces,
    projectRecents,
    adopt,
    refreshRecents: refreshRecentSpaces,
    removeRecent: (space) => void removeRecent(space),
    openChat,
    setBusy: setWelcomeBusy
  });
  const enterCode = codeStart.enterCode;
  useGoneFolder(workspace, setWorkspace, codeStart.open);

  const codeReady = workspace !== null && isCodeWorkspace(workspace, native);
  const launchers = { openCodeStart: codeStart.open, openChat, hasWorkspace, codeReady };
  const onboarding = useOnboardingRoot(onboardingMode, launchers);

  if (code.legacyPending) return <></>;
  if (!workspace) {
    return (
      <>
        <StandaloneWindowChrome mode={mode} platform={capabilities.platform} />
        {onboarding.open ? (
          <OnboardingHost transport={resolved} mode={mode} onFinish={onboarding.finish} />
        ) : codeStart.screen ? (
          codeStart.screen
        ) : (
          <WelcomeView
            mode={mode}
            recentSpaces={mergeWelcomeRecents(recentSpaces, projectRecents)}
            {...(welcomeGreeting ? { greetingOverride: welcomeGreeting } : {})}
            onOpenCode={() => void codeStart.enterFromTitle()}
            lastSurface={lastSurface}
            onOpenChat={() => void openChat({ surface: "chat" })}
            onOpenDesign={() => void openChat({ surface: "design" })}
            onOpenRecent={(space) => void openRecent(space)}
            onRemoveRecent={(space) => void removeRecent(space)}
            busy={welcomeBusy}
            error={pickError}
          />
        )}
      </>
    );
  }
  return (
    <AppProviders transport={resolved}>
      <InertWhile on={onboarding.open || codeStart.screen !== null}>
        <App
          workspaceRoot={workspace.root}
          workspaceName={workspace.name}
          {...(workspace.grantId ? { workspaceGrantId: workspace.grantId } : {})}
          {...(workspace.recentId ? { workspaceLeaseId: workspace.recentId } : {})}
          initialRecentSpaces={recentSpaces}
          {...(platformOverride ? { initialPlatform: platformOverride } : {})}
          onOpenFolder={openFolder}
          onOpenWorkspace={code.openWorkspace}
          onOpenChatWorkspace={code.openChatWorkspace}
          codeReady={isCodeWorkspace(workspace, native)}
          onEnterCode={enterCode}
        />
      </InertWhile>
      {codeStart.screen}
      <SecretStorePromptHost
        mode={mode}
        coveredByOtherScreen={onboarding.open || codeStart.screen !== null}
      />
      <OnboardingLayer
        open={onboarding.open}
        mode={mode}
        platform={capabilities.platform}
        onFinish={onboarding.finish}
      />
    </AppProviders>
  );
}
