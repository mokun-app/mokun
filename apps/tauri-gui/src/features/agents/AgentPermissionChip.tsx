/**
 * The permission editor's building blocks: one group of the card (its glyph
 * and title in a label column, one flow of chips beside it) and the chip of
 * one granted rule with its in-place change mark. The dashed chip that offers
 * or adds a rule is `AddChip` (`AgentChips.tsx`).
 */

import { Children, type JSX, type ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import {
  controlSizes,
  paletteFor,
  type ThemeMode,
  iconSizes,
  lineHeights,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";

/** How a chip differs from the saved agent: it is new, its level changed, or it is going away. */
export type ChipTag = "new" | "edited" | "removed" | null;

export function GrantChip({
  mode,
  tag,
  lead,
  sub,
  control,
  label,
  title,
  removeLabel,
  onRemove,
  undoLabel,
  onUndo,
  disabled
}: {
  mode: ThemeMode;
  tag: ChipTag;
  lead: ReactNode;
  sub?: ReactNode;
  control?: ReactNode;
  /** The chip's accessible name when it says more than its text. */
  label?: string | undefined;
  title?: string | undefined;
  removeLabel: string;
  onRemove: () => void;
  undoLabel: string;
  onUndo: () => void;
  disabled: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const removed = tag === "removed";
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      title={title}
      data-grant-tag={tag ?? undefined}
      style={{
        ...chipStyle(mode, { tone: removed ? "danger" : tag ? "accent" : "neutral" }),
        height: "auto",
        minHeight: controlSizes.compactIcon,
        maxWidth: "100%",
        whiteSpace: "normal",
        flexWrap: "wrap",
        padding: "2px 4px 2px 10px",
        color: palette.ink,
        textDecoration: removed ? "line-through" : "none"
      }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        {lead}
      </span>
      {sub}
      {removed || !control ? null : (
        <span style={{ display: "inline-flex", whiteSpace: "nowrap" }}>{control}</span>
      )}
      {tag ? (
        <span
          style={{
            ...sizeStyle("badge", "semibold"),
            textDecoration: "none",
            color: removed ? palette.danger : palette.accent
          }}
        >
          {uiText(`agents.permissions.${tag}`)}
        </span>
      ) : null}
      {removed ? (
        <button
          type="button"
          disabled={disabled}
          aria-label={undoLabel}
          onClick={onUndo}
          style={{
            padding: "4px 6px",
            font: "inherit",
            fontWeight: weights.semibold,
            textDecoration: "none",
            color: palette.danger
          }}
        >
          {uiText("agents.permissions.undo")}
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          style={{ display: "inline-flex", padding: 4, color: "inherit" }}
        >
          <PhosphorGlyph id="x" size={iconSizes.chevron} />
        </button>
      )}
    </div>
  );
}

/** @provenance design Width of the label column; a group whose chips need more room wraps under its title. */
const LABEL_WIDTH = 150;

/**
 * One group of the card, one row: glyph and title on the left, the chips on
 * the right in one flow (granted ones, offers, the group's own add chip last).
 * The note says what the group covers, as the title's tooltip and description.
 * The add chip and the chip before it are one unit, so the add chip never
 * wraps to a line of its own; `below` is full width after the flow.
 */
export function PermissionGroup({
  mode,
  title,
  note,
  glyph,
  add,
  below,
  children
}: {
  mode: ThemeMode;
  title: string;
  note: string;
  glyph: string;
  add?: ReactNode;
  below?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const chips = Children.toArray(children);
  const last = add ? chips.pop() : undefined;
  return (
    <section
      aria-label={title}
      aria-description={note}
      title={note}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        columnGap: 12,
        rowGap: 6,
        minWidth: 0
      }}
    >
      <h3
        style={{
          flex: `0 0 ${LABEL_WIDTH}px`,
          display: "flex",
          alignItems: "center",
          gap: 8,
          minHeight: controlSizes.compactIcon,
          margin: 0,
          ...sizeStyle("bodySmall", "medium"),
          lineHeight: lineHeights.heading,
          color: palette.ink
        }}
      >
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id={glyph} size={iconSizes.control} />
        </span>
        {title}
      </h3>
      <div
        style={{
          flex: "1 1 240px",
          minWidth: 0,
          minHeight: controlSizes.compactIcon,
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          alignItems: "center"
        }}
      >
        {chips}
        {add ? (
          <span
            style={{
              display: "inline-flex",
              flexWrap: "wrap",
              gap: 6,
              alignItems: "center",
              minWidth: 0,
              maxWidth: "100%"
            }}
          >
            {last}
            {add}
          </span>
        ) : null}
        {below ? <div style={{ flexBasis: "100%", minWidth: 0 }}>{below}</div> : null}
      </div>
    </section>
  );
}
