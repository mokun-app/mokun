/**
 * One row of the provider list, one line like "All models": mark, name and
 * the model count, which a status word (with a dot on a problem) replaces
 * when the user has to act. Its spoken name carries the same:
 * "Splash, Key rejected, selected".
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  iconSizes,
  opacity,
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
  /** The status word that replaces the count; null shows the count. */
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

function Trailing({
  mode,
  line,
  count
}: {
  mode: ThemeMode;
  line: ProviderLine | null;
  count: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const color = line ? toneColor(mode, line.tone) : palette.inkMuted;
  return (
    <span
      style={{
        ...sizeStyle("caption"),
        color,
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        gap: 6
      }}
    >
      {line?.dot ? (
        <span
          aria-hidden="true"
          style={{ width: 6, height: 6, borderRadius: "50%", background: color }}
        />
      ) : null}
      {line ? line.text : count}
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
        gap: 10,
        padding: "0 10px",
        minHeight: 28,
        borderRadius: radii.row,
        cursor: "default",
        background: selected ? palette.rowSelectedFill : "transparent",
        boxShadow:
          selected && listFocused ? `inset 0 0 0 1.5px ${withAlpha(palette.accent, 0.55)}` : "none"
      }}
    >
      <span style={{ display: "inline-flex", opacity: offline ? opacity.dimmed : 1 }}>
        <ProviderMark mode={mode} id={id} />
      </span>
      <span
        style={{
          ...tierStyle(mode, "row"),
          ...(offline ? { color: palette.inkSecondary } : {}),
          flex: 1,
          minWidth: 0,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {name}
      </span>
      <Trailing mode={mode} line={line} count={count} />
    </div>
  );
}
