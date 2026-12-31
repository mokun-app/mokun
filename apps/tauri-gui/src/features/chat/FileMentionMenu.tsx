/**
 * `#file` popup floating above the composer card (the composer positions it;
 * the field never moves) — Swift `FileAutocompletePopup`: "# File Reference" header with the key hint,
 * 32pt rows with a dimmed parent path + medium file name (mono 12pt), accent
 * 0.12 wash on the selected row, at most 8 rows, "No matching files" when
 * empty. Matched characters come from the runtime fuzzy positions.
 * Presentational: state and keys are owned by `useFileMention`.
 */

import type { JSX } from "react";
import { useEffect, useRef } from "react";
import { highlightRuns } from "../../domain/fuzzy-highlight.js";
import { splitMentionPath } from "../../domain/file-mention.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  type ThemePalette,
  radii,
  elevation,
  iconSizes,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import type { FileMentionHit } from "./use-file-mention.js";
import { keyCapLabel } from "../../application/app-menu-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";

export interface FileMentionMenuProps {
  mode: ThemeMode;
  query: string;
  hits: ReadonlyArray<FileMentionHit>;
  activeIndex: number;
  onSelect: (hit: FileMentionHit) => void;
}

const ROW_HEIGHT = 32;

const CLIPPED = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" } as const;

/** "# File Reference" with the key hint. */
function MentionHeader({ palette }: { palette: ThemePalette }): JSX.Element {
  const platform = useUiPlatform();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "8px 12px",
        borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.35)}`
      }}
    >
      <span style={{ color: palette.accent, display: "inline-flex" }}>
        <PhosphorGlyph id="hash" size={iconSizes.caption} />
      </span>
      <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkSecondary }}>
        {uiText("chat.mention.title")}
      </span>
      <span style={{ flex: 1 }} />
      <span style={{ ...sizeStyle("badge"), color: palette.inkMuted }}>
        {uiText("chat.mention.keys", {
          enter: keyCapLabel("enter", platform),
          esc: keyCapLabel("esc", platform)
        })}
      </span>
    </div>
  );
}

/** The folder, dimmed, and the name; matched letters stand out. */
function MentionPath({
  palette,
  hit,
  selected
}: {
  palette: ThemePalette;
  hit: FileMentionHit;
  selected: boolean;
}): JSX.Element {
  const { parent, name } = splitMentionPath(hit.path);
  return (
    <span
      style={{
        fontFamily: fontStacks.mono,
        ...sizeStyle("bodySmall"),
        display: "flex",
        whiteSpace: "pre",
        minWidth: 0
      }}
      title={hit.path}
    >
      {parent ? (
        <span style={{ ...CLIPPED, flex: "0 1 auto", color: palette.inkMuted }}>
          {highlightRuns(parent, hit.positions).map((run, i) => (
            <span key={i} style={run.match ? { color: palette.accent } : undefined}>
              {run.text}
            </span>
          ))}
        </span>
      ) : null}
      <span
        style={{
          ...CLIPPED,
          // The folder gives way first: names that differ only at their end stay apart.
          flex: "0 0 auto",
          maxWidth: "100%",
          fontWeight: weights.medium,
          color: selected ? palette.ink : palette.inkSecondary
        }}
      >
        {highlightRuns(name, hit.positions, parent.length).map((run, i) => (
          <span
            key={i}
            style={run.match ? { color: palette.accent, fontWeight: weights.semibold } : undefined}
          >
            {run.text}
          </span>
        ))}
      </span>
    </span>
  );
}

export function FileMentionMenu({
  mode,
  query,
  hits,
  activeIndex,
  onSelect
}: FileMentionMenuProps): JSX.Element {
  const palette = paletteFor(mode);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div
      className="cx-pop-in"
      style={{
        width: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
        boxShadow: elevation("popover"),
        fontFamily: fontStacks.chrome,
        overflow: "hidden"
      }}
    >
      <MentionHeader palette={palette} />
      {hits.length === 0 ? (
        <div
          style={{
            padding: "16px 0",
            textAlign: "center",
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted
          }}
        >
          {query.trim() === ""
            ? uiText("chat.mention.typeToSearch")
            : uiText("chat.mention.noMatches")}
        </div>
      ) : (
        <div
          ref={listRef}
          role="listbox"
          aria-label={uiText("chat.mention.list")}
          style={{ maxHeight: hits.length * ROW_HEIGHT, minHeight: 0, overflowY: "auto" }}
        >
          {hits.map((hit, index) => {
            const selected = index === activeIndex;
            return (
              <button
                key={hit.path}
                type="button"
                role="option"
                aria-selected={selected}
                data-index={index}
                onMouseDown={(event) => {
                  event.preventDefault();
                  onSelect(hit);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  height: ROW_HEIGHT,
                  padding: "0 12px",
                  border: "none",
                  textAlign: "start",
                  cursor: "default",
                  background: selected ? withAlpha(palette.accent, 0.12) : "transparent"
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ width: 16, display: "inline-flex", color: palette.inkMuted }}
                >
                  <PhosphorGlyph id="file-text" size={iconSizes.inline} />
                </span>
                <MentionPath palette={palette} hit={hit} selected={selected} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
