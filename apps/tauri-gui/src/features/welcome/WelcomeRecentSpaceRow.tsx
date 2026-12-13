import type { JSX, MouseEvent } from "react";
import { useState } from "react";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  paletteFor,
  radii,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { recentKindPresentation, type WelcomeRecentKind } from "./welcome-recents.js";
import { uiText } from "../../i18n/ui-text.js";
import { formatLocale } from "../../domain/ui-locale.js";

export interface WelcomeRecentSpace {
  id: string;
  name: string;
  path: string;
  lastOpened: number;
  /** Instruction file chip (AGENTS.md / …) when native listing found one. */
  instructionFile?: string;
  /** A code folder (default), or a chat / design project from the chat project index. */
  kind?: WelcomeRecentKind;
  /** Chat / design rows: the project's id in the index. */
  projectId?: string;
  /** Chat / design rows: the project folder (the Chat tab serves it by root). */
  projectRoot?: string;
}

const UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 86_400],
  ["month", 30 * 86_400],
  ["week", 7 * 86_400],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60]
];

/**
 * Swift `Text(date, format: .relative(presentation: .named, unitsStyle:
 * .abbreviated))`: the largest whole unit, named where the locale has a word
 * for it ("yesterday", "2 days ago", "now").
 */
export function relativeOpened(
  timestamp: number,
  now = Date.now(),
  locale: string = formatLocale
): string {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
  }
  return format.format(0, "second");
}

export function WelcomeRecentSpaceRow({
  mode,
  space,
  disabled = false,
  onOpen,
  onRemove
}: {
  mode: ThemeMode;
  space: WelcomeRecentSpace;
  disabled?: boolean;
  onOpen: () => void;
  onRemove: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const kind = space.kind ?? "folder";
  const presentation = recentKindPresentation(kind);
  // Swift `RecentRemoveMenu`: only folders can leave the list; projects live in the index.
  const removable = kind === "folder";

  const openMenu = (event: MouseEvent): void => {
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY });
  };

  return (
    <div
      style={{ position: "relative", minWidth: 0 }}
      {...(removable ? { onContextMenu: openMenu } : {})}
    >
      <button
        type="button"
        aria-label={
          presentation.label
            ? uiText("welcome.recentRow.openKind", { name: space.name, kind: presentation.label })
            : uiText("welcome.recentRow.open", { name: space.name })
        }
        disabled={disabled}
        onClick={onOpen}
        className="cx-hover-row"
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 12px",
          border: 0,
          borderRadius: radii.control,
          color: palette.ink,
          textAlign: "start",
          minWidth: 0
        }}
      >
        <IconTile mode={mode} glyph={presentation.glyph} size={controlSizes.regularIcon} />
        <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <span
              style={{
                ...sizeStyle("body", "semibold"),
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {space.name}
            </span>
            {space.instructionFile ? (
              <span
                style={{
                  flexShrink: 0,
                  ...sizeStyle("badge", "semibold"),
                  color: palette.inkMuted,
                  padding: "0 6px",
                  borderRadius: radii.pill,
                  background: palette.panelMuted
                }}
              >
                {space.instructionFile}
              </span>
            ) : null}
          </span>
          <span
            style={{
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {presentation.label ?? space.path}
          </span>
        </span>
        <span
          style={{
            flexShrink: 0,
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            whiteSpace: "nowrap"
          }}
        >
          {relativeOpened(space.lastOpened)}
        </span>
      </button>
      {menu && removable ? (
        <ContextMenu
          mode={mode}
          label={uiText("welcome.recentRow.actions", { name: space.name })}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            {
              kind: "item",
              id: "remove",
              label: uiText("welcome.recentRow.remove"),
              icon: "trash",
              destructive: true,
              onSelect: onRemove
            }
          ]}
        />
      ) : null}
    </div>
  );
}
