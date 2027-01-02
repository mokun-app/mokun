/**
 * The editor header's "Editor actions" menu (Swift `WorkspaceEditorPanel.moreMenu`): save and
 * reload, the engine's commands, word wrap, where the file is shown, and Close all tabs. Pure —
 * the editor supplies state and callbacks.
 */

import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import type { EditorCommand } from "./editor-adapter.js";

export interface EditorActionsInput {
  /** The shown tab: absent leaves only Close all tabs. */
  active: { dirty: boolean; isText: boolean; loading: boolean } | null;
  wordWrap: boolean;
  /** Platform spelling of each chord, "" where the engine has none. */
  shortcuts: Readonly<Record<"save" | "find" | "gotoLine" | "toggleComment" | "addToChat", string>>;
  /** "Show in Explorer" / "Show in Files" … from the platform copy. */
  revealInOsLabel: string;
  save: () => void;
  reload: () => void;
  command: (command: EditorCommand) => void;
  toggleWordWrap: () => void;
  /** Names the selected lines in the message; absent without a selection. */
  addToChat: (() => void) | undefined;
  revealInExplorer: (() => void) | undefined;
  revealInOs: (() => void) | undefined;
  openExternal: (() => void) | undefined;
  closeAll: () => void;
}

export function editorActionsEntries(input: EditorActionsInput): MenuEntry[] {
  const { active } = input;
  const item = (
    id: string,
    label: string,
    onSelect: (() => void) | undefined,
    extra: { shortcut?: string; disabled?: boolean; icon?: string } = {}
  ): MenuEntry => ({
    kind: "item",
    id,
    label,
    onSelect: onSelect ?? (() => undefined),
    ...(extra.shortcut ? { shortcut: extra.shortcut } : {}),
    ...(extra.icon ? { icon: extra.icon } : {}),
    disabled: extra.disabled === true || onSelect === undefined
  });
  const closeAll = item("editor-close-all", uiText("editor.actions.closeAll"), input.closeAll);
  if (!active) return [closeAll];
  const text = active.isText;
  const run = (command: EditorCommand) => () => input.command(command);
  return [
    item("editor-save", uiText("editor.actions.save"), input.save, {
      shortcut: input.shortcuts.save,
      disabled: !active.dirty
    }),
    item("editor-reload", uiText("editor.actions.reload"), input.reload, {
      disabled: active.loading
    }),
    { kind: "separator", id: "editor-sep-commands" },
    item("editor-find", uiText("editor.actions.find"), run("find"), {
      shortcut: input.shortcuts.find,
      disabled: !text
    }),
    item("editor-find-replace", uiText("editor.actions.findReplace"), run("findReplace"), {
      disabled: !text
    }),
    item("editor-goto-line", uiText("editor.actions.gotoLine"), run("gotoLine"), {
      shortcut: input.shortcuts.gotoLine,
      disabled: !text
    }),
    item("editor-toggle-comment", uiText("editor.actions.toggleComment"), run("toggleComment"), {
      shortcut: input.shortcuts.toggleComment,
      disabled: !text
    }),
    item("editor-word-wrap", uiText("editor.actions.wordWrap"), input.toggleWordWrap, {
      ...(input.wordWrap ? { icon: "check" } : {})
    }),
    { kind: "separator", id: "editor-sep-reveal" },
    item("editor-add-to-chat", uiText("inspector.terminal.addToChat"), input.addToChat, {
      shortcut: input.shortcuts.addToChat,
      disabled: !text
    }),
    item("editor-reveal-explorer", uiText("editor.tabMenu.reveal"), input.revealInExplorer),
    item("editor-reveal-os", input.revealInOsLabel, input.revealInOs),
    item("editor-open-external", uiText("editor.placeholder.openExternal"), input.openExternal),
    { kind: "separator", id: "editor-sep-close" },
    closeAll
  ];
}
