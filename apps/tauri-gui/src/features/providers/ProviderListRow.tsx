/**
 * One row of the provider list: mark, name, state in words (with a dot on a
 * problem) and the "In use" badge. Its spoken name carries the state too:
 * "Splash, Custom endpoint · 5 models, in use, selected".
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { LineTone, ProviderLine } from "./provider-pane-rows.js";

function toneColor(mode: ThemeMode, tone: LineTone): string {
  const palette = paletteFor(mode);
  if (tone === "danger") return palette.danger;
  if (tone === "warning") return palette.warning;
  if (tone === "accent") return palette.accent;
  return palette.inkSecondary;
}

/** The mark as the Mac draws it: the glyph alone, tinted ink where it is monochrome. */
function ProviderMark({ mode, id }: { mode: ThemeMode; id: string }) {
  const palette = paletteFor(mode);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 18,
        height: 18,
        flexShrink: 0,
        color: palette.inkSecondary,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      {id === "all" ? (
        <PhosphorGlyph id="stack" size={iconSizes.control} />
      ) : (
        <ProviderIcon
          id={id}
          size={iconSizes.title}
          isActive
          accent={palette.ink}
          muted={palette.inkMuted}
        />
      )}
    </span>
  );
}

export interface ProviderListRowProps {
  mode: ThemeMode;
  /** The provider id, or "all" for the All models row. */
  id: string;
  name: string;
  /** Null on the All models row, which shows its count instead. */
  line: ProviderLine | null;
  inUse: boolean;
  index: number;
  total: number;
  selected: boolean;
  /** The list holds the keyboard: the selection shows its ring. */
  listFocused: boolean;
  count: number;
  onSelect: () => void;
}

export function ProviderListRow({
  mode,
  id,
  name,
  line,
  inUse,
  index,
  total,
  selected,
  listFocused,
  count,
  onSelect
}: ProviderListRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const spoken = [
    name,
    line?.text ?? uiText("providers.badge.models", { count }),
    inUse ? uiText("providerPane.list.inUse") : null,
    selected ? uiText("providerPane.list.selected") : null
  ].filter((part): part is string => part !== null);
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-posinset={index + 1}
      aria-setsize={total}
      aria-label={spoken.join(", ")}
      data-row-id={id}
      tabIndex={selected ? 0 : -1}
      className="cx-hover-row"
      onClick={onSelect}
      style={{
        display: "flex",
        alignItems: line ? "flex-start" : "center",
        gap: 10,
        padding: line ? "6px 10px" : "0 10px",
        minHeight: line ? undefined : 28,
        borderRadius: radii.row,
        cursor: "default",
        background: selected ? palette.rowSelectedFill : "transparent",
        boxShadow:
          selected && listFocused ? `inset 0 0 0 1.5px ${withAlpha(palette.accent, 0.55)}` : "none"
      }}
    >
      <span style={{ display: "inline-flex", paddingTop: line ? 1 : 0 }}>
        <ProviderMark mode={mode} id={id} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <span style={{ ...tierStyle(mode, "row"), overflowWrap: "anywhere" }}>{name}</span>
        {line ? (
          <span
            style={{
              ...sizeStyle("caption"),
              color: toneColor(mode, line.tone),
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden"
            }}
          >
            {line.dot ? (
              <span
                aria-hidden="true"
                style={{
                  display: "inline-block",
                  width: 6,
                  height: 6,
                  marginInlineEnd: 5,
                  verticalAlign: "middle",
                  borderRadius: "50%",
                  background: toneColor(mode, line.tone)
                }}
              />
            ) : null}
            {line.text}
          </span>
        ) : null}
      </span>
      {line === null ? (
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {count}
        </span>
      ) : null}
      {inUse ? (
        <Badge mode={mode} tone="accent">
          {uiText("providerPane.list.inUse")}
        </Badge>
      ) : null}
    </div>
  );
}
