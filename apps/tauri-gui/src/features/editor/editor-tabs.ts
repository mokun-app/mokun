/**
 * Pure editor tab model (VS Code semantics). A single-click / Space open is a
 * *preview* tab (italic) that the next preview replaces; editing, a
 * double-click on the tab, or an Enter open pins it. New tabs open to the
 * right of the active one; closing activates the right neighbour, else the
 * left. Tabs follow explorer renames/moves and mark deletions.
 *
 * Text lives in the editor engine (one document per tab path); this model
 * only tracks the metadata the chrome renders.
 */

import { isSameOrDescendant, remapPath } from "../../domain/workspace-path.js";
import type { EndOfLine, IndentStyle } from "./editor-status.js";

export type EditorViewMode = "code" | "split" | "preview";

export type TabContent =
  | { kind: "loading" }
  | { kind: "text"; eol: EndOfLine; indent: IndentStyle }
  | { kind: "image"; dataUrl: string; mimeType: string; sizeBytes: number }
  | { kind: "too-large"; sizeBytes: number | null }
  | { kind: "binary"; sizeBytes: number | null }
  | { kind: "error"; message: string };

export type DiskState = "synced" | "changed" | "deleted";

export interface EditorTab {
  path: string;
  preview: boolean;
  dirty: boolean;
  content: TabContent;
  /** Disk mtime of the loaded / last saved version (conflict baseline). */
  modifiedAtMs: number;
  disk: DiskState;
  /** A save hit a conflict and waits for Reload / Overwrite. */
  conflict: boolean;
  view: EditorViewMode;
}

export interface TabsState {
  tabs: EditorTab[];
  activePath: string | null;
}

export const EMPTY_TABS: TabsState = { tabs: [], activePath: null };

export function findTab(state: TabsState, path: string | null): EditorTab | undefined {
  return path === null ? undefined : state.tabs.find((tab) => tab.path === path);
}

export function newTab(path: string, preview: boolean, view: EditorViewMode = "code"): EditorTab {
  return {
    path,
    preview,
    dirty: false,
    content: { kind: "loading" },
    modifiedAtMs: 0,
    disk: "synced",
    conflict: false,
    view
  };
}

export interface OpenResult {
  state: TabsState;
  /** A clean preview tab this open replaced (its engine document can go). */
  replaced: string | null;
  /** True when the tab did not exist yet and needs loading. */
  created: boolean;
}

export function openTab(
  state: TabsState,
  path: string,
  options: { pinned: boolean; view?: EditorViewMode }
): OpenResult {
  const existing = findTab(state, path);
  if (existing) {
    const tabs = options.pinned
      ? state.tabs.map((tab) => (tab.path === path ? { ...tab, preview: false } : tab))
      : state.tabs;
    return { state: { tabs, activePath: path }, replaced: null, created: false };
  }
  const tab = newTab(path, !options.pinned, options.view);
  const previewIndex = state.tabs.findIndex((candidate) => candidate.preview && !candidate.dirty);
  if (!options.pinned && previewIndex !== -1) {
    const replaced = state.tabs[previewIndex]?.path ?? null;
    const tabs = state.tabs.map((candidate, index) => (index === previewIndex ? tab : candidate));
    return { state: { tabs, activePath: path }, replaced, created: true };
  }
  const activeIndex = state.tabs.findIndex((candidate) => candidate.path === state.activePath);
  const at = activeIndex === -1 ? state.tabs.length : activeIndex + 1;
  const tabs = [...state.tabs.slice(0, at), tab, ...state.tabs.slice(at)];
  return { state: { tabs, activePath: path }, replaced: null, created: true };
}

export function activateTab(state: TabsState, path: string): TabsState {
  return findTab(state, path) ? { ...state, activePath: path } : state;
}

export function pinTab(state: TabsState, path: string): TabsState {
  const tab = findTab(state, path);
  if (!tab?.preview) return state;
  return updateTab(state, path, { preview: false });
}

export function updateTab(state: TabsState, path: string, patch: Partial<EditorTab>): TabsState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (tab.path !== path) return tab;
    changed = true;
    return { ...tab, ...patch };
  });
  return changed ? { ...state, tabs } : state;
}

/** Leaves a tab's full preview for its text; a split view already shows it. */
export function showCode(state: TabsState, path: string): TabsState {
  return findTab(state, path)?.view === "preview"
    ? updateTab(state, path, { view: "code" })
    : state;
}

export type CloseScope = "self" | "others" | "right" | "saved" | "all";

/** Paths a tab close command affects (relative to `path`). */
export function closeTargets(state: TabsState, path: string, scope: CloseScope): string[] {
  const index = state.tabs.findIndex((tab) => tab.path === path);
  switch (scope) {
    case "self":
      return index === -1 ? [] : [path];
    case "others":
      return state.tabs.filter((tab) => tab.path !== path).map((tab) => tab.path);
    case "right":
      return index === -1 ? [] : state.tabs.slice(index + 1).map((tab) => tab.path);
    case "saved":
      return state.tabs.filter((tab) => !tab.dirty).map((tab) => tab.path);
    case "all":
      return state.tabs.map((tab) => tab.path);
  }
}

export function closeTabs(state: TabsState, paths: readonly string[]): TabsState {
  const closing = new Set(paths);
  if (closing.size === 0) return state;
  const tabs = state.tabs.filter((tab) => !closing.has(tab.path));
  if (state.activePath === null || !closing.has(state.activePath)) {
    return { tabs, activePath: tabs.length === 0 ? null : state.activePath };
  }
  const index = state.tabs.findIndex((tab) => tab.path === state.activePath);
  const right = state.tabs.slice(index + 1).find((tab) => !closing.has(tab.path));
  const left = state.tabs
    .slice(0, index)
    .reverse()
    .find((tab) => !closing.has(tab.path));
  return { tabs, activePath: right?.path ?? left?.path ?? null };
}

/** Ctrl+Tab / Ctrl+Shift+Tab neighbour (wrapping). */
export function cycleTab(state: TabsState, direction: 1 | -1): string | null {
  if (state.tabs.length === 0) return null;
  const index = state.tabs.findIndex((tab) => tab.path === state.activePath);
  const next = (index + direction + state.tabs.length) % state.tabs.length;
  return state.tabs[next]?.path ?? null;
}

/** Tabs follow a rename/move of `from` → `to` (files and whole folders). */
export function renameTabs(
  state: TabsState,
  from: string,
  to: string
): { state: TabsState; moves: Array<[string, string]> } {
  const moves: Array<[string, string]> = [];
  const tabs = state.tabs.map((tab) => {
    const next = remapPath(tab.path, from, to);
    if (next === tab.path) return tab;
    moves.push([tab.path, next]);
    return { ...tab, path: next, disk: "synced" as const };
  });
  if (moves.length === 0) return { state, moves };
  const activePath = state.activePath === null ? null : remapPath(state.activePath, from, to);
  return { state: { tabs, activePath }, moves };
}

/** Tabs at or under a deleted path keep their buffer but show "Deleted from disk". */
export function markDeleted(state: TabsState, path: string): TabsState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (!isSameOrDescendant(tab.path, path) || tab.disk === "deleted") return tab;
    changed = true;
    return { ...tab, disk: "deleted" as const, preview: false };
  });
  return changed ? { ...state, tabs } : state;
}

/**
 * Tab captions: the file name, plus the parent folder as a dim hint when
 * two open tabs share a name (VS Code's `index.ts  src/app`).
 */
export function tabCaptions(paths: readonly string[]): Map<string, { name: string; hint: string }> {
  const byName = new Map<string, number>();
  const split = paths.map((path) => {
    const slash = path.lastIndexOf("/");
    const name = slash === -1 ? path : path.slice(slash + 1);
    byName.set(name, (byName.get(name) ?? 0) + 1);
    return { path, name, dir: slash === -1 ? "" : path.slice(0, slash) };
  });
  return new Map(
    split.map(({ path, name, dir }) => [
      path,
      { name, hint: (byName.get(name) ?? 0) > 1 ? dir || "./" : "" }
    ])
  );
}
