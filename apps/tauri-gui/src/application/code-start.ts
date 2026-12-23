/**
 * The Code start view's rules (no runtime exists yet): which folder the chip
 * opens with, what a picked folder becomes, and the first message that waits
 * for the folder's runtime. The request is held in memory only: it belongs to
 * this window's next connect, never to a relaunch.
 */

import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import type { SelectedPath } from "../infrastructure/tauri/desktop-bridge.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import type { StartRequest } from "./start-chat.js";
import type { WorkspaceState } from "./workspace-store.js";

/** The folders the start view lists: code folders only, the chat / design projects stay on the title screen. */
export function codeStartFolders(spaces: ReadonlyArray<WelcomeRecentSpace>): WelcomeRecentSpace[] {
  return spaces.filter((space) => (space.kind ?? "folder") === "folder");
}

/** The chip's first folder: the one Code last ran in while it is still listed, else the newest. */
export function initialCodeStartFolder(
  folders: ReadonlyArray<WelcomeRecentSpace>,
  remembered: WorkspaceState | null
): WelcomeRecentSpace | null {
  const last = remembered?.recentId
    ? folders.find((folder) => folder.id === remembered.recentId)
    : undefined;
  return last ?? folders[0] ?? null;
}

/** A folder the native picker returned, as a chip choice; null when it carries no lease to open it by. */
export function folderFromPick(picked: SelectedPath, now: number): WelcomeRecentSpace | null {
  if (!picked.recentId) return null;
  return {
    id: picked.recentId,
    name: picked.name,
    path: picked.displayPath ?? "",
    lastOpened: now,
    kind: "folder"
  };
}

export interface HeldCodeStartMessage {
  /** The lease of the folder the message is for. */
  recentId: string;
  /** What was typed, picked and staged; it starts the chat once the folder's runtime is up. */
  request: StartRequest;
}

let held: HeldCodeStartMessage | null = null;

export function holdCodeStartMessage(message: HeldCodeStartMessage | null): void {
  held = message;
}

/** The message for this folder's connect; a connect for any other folder discards it. */
export function takeCodeStartMessage(recentId: string | undefined): HeldCodeStartMessage | null {
  const message = held;
  held = null;
  return message && message.recentId === recentId ? message : null;
}

export interface CodeStartDelivery {
  surface: string;
  workspaceLeaseId: string | undefined;
  /** Creates the chat and applies the request (`runStart`). */
  start: (request: StartRequest) => Promise<void>;
  /** A start that fails is shown, not retried. */
  report: (reason: string) => void;
}

/** Called once a connect finished: the held request becomes a new chat's first message. */
export async function deliverCodeStartMessage(target: CodeStartDelivery): Promise<void> {
  if (target.surface !== "code") return;
  const message = takeCodeStartMessage(target.workspaceLeaseId);
  if (!message) return;
  try {
    await target.start({ ...message.request, returnToDraft: true });
  } catch (cause) {
    target.report(unknownErrorMessage(cause, uiText("app.domain.chat.sendRejected")));
  }
}
