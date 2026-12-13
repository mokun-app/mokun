/**
 * Slash-command palette floating above the composer card (the composer
 * positions it; the field never moves) — Swift `ComposerCommandPalette`: "Commands … ↑↓ ↵" header (the ⌘ is the command glyph, not the Cmd key), uppercase
 * category sections (Skill · Create · Analyze · Code · Other), 24pt icon
 * tiles, mono `/id` + label, muted detail; the selected row gets an accent
 * 0.10 wash and a solid accent tile. Presentational: filtering and keyboard
 * navigation are owned by the composer.
 */

import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import type { JSX } from "react";
import { useEffect, useRef } from "react";
import type { ComposerCommandView } from "../../domain/composer-commands.js";
import { composerCommandGlyph, groupComposerCommands } from "../../domain/composer-affordances.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  elevation,
  iconSizes,
  lineHeights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SlashCommandMenuProps {
  mode: ThemeMode;
  items: ComposerCommandView[];
  activeIndex: number;
  onSelect: (command: ComposerCommandView) => void;
}

/** Tall enough for most palettes; longer ones scroll, as does a short room (`ComposerFloatingMenu`). */
const LIST_MAX_HEIGHT = "min(360px, 45vh)";

/** `/id` for a command, `@handle` for an agent. */
function commandHandle(command: ComposerCommandView): string {
  return `${command.sigil ?? "/"}${command.id}`;
}

export function SlashCommandMenu({
  mode,
  items,
  activeIndex,
  onSelect
}: SlashCommandMenuProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView?.({
      block: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth"
    });
  }, [activeIndex]);

  if (items.length === 0) return null;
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
          padding: "2px 0"
        }}
      >
        {groups.map((group) => (
          <div key={group.title} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Eyebrow mode={mode}>{group.title}</Eyebrow>
            {group.items.map((command) => {
              const index = items.indexOf(command);
              const selected = index === activeIndex;
              return (
                <button
                  key={command.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-index={index}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onSelect(command);
                  }}
                  className="cx-picker-row"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: radii.tile,
                    textAlign: "start",
                    background: selected ? withAlpha(palette.accent, 0.1) : "transparent"
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: radii.toolbarButton,
                      flexShrink: 0,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: selected ? palette.onAccent : palette.accent,
                      background: selected ? palette.accentFill : withAlpha(palette.accent, 0.1)
                    }}
                  >
                    <PhosphorGlyph id={composerCommandGlyph(command)} size={iconSizes.control} />
                  </span>
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span
                      style={{
                        display: "flex",
                        alignItems: "baseline",
                        gap: 6,
                        ...sizeStyle("bodySmall", "semibold"),
                        color: palette.ink
                      }}
                    >
                      <span style={{ fontFamily: fontStacks.mono }}>{commandHandle(command)}</span>
                      <span>{command.label}</span>
                    </span>
                    {command.detail ? (
                      <span
                        style={{
                          ...sizeStyle("caption"),
                          lineHeight: lineHeights.badge,
                          color: palette.inkMuted,
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical"
                        }}
                      >
                        {command.detail}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
