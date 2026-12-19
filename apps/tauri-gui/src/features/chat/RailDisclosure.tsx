/**
 * What every rail line shares on its left: the disclosure gutter (a fixed cell left of the glyph
 * that holds the chevron on rows that open and stays empty on rows that do not, so glyphs align),
 * and the group's "open everything" switch that rows with a body follow until the reader decides
 * a row for themselves.
 */

import type { JSX } from "react";
import { createContext, useContext, useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, opacity, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { turnActivityMetrics } from "./chat-gutter.js";

/**
 * The group's ⌥-click: every row with a body is open. A flip of the switch resets what rows chose
 * for themselves; a row that was never decided follows it.
 */
const RailOpenAllContext = createContext(false);
export const RailOpenAllProvider = RailOpenAllContext.Provider;

/** One row's open state: its own toggle, until the group's open-all switch flips. */
export function useRailOpen(): { open: boolean; toggle: () => void } {
  const all = useContext(RailOpenAllContext);
  const [own, setOwn] = useState<{ all: boolean; open: boolean } | null>(null);
  const open = own !== null && own.all === all ? own.open : all;
  return { open, toggle: () => setOwn({ all, open: !open }) };
}

/** The open state of several chips of one beat: each its own toggle, until the group's open-all switch flips. */
export function useRailOpenSet(): {
  isOpen: (key: string) => boolean;
  toggle: (key: string) => void;
} {
  const all = useContext(RailOpenAllContext);
  const [own, setOwn] = useState<{ all: boolean; open: ReadonlyMap<string, boolean> }>({
    all,
    open: new Map()
  });
  const current = own.all === all ? own.open : new Map<string, boolean>();
  const isOpen = (key: string): boolean => current.get(key) ?? all;
  return {
    isOpen,
    toggle: (key) => setOwn({ all, open: new Map(current).set(key, !isOpen(key)) })
  };
}

export function RailGutter({
  mode,
  expandable,
  open
}: {
  mode: ThemeMode;
  expandable: boolean;
  open: boolean;
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-role="rail-gutter"
      style={{
        width: turnActivityMetrics.disclosureWidth,
        height: turnActivityMetrics.rowMinHeight,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      {expandable ? (
        <span
          data-role="rail-chevron"
          className="cx-rail-chev"
          style={
            {
              "--cx-chev-rest": opacity.faint,
              display: "inline-flex",
              color: paletteFor(mode).railInk,
              transform: open ? "rotate(90deg)" : "none"
            } as React.CSSProperties
          }
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
        </span>
      ) : null}
    </span>
  );
}
