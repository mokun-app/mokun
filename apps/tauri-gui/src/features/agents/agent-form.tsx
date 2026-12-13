/**
 * Form pieces the agent editor and the trigger sheet share: a labelled field,
 * the text-input look (`NewProjectDialog` / `FilterField` metrics) and a
 * section card. Tokens only; text arrives translated.
 */

import type { JSX, ReactNode } from "react";
import {
  controlSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { SettingsSectionHeader } from "../../ui/primitives/SettingsPaneCard.js";

export const FIELD_HEIGHT = controlSizes.secondaryButtonHeight;

export function Field({
  mode,
  id,
  label,
  hint,
  error,
  prominent = false,
  children
}: {
  mode: ThemeMode;
  id: string;
  label: string;
  /** The label reads like a settings row title (a full-width field row). */
  prominent?: boolean;
  hint?: string | undefined;
  error?: string | null | undefined;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
      <label
        htmlFor={id}
        style={
          prominent
            ? { ...roleStyle("body", "medium"), color: palette.ink }
            : { ...sizeStyle("caption", "medium"), color: palette.inkMuted }
        }
      >
        {label}
      </label>
      {children}
      {error ? (
        <span
          id={`${id}-error`}
          role="alert"
          style={{ ...sizeStyle("caption"), color: palette.danger }}
        >
          {error}
        </span>
      ) : hint ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{hint}</span>
      ) : null}
    </div>
  );
}

/** A titled block of the editor outside the settings-row pattern (Runs, Trust): the Settings header over one plain card. */
export function Section({
  mode,
  title,
  note,
  actions,
  children
}: {
  mode: ThemeMode;
  title: string;
  note?: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section aria-label={title} style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <SettingsSectionHeader mode={mode} title={title} subtitle={note} accessory={actions} />
      <div
        style={{
          display: "grid",
          gap: 12,
          padding: 16,
          borderRadius: radii.card,
          background: palette.panelBackground,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.82)}`
        }}
      >
        {children}
      </div>
    </section>
  );
}

/** The 11 px uppercase label above a block of the overview ("WAITING FOR YOU · 2"). */
export function SectionLabel({
  mode,
  title,
  count
}: {
  mode: ThemeMode;
  title: string;
  count?: number;
}): JSX.Element {
  return (
    <Eyebrow mode={mode} as="h2">
      {count === undefined ? title : `${title} · ${count}`}
    </Eyebrow>
  );
}
