/**
 * The title screen's launchers: open a folder through the dialog, a recent
 * folder or project through its lease, the shared Chat Workspace for Chat and
 * Design, and remove a recent. Each one adopts the workspace it opened;
 * a failure is shown on the title screen (or as a toast over a shell).
 */

import { useCallback, useState } from "react";
import type { ClientSurface } from "../application/design-shell.js";
import { persistWelcomeLaunch, type ChatRuntimeLaunch } from "../application/welcome-launch.js";
import { workspaceFromSelection, type WorkspaceState } from "../application/workspace-store.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { welcomeLaunchOf } from "../features/welcome/welcome-recents.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { uiText } from "../i18n/ui-text.js";
import {
  openRecentWorkspace,
  pickDirectory,
  prepareChatWorkspace,
  removeRecentWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";

function reportPickError(
  error: unknown,
  workspaceOpen: boolean,
  setPickError: (message: string) => void
): void {
  if (workspaceOpen) showToast(unknownErrorMessage(error), { isError: true });
  else setPickError(unknownErrorMessage(error));
}

export function useWelcomeActions(input: {
  adopt: (next: WorkspaceState) => void;
  hasWorkspace: boolean;
  refreshRecentSpaces: () => Promise<void>;
  setRecentSpaces: (update: (current: WelcomeRecentSpace[]) => WelcomeRecentSpace[]) => void;
}) {
  const { adopt, hasWorkspace, refreshRecentSpaces, setRecentSpaces } = input;
  const [welcomeBusy, setWelcomeBusy] = useState<ClientSurface | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const openFolder = useCallback(async (): Promise<boolean> => {
    setWelcomeBusy("code");
    setPickError(null);
    try {
      const picked = await pickDirectory({
        title: uiText("app.pickers.openFolder"),
        purpose: "workspace"
      });
      if (picked) {
        persistWelcomeLaunch({ surface: "code" });
        adopt(workspaceFromSelection(picked));
        await refreshRecentSpaces();
        return true;
      }
    } catch (error) {
      // The start screen shows the error; with a workspace open it is not mounted.
      reportPickError(error, hasWorkspace, setPickError);
    } finally {
      setWelcomeBusy(null);
    }
    return false;
  }, [adopt, refreshRecentSpaces, hasWorkspace]);

  // Chat and Design both start the chat runtime; the persisted launch picks
  // the tab the shell opens on and, for a project row, the project it serves
  // (`chatProjectToServe`). The cards open Chat's own pick and the Design
  // start page, not the last design.
  const openChat = useCallback(
    async (launch: ChatRuntimeLaunch): Promise<void> => {
      setWelcomeBusy(launch.surface);
      setPickError(null);
      try {
        const prepared = await prepareChatWorkspace();
        persistWelcomeLaunch(launch);
        adopt({ ...workspaceFromSelection(prepared), chat: true });
      } catch (error) {
        setPickError(unknownErrorMessage(error));
      } finally {
        setWelcomeBusy(null);
      }
    },
    [adopt]
  );

  const openRecent = useCallback(
    async (space: WelcomeRecentSpace): Promise<void> => {
      const launch = welcomeLaunchOf(space);
      if (launch) {
        await openChat(launch);
        return;
      }
      setWelcomeBusy("code");
      setPickError(null);
      try {
        const prepared = await openRecentWorkspace(space.id);
        persistWelcomeLaunch({ surface: "code" });
        adopt(workspaceFromSelection(prepared));
        await refreshRecentSpaces();
      } catch (error) {
        setPickError(unknownErrorMessage(error));
      } finally {
        setWelcomeBusy(null);
      }
    },
    [adopt, openChat, refreshRecentSpaces]
  );

  const removeRecent = useCallback(async (space: WelcomeRecentSpace): Promise<void> => {
    setPickError(null);
    try {
      await removeRecentWorkspace(space.id);
      setRecentSpaces((current) => current.filter((entry) => entry.id !== space.id));
    } catch (error) {
      setPickError(unknownErrorMessage(error));
    }
  }, []);

  return {
    openFolder,
    openChat,
    openRecent,
    removeRecent,
    busy: welcomeBusy,
    setBusy: setWelcomeBusy,
    error: pickError
  };
}
