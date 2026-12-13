/**
 * Continue in Code: which code folders the target picker offers. The recent
 * code workspaces (native listing), the one the Code tab has open first,
 * then most recent first. A folder a chat project serves (the shared Chat
 * Workspace, a chat or design project's folder) is Mokun's own, never a code
 * project, so it is left out — Rust refuses it too.
 */

import { abbreviateHomePath } from "../domain/abbreviate-home-path.js";
import { servesRoot } from "./design-shell.js";

/** A recent code workspace as the native listing returns it. */
export interface HandoffRecentWorkspace {
  id: string;
  name: string;
  displayPath: string;
  lastOpened: number;
  instructionFile?: string | undefined;
}

export interface HandoffTargetRow {
  recentId: string;
  name: string;
  /** The folder, `~`-shortened under the home directory. */
  path: string;
  /** The Code tab has this folder open. */
  current: boolean;
  instructionFile?: string | undefined;
}

export function designHandoffTargets(
  recents: ReadonlyArray<HandoffRecentWorkspace>,
  facts: {
    /** Lease of the window's code workspace, when it has one. */
    currentLeaseId?: string | null | undefined;
    /** Folders chat projects serve (`ChatProjectSummary.workspaceRoot`). */
    chatProjectRoots: ReadonlyArray<string | undefined>;
    homeDir?: string | null | undefined;
  }
): HandoffTargetRow[] {
  const isChatFolder = (path: string): boolean =>
    facts.chatProjectRoots.some((root) => servesRoot(path, root));
  return recents
    .filter((entry) => entry.displayPath && !isChatFolder(entry.displayPath))
    .map((entry, order) => ({ entry, order, current: entry.id === facts.currentLeaseId }))
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        b.entry.lastOpened - a.entry.lastOpened ||
        a.order - b.order
    )
    .map(({ entry, current }) => ({
      recentId: entry.id,
      name: entry.name,
      path: abbreviateHomePath(entry.displayPath, facts.homeDir),
      current,
      ...(entry.instructionFile ? { instructionFile: entry.instructionFile } : {})
    }));
}
