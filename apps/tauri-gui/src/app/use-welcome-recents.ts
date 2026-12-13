/**
 * The start screen's recents: the recent workspaces and the chat / design
 * projects, both read natively (no runtime exists yet). Fixture input seeds
 * them for parity captures.
 */

import { useCallback, useEffect, useState } from "react";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import type { WelcomeProjectRecord } from "../features/welcome/welcome-recents.js";
import {
  desktopBridgeAvailable,
  listChatProjectRecents,
  listRecentWorkspaces
} from "../infrastructure/tauri/desktop-bridge.js";

export function useWelcomeRecents(
  initialSpaces: WelcomeRecentSpace[],
  initialProjects: WelcomeProjectRecord[]
) {
  const [recentSpaces, setRecentSpaces] = useState<WelcomeRecentSpace[]>(initialSpaces);
  const [projectRecents, setProjectRecents] = useState<WelcomeProjectRecord[]>(initialProjects);

  const refreshRecentSpaces = useCallback(async (): Promise<void> => {
    if (!desktopBridgeAvailable()) return;
    const entries = await listRecentWorkspaces();
    setRecentSpaces(
      entries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        path: entry.displayPath,
        lastOpened: entry.lastOpened,
        ...(entry.instructionFile ? { instructionFile: entry.instructionFile } : {})
      }))
    );
  }, []);

  useEffect(() => {
    void refreshRecentSpaces().catch(() => {});
    if (!desktopBridgeAvailable()) return;
    void listChatProjectRecents()
      .then(setProjectRecents)
      .catch(() => {});
  }, [refreshRecentSpaces]);

  return { recentSpaces, setRecentSpaces, projectRecents, refreshRecentSpaces };
}
