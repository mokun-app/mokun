/**
 * Workspace selection: which folder the desktop runtime is opened against.
 * Client-local persistence only (mirrors the Swift client's
 * `lastCodeWorkspacePath`; no secrets). Pure read/write helpers so the
 * container owns React state and tests need no DOM.
 *
 * Authorization never travels here as a path: the persisted `recentId` is a
 * durable native lease resolved by Rust (`open_recent_workspace` /
 * `connect_runtime` lease arm). The persisted `root` is display-only — it
 * names the workspace in the UI and is never re-sent as authorization.
 */

import { defaultStorage, readJson, removeKey, writeJson, type StorageLike } from "./storage.js";
import { trimTrailing } from "../domain/char-trim.js";

export interface WorkspaceState {
  root: string;
  name: string;
  /** Native-only picker grant; never persisted in browser storage. */
  grantId?: string;
  /** Durable native lease (recent-workspaces record id); resolves on boot and reconnect. */
  recentId?: string;
  /** The app-owned Chat Workspace (Chat and Design run in it, Code never does); false = checked, not it. */
  chat?: boolean;
}

const STORAGE_KEY = "mokun.workspace";
const CODE_STORAGE_KEY = "mokun.codeWorkspace";

/** Last path segment for both separators; falls back to the full path. */
export function workspaceNameFromPath(path: string): string {
  const trimmed = trimTrailing(path, "\\/");
  const segment = trimmed.split(/[\\/]/).pop() ?? "";
  return segment.length > 0 ? segment : trimmed.length > 0 ? trimmed : path;
}

export function workspaceFromSelection(
  selection: string | { grantId: string; name: string; displayPath?: string; recentId?: string }
): WorkspaceState {
  if (typeof selection === "string") {
    return { root: selection, name: workspaceNameFromPath(selection) };
  }
  return {
    root: selection.displayPath ?? "",
    name: selection.name,
    grantId: selection.grantId,
    ...(selection.recentId ? { recentId: selection.recentId } : {})
  };
}

/** Whether Code can run in this workspace: not the Chat Workspace, and (natively) leased. */
export function isCodeWorkspace(state: WorkspaceState, native: boolean): boolean {
  return !state.chat && (!native || Boolean(state.recentId));
}

/** Stored workspace, or null when absent/malformed (never throws). */
export function readWorkspace(
  storage: StorageLike | null = defaultStorage(),
  key: string = STORAGE_KEY
): WorkspaceState | null {
  const parsed = readJson<unknown>(storage, key);
  if (typeof parsed !== "object" || parsed === null) return null;
  const { root, name, recentId, chat } = parsed as {
    root?: unknown;
    name?: unknown;
    recentId?: unknown;
    chat?: unknown;
  };
  if (typeof root !== "string" || root.length === 0) return null;
  return {
    root,
    name: typeof name === "string" && name.length > 0 ? name : workspaceNameFromPath(root),
    ...(typeof recentId === "string" && recentId.length > 0 ? { recentId } : {}),
    ...(typeof chat === "boolean" ? { chat } : {})
  };
}

export function writeWorkspace(
  state: WorkspaceState | null,
  storage: StorageLike | null = defaultStorage(),
  key: string = STORAGE_KEY
): void {
  if (!state) {
    removeKey(storage, key);
    return;
  }
  writeJson(storage, key, {
    root: state.root,
    name: state.name,
    ...(state.recentId ? { recentId: state.recentId } : {}),
    ...(state.chat !== undefined ? { chat: state.chat } : {})
  });
}

/** The Code tab's own folder, kept apart from whatever Chat last opened (Swift `lastCodeWorkspacePath`). */
export function readCodeWorkspace(
  storage: StorageLike | null = defaultStorage()
): WorkspaceState | null {
  return readWorkspace(storage, CODE_STORAGE_KEY);
}

export function writeCodeWorkspace(
  state: WorkspaceState | null,
  storage: StorageLike | null = defaultStorage()
): void {
  writeWorkspace(state, storage, CODE_STORAGE_KEY);
}
