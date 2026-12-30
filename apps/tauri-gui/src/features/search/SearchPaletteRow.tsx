/**
 * One palette row (presentational): leading glyph, the title and secondary
 * line with the runtime's matched spans marked, and at the trailing edge a
 * quiet tag, the time and — on the selected row — a ↵ keycap (an archived
 * chat keeps its Restore button). Rows are options of the field's listbox;
 * hover moves the one highlight.
 */

import type { CSSProperties, JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Keycap } from "../../ui/primitives/Keycap.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { PaletteRowFrame } from "./PaletteCard.js";
import { highlightParts } from "./search-palette-highlight.js";
import {
  rowDetail,
  rowGlyph,
  rowHit,
  rowLabel,
  rowTags,
  rowTime,
  rowTitle,
  rowTitleRanges,
  type PaletteRow,
  type RowTag
} from "./search-palette-rows.js";
import {
  canRestore,
  type HighlightRange,
  type SearchHit,
  type SearchScope
} from "./search-palette-model.js";

const TAG_LABEL: Readonly<Record<RowTag, string>> = {
  related: uiText("nav.search.related"),
  design: uiText("nav.search.design"),
  archived: uiText("nav.search.archived"),
  paused: uiText("nav.search.tagPaused"),
  running: uiText("nav.search.tagRunning")
};

const ELLIPSIS: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

/** Text with the matched spans on a soft accent fill. */
function Highlighted(props: {
  mode: ThemeMode;
  text: string;
  ranges?: readonly HighlightRange[] | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <>
      {highlightParts(props.text, props.ranges).map((part, at) =>
        part.matched ? (
          <mark
            key={at}
            style={{
              background: withAlpha(palette.accent, opacity.tintStrong),
              color: "inherit",
              borderRadius: radii.badge
            }}
          >
            {part.text}
          </mark>
        ) : (
          <span key={at}>{part.text}</span>
        )
      )}
    </>
  );
}

function Leading(props: { mode: ThemeMode; row: PaletteRow; selected: boolean }): JSX.Element {
  const glyph = rowGlyph(props.row);
  const palette = paletteFor(props.mode);
  const frame: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: controlSizes.compactIcon,
    flexShrink: 0
  };
  if (!glyph) return <span aria-hidden="true" style={frame} />;
  if (glyph.tile) {
    return (
      <IconTile
        mode={props.mode}
        glyph={glyph.glyph}
        size={controlSizes.compactIcon}
        tint={tintColor(props.mode, glyph.tint)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{ ...frame, color: props.selected ? palette.accent : palette.inkMuted }}
    >
      <PhosphorGlyph id={glyph.glyph} size={iconSizes.toolbar} />
    </span>
  );
}

function Trailing(props: {
  mode: ThemeMode;
  row: PaletteRow;
  hit: SearchHit | null;
  scope: SearchScope;
  selected: boolean;
  onRestore: (hit: SearchHit) => void;
}): JSX.Element | null {
  const { mode, row, hit, scope, selected } = props;
  const palette = paletteFor(mode);
  const tags = rowTags(row, scope);
  const time = rowTime(row, scope);
  const quiet: CSSProperties = { ...sizeStyle("caption"), color: palette.inkMuted, flexShrink: 0 };
  return (
    <>
      {tags.map((tag) => (
        <span key={tag} style={quiet}>
          {TAG_LABEL[tag]}
        </span>
      ))}
      {time ? <span style={{ ...quiet, fontVariantNumeric: "tabular-nums" }}>{time}</span> : null}
      {selected && hit && canRestore(hit) ? (
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          tabIndex={-1}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          onClick={(event) => {
            event.stopPropagation();
            props.onRestore(hit);
          }}
        >
          {uiText("nav.search.restore")}
        </Button>
      ) : selected ? (
        <Keycap mode={mode} decorative>
          ↵
        </Keycap>
      ) : null}
    </>
  );
}

export interface SearchRowProps {
  mode: ThemeMode;
  row: PaletteRow;
  scope: SearchScope;
  id: string;
  index: number;
  selected: boolean;
  onHover: () => void;
  onChoose: () => void;
  onRestore: (hit: SearchHit) => void;
}

export function SearchRow(props: SearchRowProps): JSX.Element {
  const { mode, row, scope, selected } = props;
  const palette = paletteFor(mode);
  const detail = rowDetail(row, scope);
  const quietRow = row.group === "more";
  return (
    <PaletteRowFrame
      mode={mode}
      id={props.id}
      index={props.index}
      selected={selected}
      label={rowLabel(row, scope)}
      onHover={props.onHover}
      onClick={props.onChoose}
    >
      <Leading mode={mode} row={row} selected={selected} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          style={{
            ...sizeStyle(quietRow ? "bodySmall" : "body", quietRow ? undefined : "medium"),
            color: quietRow ? palette.inkSecondary : palette.ink,
            ...ELLIPSIS,
            // A line of code keeps its own face and spacing.
            ...(row.group === "lines"
              ? { ...sizeStyle("monoCaption"), fontFamily: fontStacks.mono, whiteSpace: "pre" }
              : {})
          }}
        >
          <Highlighted mode={mode} text={rowTitle(row)} ranges={rowTitleRanges(row)} />
        </span>
        {detail ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, ...ELLIPSIS }}>
            {detail.lead ? (
              <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkSecondary }}>
                {detail.lead}
              </span>
            ) : null}
            {detail.lead && detail.text ? " · " : null}
            {detail.text ? (
              <Highlighted mode={mode} text={detail.text} ranges={detail.ranges} />
            ) : null}
          </span>
        ) : null}
      </span>
      <Trailing
        mode={mode}
        row={row}
        hit={rowHit(row)}
        scope={scope}
        selected={selected}
        onRestore={props.onRestore}
      />
    </PaletteRowFrame>
  );
}
