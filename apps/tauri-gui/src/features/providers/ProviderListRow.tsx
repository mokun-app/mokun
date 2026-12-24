/**
 * One row of the provider list: mark, name and the model count. "Offline"
 * takes the count's place; what the user has to do (with a dot on a problem)
 * stands on a second line, longer than the space beside a name in most languages. Its spoken name carries the same:
 * "Splash, Key rejected, selected".
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { PROVIDER_LIST } from "./provider-list-metrics.js";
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
        width: PROVIDER_LIST.iconColumn,
        height: PROVIDER_LIST.iconColumn,
        flexShrink: 0,
        color: palette.inkSecondary,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      {id === "all" ? (
        <PhosphorGlyph id="stack" size={iconSizes.toolbar} />
      ) : (
        <ProviderIcon
          id={id}
          size={PROVIDER_LIST.iconSize}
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
  /** The status in place of the count; null shows the count. */
  line: ProviderLine | null;
  /** The server does not answer: mark and name are dimmed. */
  offline?: boolean;
  index: number;
  total: number;
  selected: boolean;
  /** The list holds the keyboard: the selection shows its ring. */
  listFocused: boolean;
  count: number;
  onSelect: () => void;
}

function StatusLine({ mode, line }: { mode: ThemeMode; line: ProviderLine }): JSX.Element {
  const color = toneColor(mode, line.tone);
  return (
    <span
      style={{
        ...sizeStyle("caption", "regular"),
        color,
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        gap: 6
      }}
    >
      {line.dot ? (
        <span
          aria-hidden="true"
          style={{ width: 6, height: 6, borderRadius: "50%", background: color }}
        />
      ) : null}
      {line.text}
    </span>
  );
}

export function ProviderListRow({
  mode,
  id,
  name,
  line,
  offline = false,
  index,
  total,
  selected,
  listFocused,
  count,
  onSelect
}: ProviderListRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const below = line !== null && !offline;
  const spoken = [
    name,
    line?.text ?? uiText("providers.badge.models", { count }),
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
        alignItems: "center",
        gap: PROVIDER_LIST.iconGap,
        padding: `${below ? PROVIDER_LIST.twoLineInset : 0}px ${PROVIDER_LIST.rowInset}px`,
        minHeight: PROVIDER_LIST.rowHeight,
        borderRadius: radii.control,
        cursor: "default",
        // An inline ground would cover the hover fill of `cx-hover-row`.
        ...(selected ? { background: palette.rowSelectedFill } : {}),
        boxShadow:
          selected && listFocused ? `inset 0 0 0 1.5px ${withAlpha(palette.accent, 0.55)}` : "none"
      }}
    >
      <span style={{ display: "inline-flex", opacity: offline ? opacity.dimmed : 1 }}>
        <ProviderMark mode={mode} id={id} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          style={{
            ...sizeStyle("body"),
            fontWeight: selected ? weights.semibold : weights.regular,
            color: offline ? palette.inkSecondary : palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {name}
        </span>
        {below ? <StatusLine mode={mode} line={line} /> : null}
      </span>
      {line === null ? (
        <span
          style={{
            ...sizeStyle("caption", "regular"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkMuted
          }}
        >
          {count}
        </span>
      ) : offline ? (
        <StatusLine mode={mode} line={line} />
      ) : null}
    </div>
  );
}
