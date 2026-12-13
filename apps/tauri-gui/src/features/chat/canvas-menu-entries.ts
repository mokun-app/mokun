/**
 * The Canvas header's "…" menu: the rows of the buttons that folded away at
 * this width, then what the `canvas.page` bar of `contracts/ui-actions.json`
 * lists as overflow, in its order — the file's rows (What changed ⇄ Show the
 * file, Present), Compare with the running app, the page's review group (Improve, Undo / Redo, History) and
 * Reload.
 */

import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { barOverflow, type BarEntryId } from "../../ui/actions/ui-bars.js";

export interface CanvasMenuInput {
  /** The rows of the buttons that folded into "…" (`foldedRows`), in bar order; they head the menu. */
  folded?: readonly MenuEntry[] | undefined;
  /** What changed ⇄ Show the file; absent without a change reader. */
  changes?: { showing: boolean; onToggle: () => void } | undefined;
  /** Present full screen; absent while the page cannot be presented. */
  present?: (() => void) | undefined;
  /** Compare with the running app; absent unless the page is a code mockup. */
  compare?: (() => void) | undefined;
  /** Improve, Undo / Redo and History of the shown page (`canvasReviewEntries`). */
  review?: readonly MenuEntry[] | undefined;
  reload?: (() => void) | undefined;
}

/** The two rows about the file itself share a group; every other row of the bar's overflow stands alone. */
const FILE_ROWS: readonly BarEntryId[] = ["changes", "design.present"];

export function canvasMenuEntries(input: CanvasMenuInput): MenuEntry[] {
  const rows: Partial<Record<BarEntryId, MenuEntry[]>> = {
    changes: input.changes
      ? [
          {
            kind: "item",
            id: "changes",
            label: input.changes.showing
              ? uiText("chat.canvas.showFile")
              : uiText("chat.canvas.whatChanged"),
            icon: "clock-counter-clockwise",
            onSelect: input.changes.onToggle
          }
        ]
      : [],
    "design.present": input.present
      ? [
          {
            kind: "item",
            id: "present",
            label: uiAction("design.present").label,
            icon: uiAction("design.present").glyph,
            onSelect: input.present
          }
        ]
      : [],
    "design.compareWithApp": input.compare
      ? [
          {
            kind: "item",
            id: "compare",
            label: uiAction("design.compareWithApp").label,
            icon: uiAction("design.compareWithApp").glyph,
            onSelect: input.compare
          }
        ]
      : [],
    review: [...(input.review ?? [])],
    "page.reload": input.reload
      ? [
          {
            kind: "item",
            id: "reload",
            label: uiAction("page.reload").label,
            icon: uiAction("page.reload").glyph,
            onSelect: input.reload
          }
        ]
      : []
  };
  const offered = (Object.keys(rows) as BarEntryId[]).filter((id) => (rows[id]?.length ?? 0) > 0);
  const groups: MenuEntry[][] = [[...(input.folded ?? [])]];
  let previous: BarEntryId | null = null;
  for (const id of barOverflow("canvas.page", offered)) {
    const own = rows[id] ?? [];
    if (own.length === 0) continue;
    const joins = previous !== null && FILE_ROWS.includes(previous) && FILE_ROWS.includes(id);
    if (joins) groups[groups.length - 1]!.push(...own);
    else groups.push([...own]);
    previous = id;
  }
  return groups
    .filter((group) => group.length > 0)
    .flatMap((group, index) =>
      index === 0 ? group : [{ kind: "separator" as const, id: `group-${index}` }, ...group]
    );
}
