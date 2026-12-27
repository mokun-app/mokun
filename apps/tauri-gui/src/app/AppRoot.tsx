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
import { SleptStartPage, useSleptFolder } from "./SleptStartPage.js";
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

const lastSurface = (): ClientSurface =>
  readPersistedDesignTab() ? "design" : readPersistedSurface();

/** The folder the window opens with; null shows the start page. */
function firstWorkspace(native: boolean, root?: string, name?: string): WorkspaceState | null {
  if (root) return { root, name: name ?? workspaceNameFromPath(root) };
  const stored = readWorkspace();
  if (!stored) return null;
  // Fail closed in the native shell: a persisted display path without a
  // native lease cannot re-enter the connect path — require re-selection.
  if (native && !stored.recentId) return null;
  return bootWorkspace(stored);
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
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(() =>
    firstWorkspace(native, workspaceRoot, workspaceName)
  );
  const code = useCodeWorkspace(native, workspace, setWorkspace, !!workspaceRoot);
  const hasWorkspace = workspace !== null;
  const { recentSpaces, setRecentSpaces, projectRecents, refreshRecentSpaces } = useWelcomeRecents(
    welcomeRecentSpaces,
    welcomeProjects
  );
  const { slept, onFrontSlept, adopt } = useSleptFolder(code.adopt, refreshRecentSpaces);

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
  usePrefersMoreContrast();
  const mode: ThemeMode = resolveThemeMode(readPersistedTheme(), usePrefersDark());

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
  useGoneFolder(workspace, setWorkspace, codeStart.open);

  const codeReady = workspace !== null && isCodeWorkspace(workspace, native);
  const launchers = { openCodeStart: codeStart.open, openChat, hasWorkspace, codeReady };
  const onboarding = useOnboardingRoot(onboardingMode, launchers);

  const welcome = {
    mode,
    ...(welcomeGreeting ? { greetingOverride: welcomeGreeting } : {}),
    onOpenCode: () => void codeStart.enterFromTitle(),
    lastSurface: lastSurface(),
    onOpenChat: () => void openChat({ surface: "chat" }),
    onOpenDesign: () => void openChat({ surface: "design" }),
    onOpenRecent: (space: WelcomeRecentSpace) => void openRecent(space),
    onRemoveRecent: (space: WelcomeRecentSpace) => void removeRecent(space),
    busy: welcomeBusy,
    error: pickError
  };

  const covered = onboarding.open || slept || codeStart.screen !== null;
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
            {...welcome}
            recentSpaces={mergeWelcomeRecents(recentSpaces, projectRecents)}
          />
        )}
      </>
    );
  }
  return (
    <AppProviders transport={resolved}>
      <InertWhile on={covered}>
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
          codeReady={codeReady}
          onEnterCode={codeStart.enterCode}
          onFrontSlept={onFrontSlept}
          startPageShown={slept}
        />
      </InertWhile>
      {slept ? (
        <SleptStartPage
          {...welcome}
          platform={capabilities.platform}
          recentSpaces={mergeWelcomeRecents(recentSpaces, [])}
        />
      ) : null}
      {codeStart.screen}
      <SecretStorePromptHost mode={mode} coveredByOtherScreen={covered} />
      <OnboardingLayer
        open={onboarding.open}
        mode={mode}
        platform={capabilities.platform}
        onFinish={onboarding.finish}
      />
    </AppProviders>
  );
}
