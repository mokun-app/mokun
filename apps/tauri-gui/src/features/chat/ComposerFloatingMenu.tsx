/**
 * The slash palette or the `#file` menu, floating above the composer card:
 * absolutely placed on the card's top edge so the field never moves while
 * typing a trigger. Keys stay with the editor (`use-composer-draft.ts`).
 * Its height is the room between the card's top edge and the top of the chat
 * column (`data-menu-bound`), so a short column scrolls the list instead of
 * clipping the menu.
 */

import { useLayoutEffect, useRef, useState } from "react";
import { layers } from "../../ui/theme/tokens.js";
import type { JSX } from "react";
import type { ComposerCommandView } from "../../domain/composer-commands.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { FileMentionMenu } from "./FileMentionMenu.js";
import { SlashCommandMenu } from "./SlashCommandMenu.js";
import type { FileMentionState } from "./use-file-mention.js";

/**
 * Gap between the card's top edge and the menu, and between the menu and the column's top.
 * @provenance design
 */
const MENU_GAP = 8;

/** Pixels free above `anchor` inside the nearest `[data-menu-bound]` (or the window); `null` until measured. */
function useRoomAbove(anchor: { current: HTMLElement | null }, active: boolean): number | null {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const card = anchor.current?.parentElement;
    if (!active || !card) return;
    const bound = card.closest<HTMLElement>("[data-menu-bound]");
    const measure = (): void => {
      const cardRect = card.getBoundingClientRect();
      if (cardRect.height === 0) return;
      const top = bound?.getBoundingClientRect().top ?? 0;
      setRoom(Math.max(0, cardRect.top - top - 2 * MENU_GAP));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    if (bound) observer.observe(bound);
    return () => observer.disconnect();
  }, [anchor, active]);
  return room;
}

export function ComposerFloatingMenu({
  mode,
  slash,
  mention
}: {
  mode: ThemeMode;
  slash: {
    open: boolean;
    items: ComposerCommandView[];
    active: number;
    select: (command: ComposerCommandView) => void;
  };
  mention: FileMentionState;
}): JSX.Element | null {
  const anchor = useRef<HTMLDivElement | null>(null);
  const open = slash.open || mention.open;
  const room = useRoomAbove(anchor, open);
  if (!open) return null;
  return (
    <div
      ref={anchor}
      style={{
        position: "absolute",
        insetInline: 12,
        bottom: `calc(100% + ${MENU_GAP}px)`,
        zIndex: layers.popover,
        maxWidth: 400,
        display: "flex",
        flexDirection: "column",
        ...(room === null ? {} : { maxHeight: room })
      }}
    >
      {slash.open ? (
        <SlashCommandMenu
          mode={mode}
          items={slash.items}
          activeIndex={slash.active}
          onSelect={slash.select}
        />
      ) : (
        <FileMentionMenu
          mode={mode}
          query={mention.query}
          hits={mention.hits}
          activeIndex={mention.activeIndex}
          onSelect={mention.accept}
        />
      )}
    </div>
  );
}
