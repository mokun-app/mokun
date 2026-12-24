/**
 * Explorer context menu — Swift `ExplorerActions.workspaceContextMenu` in its order: create
 * (inline row), open, open externally, reveal (label from the capability
 * plane), "Open in Canvas" / "Open in Design" on an HTML page of the code workspace, mention in
 * chat, copy absolute / relative path, rename (inline), duplicate and delete (confirmed,
 * undoable). The root target (`path: ""`) is the tree
 * background. Native open/reveal go through Rust `open_project_file` /
 * `open_managed_path`, which re-validate containment — the absolute path built here is display data,
 * not authority. File operations run through the runtime's
 * `workspaceFileOperation`, never the client.
 */

import { artifactKindOf } from "../../domain/artifact-kind.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { trimTrailing } from "../../domain/char-trim.js";

/** A PowerPoint file Open in Design turns into a deck (`.potx` templates stay files). */
const POWERPOINT_FILE = /\.pptx$/i;

export interface ExplorerMenuTarget {
  path: string;
  isDirectory: boolean;
}

export interface ExplorerMenuActions {
  /** Opens a workspace-relative file in the editor. */
  open?: ((relativePath: string) => void) | undefined;
  /** Pins an HTML page of the code workspace in the Canvas (by absolute path); offered on `.html` files only. */
  openInCanvas?: ((absolutePath: string) => void) | undefined;
  /** Starts a design seeded with a workspace-relative HTML page; offered on `.html` files only. */
  openInDesign?: ((relativePath: string) => void) | undefined;
  /** Opens an absolute path with the OS default app. */
  openExternal?: ((absolutePath: string) => void) | undefined;
  /** `open` already hands the file to the OS app (working folder): no second entry for it. */
  openIsExternal?: boolean | undefined;
  /** The chat's working folder: Swift `workingFolderContextMenu`'s shorter menu and order. */
  workingFolder?: boolean | undefined;
  /** A read-only folder: the create / rename / duplicate / delete entries are left out, not disabled. */
  readOnly?: boolean | undefined;
  /** Reveals an absolute path in the OS file manager. */
  reveal?: ((absolutePath: string) => void) | undefined;
  /** Writes text to the clipboard. */
  copy: (text: string) => void;
  /** Writes `@<relative path> ` into the chat composer. */
  mention?: ((relativePath: string) => void) | undefined;
  /** Starts the inline New File row inside a workspace-relative folder. */
  newFile?: ((dir: string) => void) | undefined;
  /** Starts the inline New Folder row inside a workspace-relative folder. */
  newFolder?: ((dir: string) => void) | undefined;
  /** Starts inline rename of a workspace-relative path. */
  rename?: ((relativePath: string) => void) | undefined;
  duplicate?: ((relativePath: string) => void) | undefined;
  /** Asks for delete confirmation. */
  delete?: ((relativePath: string) => void) | undefined;
}

/**
 * Swift `WorkspaceFileTreeBuilder.absolutePath`: the workspace root joined
 * with a `/`-separated relative path, in the root's own separator style so a
 * Windows root (`C:\repo`) yields `C:\repo\src\a.ts`.
 */
export function explorerAbsolutePath(workspaceRoot: string, relativePath: string): string {
  const windows = /^[A-Za-z]:\\/.test(workspaceRoot) || workspaceRoot.startsWith("\\\\");
  const separator = windows ? "\\" : "/";
  const root = trimTrailing(workspaceRoot, "\\/");
  const rel = relativePath
    .replace(/^[\\/]+/, "")
    .split(/[\\/]/)
    .join(separator);
  return rel.length === 0 ? root : `${root}${separator}${rel}`;
}

function item(
  id: string,
  label: string,
  action: (() => void) | undefined,
  extra: Partial<Extract<MenuEntry, { kind: "item" }>> = {}
): MenuEntry {
  return {
    kind: "item",
    id: `explorer-${id}`,
    label,
    disabled: !action,
    onSelect: () => action?.(),
    ...extra
  };
}

function separator(id: string): MenuEntry {
  return { kind: "separator", id: `explorer-sep-${id}` };
}

/** Swift `workingFolderContextMenu`: Open, Reveal, Copy path, then — with write access — create and change. */
function workingFolderEntries(
  target: ExplorerMenuTarget,
  absolute: string,
  createDir: string,
  revealLabel: string,
  actions: ExplorerMenuActions
): MenuEntry[] {
  const { path } = target;
  const bind = <T>(action: ((value: T) => void) | undefined, value: T): (() => void) | undefined =>
    action ? () => action(value) : undefined;
  const entries: MenuEntry[] = [];
  if (!target.isDirectory) {
    entries.push(item("open", uiText("inspector.menu.open"), bind(actions.open, path)));
  }
  entries.push(
    item("reveal", revealLabel, bind(actions.reveal, absolute)),
    item("copy-path", uiText("inspector.menu.copyPath"), () => actions.copy(absolute))
  );
  if (path.length === 0) return entries;
  entries.push(
    item("copy-relative-path", uiText("inspector.menu.copyRelativePath"), () => actions.copy(path))
  );
  if (actions.readOnly === true) return entries;
  entries.push(
    separator("create"),
    item("new-file", uiText("inspector.explorer.newFile"), bind(actions.newFile, createDir)),
    item("new-folder", uiText("inspector.explorer.newFolder"), bind(actions.newFolder, createDir)),
    separator("change"),
    item("rename", uiText("inspector.menu.rename"), bind(actions.rename, path), { shortcut: "F2" }),
    item("duplicate", uiText("inspector.menu.duplicate"), bind(actions.duplicate, path)),
    item("delete", uiText("inspector.menu.delete"), bind(actions.delete, path), {
      destructive: true
    })
  );
  return entries;
}

export function explorerContextMenuEntries(
  target: ExplorerMenuTarget,
  workspaceRoot: string,
  revealLabel: string,
  actions: ExplorerMenuActions
): MenuEntry[] {
  const { path } = target;
  const absolute = explorerAbsolutePath(workspaceRoot, path);
  const isRoot = path.length === 0;
  const createDir = target.isDirectory ? path : path.slice(0, Math.max(0, path.lastIndexOf("/")));
  const bind = <T>(action: ((value: T) => void) | undefined, value: T): (() => void) | undefined =>
    action ? () => action(value) : undefined;
  const readOnly = actions.readOnly === true;
  if (actions.workingFolder === true) {
    return workingFolderEntries(target, absolute, createDir, revealLabel, actions);
  }
  const entries: MenuEntry[] = [];
  if (!readOnly) {
    entries.push(
      item("new-file", uiText("inspector.explorer.newFile"), bind(actions.newFile, createDir)),
      item(
        "new-folder",
        uiText("inspector.explorer.newFolder"),
        bind(actions.newFolder, createDir)
      ),
      separator("create")
    );
  }
  if (!target.isDirectory) {
    entries.push(item("open", uiText("inspector.menu.open"), bind(actions.open, path)));
    if (actions.openIsExternal !== true) {
      entries.push(
        item(
          "open-external",
          uiText("inspector.menu.openExternal"),
          bind(actions.openExternal, absolute)
        )
      );
    }
  }
  entries.push(item("reveal", revealLabel, bind(actions.reveal, absolute)));
  if (!target.isDirectory) {
    const html = artifactKindOf(path) === "html";
    if (actions.openInCanvas && html) {
      entries.push(
        item(
          "open-in-canvas",
          uiText("inspector.detail.openInCanvas"),
          bind(actions.openInCanvas, absolute)
        )
      );
    }
    if (actions.openInDesign && (html || POWERPOINT_FILE.test(path))) {
      entries.push(
        item("open-in-design", uiAction("design.open").label, bind(actions.openInDesign, path))
      );
    }
  }
  if (actions.mention && !isRoot) {
    entries.push(item("mention", uiText("inspector.menu.mention"), bind(actions.mention, path)));
  }
  entries.push(
    separator("reveal"),
    item("copy-path", uiText("inspector.menu.copyPath"), () => actions.copy(absolute))
  );
  if (isRoot) return entries;
  entries.push(
    item("copy-relative-path", uiText("inspector.menu.copyRelativePath"), () => actions.copy(path))
  );
  if (readOnly) return entries;
  entries.push(
    separator("copy"),
    item("rename", uiText("inspector.menu.rename"), bind(actions.rename, path), { shortcut: "F2" }),
    item("duplicate", uiText("inspector.menu.duplicate"), bind(actions.duplicate, path)),
    item("delete", uiText("inspector.menu.delete"), bind(actions.delete, path), {
      destructive: true
    })
  );
  return entries;
}

/** Shift+F10 and the ContextMenu key open the menu from the keyboard. */
export function isContextMenuKey(event: { key: string; shiftKey: boolean }): boolean {
  return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}
