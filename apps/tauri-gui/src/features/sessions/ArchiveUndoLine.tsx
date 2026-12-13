/**
 * The in-place "“<title>” archived · Undo" line (also "Moved to <project> · Undo") under the list's top rows
 * (undo over confirm); it clears itself after `ARCHIVE_UNDO_MS`.
 */

import type { JSX } from "react";
import { useEffect } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/** How long the Undo line stays after an archive. @provenance design */
export const ARCHIVE_UNDO_MS = 6000;

export interface ArchiveUndo {
  id: string;
  /** The chat's title as the row showed it. */
  title: string;
  /** The line's words when it is not "“<title>” archived" (a chat moved to a project). */
  message?: string | undefined;
  /** What Undo does when it is not "restore from the archive". */
  run?: (() => void) | undefined;
}

export function ArchiveUndoLine({
  mode,
  undo,
  onUndo,
  onExpire
}: {
  mode: ThemeMode;
  undo: ArchiveUndo;
  onUndo: () => void;
  onExpire: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  useEffect(() => {
    const timer = setTimeout(onExpire, ARCHIVE_UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo, onExpire]);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        margin: "0 16px 8px",
        ...sizeStyle("caption", "medium"),
        color: palette.inkSecondary
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {undo.message ?? uiText("sessions.archive.archivedTitleToast", { title: undo.title })}
      </span>
      <button
        type="button"
        onClick={onUndo}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          flexShrink: 0,
          color: palette.accent,
          ...sizeStyle("caption", "semibold")
        }}
      >
        <PhosphorGlyph id="arrow-u-up-left" size={iconSizes.caption} />
        {uiText("sessions.archive.undo")}
      </button>
    </div>
  );
}
