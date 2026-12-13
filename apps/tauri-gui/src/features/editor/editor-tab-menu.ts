/**
 * Editor tab context menu (VS Code tab menu subset): Close, Close Others,
 * Close to the Right, Close Saved, Close All, Keep open (preview tabs), Copy Path,
 * Copy Relative Path, Reveal in the explorer view and in the OS file manager. Pure — the tab bar supplies state and callbacks.
 */

import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { closeTargets, type CloseScope, type TabsState } from "./editor-tabs.js";

export interface TabMenuActions {
  close: (scope: CloseScope, path: string) => void;
  /** Writes text to the clipboard. */
  copy: (text: string) => void;
  /** Absolute path for Copy Path (null when the workspace root is unknown). */
  absolutePath: (relativePath: string) => string | null;
  revealInExplorer?: ((relativePath: string) => void) | undefined;
  /** Turns a preview tab into a kept one. */
  pin?: ((relativePath: string) => void) | undefined;
  /** Shows the file in the OS file manager, named by `revealInOsLabel`. */
  revealInOs?: ((relativePath: string) => void) | undefined;
  revealInOsLabel?: string | undefined;
}

export function editorTabMenuEntries(
  state: TabsState,
  path: string,
  closeShortcut: string,
  actions: TabMenuActions
): MenuEntry[] {
  const scope = (id: CloseScope, label: string, shortcut?: string): MenuEntry => ({
    kind: "item",
    id: `tab-close-${id}`,
    label,
    disabled: closeTargets(state, path, id).length === 0,
    onSelect: () => actions.close(id, path),
    ...(shortcut ? { shortcut } : {})
  });
  const absolute = actions.absolutePath(path);
  const { revealInExplorer, revealInOs } = actions;
  const preview = state.tabs.find((tab) => tab.path === path)?.preview === true;
  const keepOpen: MenuEntry[] =
    preview && actions.pin
      ? [
          {
            kind: "item",
            id: "tab-keep-open",
            label: uiText("editor.tabMenu.keepOpen"),
            onSelect: () => actions.pin?.(path)
          }
        ]
      : [];
  return [
    scope("self", uiText("editor.tabMenu.close"), closeShortcut),
    scope("others", uiText("editor.tabMenu.closeOthers")),
    scope("right", uiText("editor.tabMenu.closeRight")),
    scope("saved", uiText("editor.tabMenu.closeSaved")),
    scope("all", uiText("editor.tabMenu.closeAll")),
    { kind: "separator", id: "tab-sep-copy" },
    ...keepOpen,
    {
      kind: "item",
      id: "tab-copy-path",
      label: uiText("editor.tabMenu.copyPath"),
      disabled: absolute === null,
      onSelect: () => {
        if (absolute !== null) actions.copy(absolute);
      }
    },
    {
      kind: "item",
      id: "tab-copy-relative-path",
      label: uiText("editor.tabMenu.copyRelativePath"),
      onSelect: () => actions.copy(path)
    },
    { kind: "separator", id: "tab-sep-reveal" },
    {
      kind: "item",
      id: "tab-reveal-explorer",
      label: uiText("editor.tabMenu.reveal"),
      disabled: !revealInExplorer,
      onSelect: () => revealInExplorer?.(path)
    },
    ...(revealInOs && actions.revealInOsLabel
      ? [
          {
            kind: "item" as const,
            id: "tab-reveal-os",
            label: actions.revealInOsLabel,
            onSelect: () => revealInOs(path)
          }
        ]
      : [])
  ];
}
