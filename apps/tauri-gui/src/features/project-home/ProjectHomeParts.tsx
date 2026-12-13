/** The blocks a project home is built of: the card, the overview block and its rows, a context row. */

import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  elevation,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/** The panel every block of a project home sits in. */
export function HomeCard({
  mode,
  children,
  padding = 0
}: {
  mode: ThemeMode;
  children: ReactNode;
  padding?: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        padding,
        minWidth: 0,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        boxShadow: elevation("raised")
      }}
    >
      {children}
    </div>
  );
}

/** One card of the overview column: a title, an optional accessory and the content. */
export function GlanceBlock({
  mode,
  title,
  accessory,
  children
}: {
  mode: ThemeMode;
  title: string;
  accessory?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <HomeCard mode={mode} padding={16}>
      <section aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h3
            style={{
              margin: 0,
              flex: 1,
              ...sizeStyle("sectionTitle", "semibold"),
              color: paletteFor(mode).ink
            }}
          >
            {title}
          </h3>
          {accessory}
        </div>
        {children}
      </section>
    </HomeCard>
  );
}

/** One line of "what this project knows": glyph, label, value. */
export function KnowsRow({
  mode,
  glyph,
  label,
  value
}: {
  mode: ThemeMode;
  glyph: string;
  label: string;
  value: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <span
        style={{
          width: 20,
          display: "inline-flex",
          justifyContent: "center",
          color: palette.inkMuted
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.control} />
      </span>
      <span
        style={{
          ...sizeStyle("body"),
          color: palette.inkSecondary,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {label}
      </span>
      <span style={{ flex: 1 }} />
      <span
        style={{
          ...sizeStyle("body", "semibold"),
          fontVariantNumeric: "tabular-nums",
          color: palette.ink,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {value}
      </span>
    </div>
  );
}

export function EmptyContextRow({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        minHeight: 42,
        display: "flex",
        alignItems: "center",
        padding: "0 10px",
        borderRadius: radii.control,
        border: `1px dashed ${withAlpha(palette.borderSoft, 0.8)}`,
        background: withAlpha(palette.panelBackground, 0.45),
        color: palette.inkMuted,
        ...sizeStyle("body")
      }}
    >
      {children}
    </div>
  );
}

/** A document or read-only path of the project, with its remove button. */
export function ContextRow({
  mode,
  title,
  subtitle,
  glyph,
  onRemove
}: {
  mode: ThemeMode;
  title: string;
  subtitle: string;
  glyph: string;
  onRemove: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: radii.control,
        background: withAlpha(palette.panelMuted, 0.55)
      }}
    >
      <span
        style={{
          color: palette.accent,
          width: 22,
          display: "inline-flex",
          justifyContent: "center"
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.control} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
        <strong
          style={{
            ...sizeStyle("body", "semibold"),
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {title}
        </strong>
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {subtitle}
        </span>
      </span>
      <ToolbarButton
        mode={mode}
        label={uiText("projects.detail.removeNamed", { name: title })}
        glyph="x"
        onClick={onRemove}
      />
    </div>
  );
}

/** A titled block with its add button and a stack of rows. */
export function ContextSection({
  mode,
  title,
  subtitle,
  actionLabel,
  actionGlyph,
  onAction,
  children
}: {
  mode: ThemeMode;
  title: string;
  subtitle?: string | undefined;
  actionLabel: string;
  actionGlyph: string;
  onAction: () => void;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
          <h3 style={{ margin: 0, ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
            {title}
          </h3>
          {subtitle ? (
            <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>{subtitle}</span>
          ) : null}
        </div>
        <ToolbarButton mode={mode} label={actionLabel} glyph={actionGlyph} onClick={onAction} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{children}</div>
    </section>
  );
}
