/** The entries of a Chat tree project row's menu (Swift `ChatProjectMenuItems`). */

import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";

export interface ChatProjectMenuActions {
  /** Absent: the menu is the project home's own, which has its New chat button. */
  newChat?: (() => void) | undefined;
  newAutomation: () => void;
  /** Absent: the menu is the project home's own, which is where the settings are. */
  settings?: (() => void) | undefined;
  togglePin: () => void;
  /** Absent at the end of the project's group (pinned among pinned, the rest among the rest). */
  moveUp?: (() => void) | undefined;
  moveDown?: (() => void) | undefined;
  reveal: () => void;
  copyPath: () => void;
  /** Absent: the project cannot be archived (a design, the shared space). */
  archive?: (() => void) | undefined;
  /** Absent: the project cannot be deleted (the last one stays). */
  remove?: (() => void) | undefined;
}

export function chatProjectMenuEntries(
  project: { name: string; pinned?: boolean | undefined },
  actions: ChatProjectMenuActions
): MenuEntry[] {
  return [
    ...(actions.newChat
      ? [
          {
            kind: "item" as const,
            id: "new-chat",
            label: uiText("chatTree.newChatIn", { name: project.name }),
            icon: "plus",
            onSelect: actions.newChat
          }
        ]
      : []),
    {
      kind: "item",
      id: "new-automation",
      label: uiText("chatTree.newAutomationIn", { name: project.name }),
      icon: "lightning",
      onSelect: actions.newAutomation
    },
    ...(actions.settings
      ? [
          {
            kind: "item" as const,
            id: "settings",
            label: uiText("projects.card.settingsMenu"),
            icon: "sliders-horizontal",
            onSelect: actions.settings
          }
        ]
      : []),
    {
      kind: "item",
      id: "pin",
      label: uiText(project.pinned === true ? "chatTree.unpin" : "chatTree.pin"),
      icon: "push-pin",
      onSelect: actions.togglePin
    },
    ...(actions.moveUp
      ? [
          {
            kind: "item" as const,
            id: "move-up",
            label: uiText("chatTree.moveUp"),
            icon: "arrow-up",
            onSelect: actions.moveUp
          }
        ]
      : []),
    ...(actions.moveDown
      ? [
          {
            kind: "item" as const,
            id: "move-down",
            label: uiText("chatTree.moveDown"),
            icon: "arrow-down",
            onSelect: actions.moveDown
          }
        ]
      : []),
    {
      kind: "item",
      id: "reveal",
      label: uiText("shell.switcher.revealStorage"),
      icon: "folder",
      onSelect: actions.reveal
    },
    {
      kind: "item",
      id: "copy-path",
      label: uiText("shell.switcher.copyStoragePath"),
      icon: "copy",
      onSelect: actions.copyPath
    },
    ...(actions.archive || actions.remove ? [{ kind: "separator" as const, id: "sep" }] : []),
    ...(actions.archive
      ? [
          {
            kind: "item" as const,
            id: "archive",
            label: uiText("chatTree.archiveProject"),
            icon: "archive",
            onSelect: actions.archive
          }
        ]
      : []),
    ...(actions.remove
      ? [
          {
            kind: "item" as const,
            id: "delete",
            label: uiText("chatTree.deleteProject"),
            icon: "trash",
            destructive: true,
            onSelect: actions.remove
          }
        ]
      : [])
  ];
}
