/**
 * Slash-command palette floating above the composer card (the composer
 * positions it; the field never moves) — Swift `ComposerCommandPalette`: one
 * line per command, its `/name` and what it does, under the runtime's
 * headings. Presentational: filtering and keyboard navigation are owned by
 * the composer.
 */

import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import type { JSX } from "react";
import { useEffect, useRef } from "react";
import type { ComposerCommandView } from "../../domain/composer-commands.js";
import { groupComposerCommands } from "../../domain/composer-affordances.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  elevation,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { EDGE_FADE_WIDTH, useEdgeFade } from "../../ui/primitives/edge-fade.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SlashCommandMenuProps {
  mode: ThemeMode;
  items: ComposerCommandView[];
  activeIndex: number;
  onSelect: (command: ComposerCommandView) => void;
}

/** Tall enough for most palettes; longer ones scroll, as does a short room (`ComposerFloatingMenu`). */
const LIST_MAX_HEIGHT = "min(400px, 45vh)";

/** Lines the descriptions of short names up. @provenance design */
const NAME_COLUMN = 116;

/** `/id` for a command, `@handle` for an agent. */
function commandHandle(command: ComposerCommandView): string {
  return `${command.sigil ?? "/"}${command.id}`;
}

/** What to write after a command and what it does; an agent also has a title its handle does not show. */
function commandWords(command: ComposerCommandView): string {
  if (!command.sigil) {
    return [command.argumentHint, command.detail || command.label].filter(Boolean).join(" · ");
  }
  return [command.label, command.detail].filter(Boolean).join(" · ");
}

function CommandRow({
  mode,
  command,
  index,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  command: ComposerCommandView;
  index: number;
  selected: boolean;
  onSelect: (command: ComposerCommandView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-index={index}
      title={commandWords(command)}
      onMouseDown={(event) => {
        event.preventDefault();
        onSelect(command);
      }}
      className="cx-picker-row"
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 12,
        width: "100%",
        padding: "6px 10px",
        borderRadius: radii.tile,
        textAlign: "start",
        whiteSpace: "nowrap",
        background: selected ? withAlpha(palette.accent, 0.1) : "transparent"
      }}
    >
      <span
        style={{
          flex: "0 0 auto",
          minWidth: NAME_COLUMN,
          maxWidth: "50%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          fontFamily: fontStacks.mono,
          ...sizeStyle("bodySmall", "semibold"),
          color: palette.ink
        }}
      >
        {commandHandle(command)}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          ...sizeStyle("caption"),
          color: palette.inkMuted
        }}
      >
        {commandWords(command)}
      </span>
    </button>
  );
}

export function SlashCommandMenu({
  mode,
  items,
  activeIndex,
  onSelect
}: SlashCommandMenuProps): JSX.Element {
  const palette = paletteFor(mode);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView?.({
      block: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth"
    });
  }, [activeIndex]);

  const fade = useEdgeFade(listRef, "y");

  const groups = groupComposerCommands(items);

  return (
    <div
      className="cx-pop-in"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 10,
        minHeight: 0,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.95)}`,
        boxShadow: elevation("popover"),
        fontFamily: fontStacks.chrome
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: palette.accent, display: "inline-flex" }}>
          <PhosphorGlyph id="command" size={iconSizes.inline} />
        </span>
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkSecondary }}>
          {uiText("chat.slash.title")}
        </span>
        <span style={{ flex: 1 }} />
        <span
          style={{ fontFamily: fontStacks.mono, ...sizeStyle("badge"), color: palette.inkMuted }}
        >
          ↑↓ ↵
        </span>
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={uiText("chat.slash.list")}
        style={{
          maxHeight: LIST_MAX_HEIGHT,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "2px 0",
          // The row the arrow keys reach stands clear of the fade.
          scrollPaddingBlock: EDGE_FADE_WIDTH,
          ...fade
        }}
      >
        {items.length === 0 ? (
          <span role="status" style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
            {uiText("chat.slash.none")}
          </span>
        ) : null}
        {groups.map((group) => (
          <div key={group.title ?? ""} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {group.title ? <Eyebrow mode={mode}>{group.title}</Eyebrow> : null}
            {group.items.map((command) => {
              const index = items.indexOf(command);
              return (
                <CommandRow
                  key={command.id}
                  mode={mode}
                  command={command}
                  index={index}
                  selected={index === activeIndex}
                  onSelect={onSelect}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
