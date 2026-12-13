/**
 * The root's side of the Code start view: when it is showing, which folders
 * it lists, and what sending does — open the chosen folder as Code's
 * workspace (the same lease flow as a recent row) and hand the typed text to
 * that folder's runtime as a new chat's first message
 * (`application/code-start.ts`). Picking a folder opens nothing; only a send
 * does.
 */

import type { JSX } from "react";
import { useCallback, useMemo, useState } from "react";
import {
  codeStartFolders,
  folderFromPick,
  holdCodeStartMessage,
  initialCodeStartFolder
} from "../application/code-start.js";
import type { StartRequest } from "../application/start-chat.js";
import type { ClientSurface } from "../application/design-shell.js";
import { deliverLaunchIntent } from "../application/launch-intent.js";
import { persistWelcomeLaunch, type ChatRuntimeLaunch } from "../application/welcome-launch.js";
import {
  readCodeWorkspace,
  workspaceFromSelection,
  type WorkspaceState
} from "../application/workspace-store.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import { CodeStartScreen } from "../features/code-start/CodeStartScreen.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import {
  mergeWelcomeRecents,
  type WelcomeProjectRecord
} from "../features/welcome/welcome-recents.js";
import { cachedStartPort } from "./start-composer-port.js";
import { useEnterCode } from "./use-code-workspace.js";
import { uiText } from "../i18n/ui-text.js";
import { openRecentWorkspace, pickDirectory } from "../infrastructure/tauri/desktop-bridge.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

/** How many recents the start view reads before it keeps the code folders. @provenance design */
const RECENTS_READ = 12;

export interface CodeStartInput {
  mode: ThemeMode;
  platform: DesktopPlatform;
  native: boolean;
  /** A shell is mounted: the start view sits above it and leaves back to it. */
  hasWorkspace: boolean;
  recentSpaces: ReadonlyArray<WelcomeRecentSpace>;
  projectRecents: ReadonlyArray<WelcomeProjectRecord>;
  adopt: (next: WorkspaceState) => void;
  refreshRecents: () => Promise<void>;
  removeRecent: (space: WelcomeRecentSpace) => void;
  openChat: (launch: ChatRuntimeLaunch) => Promise<void>;
  /** The title screen's busy card. */
  setBusy: (surface: ClientSurface | null) => void;
}

export interface CodeStart {
  /** Shows the start view (a prompt may wait in its field). */
  open: (seed?: string) => void;
  /** The start view while it is showing. */
  screen: JSX.Element | null;
  /** The Code tab from a window on the Chat Workspace: Code's folder, else the start view. */
  enterCode: () => Promise<boolean>;
  /** The title screen's Code card: the same, from no window at all. */
  enterFromTitle: () => Promise<void>;
}

export function useCodeStart(input: CodeStartInput): CodeStart {
  const { adopt, refreshRecents, hasWorkspace, openChat } = input;
  const [shown, setShown] = useState<{ seed?: string } | null>(null);
  const open = useCallback((seed?: string): void => setShown(seed ? { seed } : {}), []);
  const folders = useMemo(
    () =>
      codeStartFolders(mergeWelcomeRecents(input.recentSpaces, input.projectRecents, RECENTS_READ)),
    [input.recentSpaces, input.projectRecents]
  );
  const initial = useMemo(
    () => (shown ? initialCodeStartFolder(folders, readCodeWorkspace()) : null),
    [shown, folders]
  );

  // The pick offered here is the catalog the last runtime gave; none yet means no list to pick from.
  const cached = useMemo(() => (shown ? cachedStartPort() : undefined), [shown]);
  const start = useCallback(
    async (folder: WelcomeRecentSpace, request: StartRequest): Promise<void> => {
      const selected = await openRecentWorkspace(folder.id);
      holdCodeStartMessage({ recentId: selected.recentId ?? folder.id, request });
      persistWelcomeLaunch({ surface: "code" });
      adopt(workspaceFromSelection(selected));
      setShown(null);
      // A mounted shell shows Code at once; a fresh one reads the persisted launch.
      if (hasWorkspace) deliverLaunchIntent({ surface: "code" });
      void refreshRecents().catch(() => {});
    },
    [adopt, hasWorkspace, refreshRecents]
  );

  const pick = useCallback(async (): Promise<WelcomeRecentSpace | null> => {
    const picked = await pickDirectory({
      title: uiText("app.pickers.openFolder"),
      purpose: "workspace"
    });
    if (!picked) return null;
    // A pick with no lease cannot be opened later; natively every workspace pick has one.
    const folder = folderFromPick(picked, Date.now());
    if (folder) await refreshRecents().catch(() => {});
    return folder;
  }, [refreshRecents]);

  const selectSurface = useCallback(
    (surface: ClientSurface): void => {
      if (surface === "code") return;
      if (hasWorkspace) {
        setShown(null);
        deliverLaunchIntent({ surface });
      } else {
        void openChat({ surface });
      }
    },
    [hasWorkspace, openChat]
  );

  const enterCode = useEnterCode(input.native, adopt, open);
  const { setBusy } = input;
  const enterFromTitle = useCallback(async (): Promise<void> => {
    persistWelcomeLaunch({ surface: "code" });
    setBusy("code");
    try {
      await enterCode();
    } finally {
      setBusy(null);
    }
  }, [enterCode, setBusy]);

  const screen = shown ? (
    <CodeStartScreen
      mode={input.mode}
      platform={input.platform}
      folders={folders}
      initialFolder={initial}
      composer={cached}
      seed={shown.seed}
      onPickFolder={pick}
      onStart={start}
      onSelectSurface={selectSurface}
      onRemoveRecent={input.removeRecent}
      onDismiss={hasWorkspace ? () => setShown(null) : undefined}
    />
  ) : null;
  return { open, screen, enterCode, enterFromTitle };
}
