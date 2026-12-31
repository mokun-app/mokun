/** The kinds a trigger can be: the tiles left in the trigger sheet, in groups, one choice. */

import type { JSX, KeyboardEvent } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { TriggerSheetKind } from "./agent-trigger-form.js";

export interface Tile {
  id: "mention" | TriggerSheetKind;
  group: "start" | "time" | "event";
  title: string;
  caption: string;
}

export function tiles(codeInFront: boolean): Tile[] {
  return [
    {
      id: "mention",
      group: "start",
      title: uiText("agents.trigger.tileMention"),
      caption: uiText("agents.trigger.tileMentionCaption")
    },
    {
      id: "schedule",
      group: "time",
      title: uiText("agents.trigger.kindSchedule"),
      caption: uiText("agents.trigger.tileScheduleCaption")
    },
    {
      id: "once",
      group: "time",
      title: uiText("agents.trigger.kindOnce"),
      caption: uiText("agents.trigger.tileOnceCaption")
    },
    {
      id: "cron",
      group: "time",
      title: uiText("agents.trigger.kindCron"),
      caption: uiText("agents.trigger.tileCronCaption")
    },
    {
      id: "folder",
      group: "event",
      title: uiText("agents.trigger.tileFolder"),
      caption: uiText("agents.trigger.tileFolderCaption")
    },
    ...(codeInFront
      ? [
          {
            id: "pull_request" as const,
            group: "event" as const,
            title: uiText("agents.trigger.tilePullRequest"),
            caption: uiText("agents.trigger.tilePullRequestCaption")
          }
        ]
      : [])
  ];
}

function groupLabel(group: Tile["group"]): string {
  return uiText(`agents.trigger.group.${group}`);
}

/** Arrow keys, Home and End move the choice (and the focus) among the choosable tiles. */
function moveChoice(
  event: KeyboardEvent<HTMLDivElement>,
  choosable: readonly Tile[],
  selected: TriggerSheetKind,
  onSelect: (kind: TriggerSheetKind) => void
): void {
  const at = choosable.findIndex((tile) => tile.id === selected);
  const last = choosable.length - 1;
  const target =
    event.key === "ArrowDown" || event.key === "ArrowRight"
      ? (at + 1) % choosable.length
      : event.key === "ArrowUp" || event.key === "ArrowLeft"
        ? (at - 1 + choosable.length) % choosable.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : null;
  const next = target === null ? undefined : choosable[target];
  if (!next || next.id === "mention") return;
  event.preventDefault();
  onSelect(next.id);
  event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[target ?? 0]?.focus();
}

export function TileGrid({
  mode,
  shown,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  shown: readonly Tile[];
  selected: TriggerSheetKind;
  onSelect: (kind: TriggerSheetKind) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const groups = (["start", "time", "event"] as const).filter((group) =>
    shown.some((tile) => tile.group === group)
  );
  const choosable = shown.filter((tile) => tile.id !== "mention");
  // The chosen tile is the way in; when the search hides it, the first one shown is.
  const entry = choosable.some((tile) => tile.id === selected) ? selected : choosable[0]?.id;
  return (
    <div
      role="radiogroup"
      aria-label={uiText("agents.trigger.kinds")}
      onKeyDown={(event) => moveChoice(event, choosable, selected, onSelect)}
      style={{ display: "grid", gap: 12, alignContent: "start" }}
    >
      {groups.map((group) => (
        <section key={group} aria-label={groupLabel(group)} style={{ display: "grid", gap: 8 }}>
          <h3
            style={{
              margin: 0,
              padding: "0 4px",
              ...sizeStyle("body", "medium"),
              lineHeight: lineHeights.heading,
              color: palette.inkSecondary
            }}
          >
            {groupLabel(group)}
          </h3>
          <div
            style={{
              display: "grid",
              borderRadius: radii.card,
              background: palette.panelBackground,
              boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.82)}`,
              overflow: "hidden"
            }}
          >
            {shown
              .filter((tile) => tile.group === group)
              .map((tile, offset) => {
                const on = tile.id === selected;
                const tileStyle = {
                  display: "grid",
                  gap: 2,
                  padding: "10px 16px",
                  textAlign: "start",
                  border: 0,
                  borderTop: offset > 0 ? `1px solid ${withAlpha(palette.borderSoft, 0.75)}` : 0,
                  background: on ? withAlpha(palette.accent, 0.12) : "transparent",
                  color: palette.ink
                } as const;
                const text = (
                  <>
                    <strong style={{ ...sizeStyle("body", "medium") }}>
                      {on ? <PhosphorGlyph id="check" size={iconSizes.inline} /> : null}{" "}
                      {tile.title}
                    </strong>
                    <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                      {tile.caption}
                    </span>
                  </>
                );
                // "@ in a chat" is always on: shown, never a choice.
                if (tile.id === "mention") {
                  return (
                    <div key={tile.id} style={tileStyle}>
                      {text}
                    </div>
                  );
                }
                const kind = tile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={tile.id === entry ? 0 : -1}
                    onClick={() => onSelect(kind)}
                    style={tileStyle}
                  >
                    {text}
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
