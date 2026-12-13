/**
 * The Design tab's window-level chords (Mac `DesignProjectPage`): Cmd/Ctrl+[
 * leaves the open design for all designs. The composer's and the setup form's
 * Cmd/Ctrl+Return live with their own fields.
 */

import { useEffect } from "react";

/** True for the chord Cmd/Ctrl+[ (not AltGr, which types a bracket on some layouts). */
export function isBackChord(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return event.key === "[" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
}

export function useDesignBackShortcut(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !isBackChord(event)) return;
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, onBack]);
}
