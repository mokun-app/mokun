/**
 * A toolbar button that opens a menu of entries under it (the Canvas header's
 * Device and Export). The Design preview bar opens its menus the same way;
 * the entries come from `features/design/design-preview-menus.ts`, so the
 * wording and the rows are written once. A follow-up step (a recording's
 * length) opens where the first menu was.
 */

import { useRef, useState, type JSX } from "react";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export interface CanvasMenuButtonProps {
  mode: ThemeMode;
  /** Accessible name and tooltip; `disabledReason` replaces it while the button waits. */
  label: string;
  menuLabel: string;
  glyph: string;
  entries: MenuEntry[];
  /** Why the button waits (a page is being written); disables it. */
  disabledReason?: string | null | undefined;
  /** The second step of a choice, opened at the first menu's place. */
  followUp?: { label: string; entries: MenuEntry[]; onClose: () => void } | null | undefined;
}

export function CanvasMenuButton(props: CanvasMenuButtonProps): JSX.Element {
  const { mode, entries, followUp } = props;
  const anchorRef = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // The first menu's place, kept for the follow-up that opens after it closed.
  const place = useRef<{ x: number; y: number } | null>(null);
  return (
    <>
      <ToolbarButton
        mode={mode}
        label={props.disabledReason ?? props.label}
        glyph={props.glyph}
        menu
        disabled={Boolean(props.disabledReason)}
        aria-expanded={at !== null}
        onClick={(event) => {
          if (at) {
            setAt(null);
            return;
          }
          anchorRef.current = event.currentTarget;
          const box = event.currentTarget.getBoundingClientRect();
          place.current = { x: box.left, y: box.bottom + 4 };
          setAt(place.current);
        }}
      />
      {at && entries.length > 0 ? (
        <ContextMenu
          mode={mode}
          label={props.menuLabel}
          x={at.x}
          y={at.y}
          entries={entries.map((entry) =>
            entry.kind === "item"
              ? {
                  ...entry,
                  onSelect: () => {
                    setAt(null);
                    entry.onSelect();
                  }
                }
              : entry
          )}
          anchorRef={anchorRef}
          initialFocus="first"
          onClose={() => setAt(null)}
        />
      ) : null}
      {followUp && place.current ? (
        <ContextMenu
          mode={mode}
          label={followUp.label}
          x={place.current.x}
          y={place.current.y}
          entries={followUp.entries}
          anchorRef={anchorRef}
          initialFocus="first"
          onClose={followUp.onClose}
        />
      ) : null}
    </>
  );
}
