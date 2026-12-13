/**
 * Undo and Redo as menu entries of the Canvas's More menu (`app/use-design-page-history.ts`): both disabled while
 * the history offers nothing, both showing the chord the platform binds.
 */

import type { DesignPageHistory } from "../../app/use-design-page-history.js";
import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";

type HistoryEntries = Pick<DesignPageHistory, "undo" | "redo" | "run" | "shortcuts">;

/** The two entries, undo first; the caller separates them from the menu's other groups. */
export function historyMenuEntries(history: HistoryEntries): MenuEntry[] {
  return [
    {
      kind: "item",
      id: "history-undo",
      label: uiText("designRefine.history.undo"),
      icon: "arrow-counter-clockwise",
      shortcut: history.shortcuts.undo,
      disabled: history.undo === null,
      onSelect: () => history.run("undo")
    },
    {
      kind: "item",
      id: "history-redo",
      label: uiText("designRefine.history.redo"),
      icon: "arrow-clockwise",
      shortcut: history.shortcuts.redo,
      disabled: history.redo === null,
      onSelect: () => history.run("redo")
    }
  ];
}

/** `entries` led by the history group (a separator between), or the entries alone without a history. */
export function withHistoryEntries(
  entries: MenuEntry[],
  history: HistoryEntries | null | undefined
): MenuEntry[] {
  if (!history) return entries;
  const group = historyMenuEntries(history);
  return entries.length > 0
    ? [...group, { kind: "separator", id: "history-separator" }, ...entries]
    : group;
}
