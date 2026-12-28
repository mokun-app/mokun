/**
 * Settings row vocabulary — one owner for the Swift `SettingsChrome.swift`
 * helpers so every pane renders the same control geometry. A pane is a stack
 * of `SettingsPaneCard` sections (`ui/primitives/SettingsPaneCard.tsx`: header
 * above one rounded card, one row per child, hairlines between rows); the rows
 * here all build on `SettingsRow` — title + secondary description left,
 * control right: `SettingsToggleRow` (switch), `SettingsStepperRow`,
 * `SettingsMenuRow` / `SettingsPickerRow` (themed pop-ups), segmented rows
 * (`ChoiceGroup`), `SettingsTextFieldRow`, `SettingsCounterRow`.
 * `SettingsNote` joins the row above it; `SettingsDangerZone` holds a pane's
 * destructive actions. Panes compose these; they never restyle them.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { ButtonHTMLAttributes, CSSProperties, JSX, ReactNode } from "react";
import {
  accentSurface,
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField, type TextFieldProps } from "../../ui/primitives/TextField.js";

export { SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";

/** Text fields sit right of the row label at one width (Swift `fieldWidth`). */
const FIELD_WIDTH = 300;

/** Swift `SettingsToggleRow`: title (+ description) left, switch right. */
export function SettingsToggleRow({
  mode,
  label,
  detail,
  checked,
  onChange,
  disabled = false,
  help
}: {
  mode: ThemeMode;
  label: string;
  /** Plain-language description under the title. */
  detail?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Swift `.help` — a hover tooltip. */
  help?: string | undefined;
}): JSX.Element {
  return (
    <SettingsRow mode={mode} title={label} detail={detail} help={help} disabled={disabled}>
      <Switch
        mode={mode}
        label={label}
        checked={checked}
        disabled={disabled}
        onToggle={() => onChange(!checked)}
      />
    </SettingsRow>
  );
}

/** Swift `SettingsStepper`: tabular value · chevron stepper at field height. */
export function SettingsStepperRow({
  mode,
  label,
  detail,
  value,
  min,
  max,
  step = 1,
  format = (v) => String(v),
  onChange,
  disabled = false,
  help
}: {
  mode: ThemeMode;
  label: string;
  detail?: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (next: number) => void;
  disabled?: boolean;
  help?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const canUp = !disabled && value < max;
  const canDown = !disabled && value > min;
  const arrow = (enabled: boolean): CSSProperties => ({
    width: 24,
    height: 16,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: enabled ? palette.inkSecondary : withAlpha(palette.inkMuted, 0.35),
    cursor: "default"
  });
  return (
    <SettingsRow mode={mode} title={label} detail={detail} help={help} disabled={disabled}>
      <div
        role="group"
        aria-label={label}
        style={{ display: "flex", alignItems: "center", gap: 12 }}
      >
        <span
          aria-live="polite"
          style={{
            ...sizeStyle("body", "medium"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkSecondary
          }}
        >
          {format(value)}
        </span>
        <div
          style={{
            height: controlSizes.settingsControl,
            boxSizing: "border-box",
            padding: 4,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radii.tile,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`,
            background: withAlpha(palette.chromeRaised, 0.84)
          }}
        >
          <button
            type="button"
            className="cx-stepper-arrow"
            aria-label={uiText("settings.common.increase", { label })}
            disabled={!canUp}
            onClick={() => onChange(Math.min(max, value + step))}
            style={arrow(canUp)}
          >
            <PhosphorGlyph id="caret-up" size={iconSizes.inline} />
          </button>
          <button
            type="button"
            className="cx-stepper-arrow"
            aria-label={uiText("settings.common.decrease", { label })}
            disabled={!canDown}
            onClick={() => onChange(Math.max(min, value - step))}
            style={arrow(canDown)}
          >
            <PhosphorGlyph id="caret-down" size={iconSizes.inline} />
          </button>
        </div>
      </div>
    </SettingsRow>
  );
}

/** Swift `settingsMenuRow`: label · themed pop-up with glyphs. */
export function SettingsMenuRow<T extends string>({
  mode,
  label,
  detail,
  value,
  options,
  onChange,
  disabled = false,
  help,
  trailing
}: {
  mode: ThemeMode;
  label: string;
  detail?: ReactNode;
  value: T;
  options: ReadonlyArray<PopupMenuOption<T>>;
  onChange: (next: T) => void;
  disabled?: boolean;
  help?: string | undefined;
  /** Beside the title (e.g. an ⓘ). */
  trailing?: ReactNode;
}): JSX.Element {
  return (
    <SettingsRow
      mode={mode}
      title={label}
      detail={detail}
      info={trailing}
      help={help}
      disabled={disabled}
    >
      <PopupMenuButton
        mode={mode}
        variant="bezel"
        ariaLabel={label}
        options={options}
        value={value}
        disabled={disabled}
        onSelect={onChange}
        align="end"
      />
    </SettingsRow>
  );
}

/** Swift `settingsPickerRow`: label left, compact pop-up right. */
export function SettingsPickerRow<T extends string>({
  mode,
  label,
  detail,
  value,
  options,
  onChange,
  disabled = false,
  help
}: {
  mode: ThemeMode;
  label: string;
  detail?: ReactNode;
  value: T;
  options: ReadonlyArray<PopupMenuOption<T>>;
  onChange: (next: T) => void;
  disabled?: boolean;
  help?: string | undefined;
}): JSX.Element {
  return (
    <SettingsRow mode={mode} title={label} detail={detail} help={help} disabled={disabled}>
      <PopupMenuButton
        mode={mode}
        variant="bezel"
        align="end"
        ariaLabel={label}
        options={options}
        value={value}
        disabled={disabled}
        onSelect={onChange}
      />
    </SettingsRow>
  );
}

/** Swift `settingsTextFieldRow`: label (+ description) left, 300 px field right. */
export function SettingsTextFieldRow({
  mode,
  label,
  detail,
  help,
  ...field
}: {
  mode: ThemeMode;
  label: string;
  detail?: ReactNode;
  help?: string | undefined;
} & Omit<TextFieldProps, "mode" | "size" | "style">): JSX.Element {
  return (
    <SettingsRow mode={mode} title={label} detail={detail} help={help}>
      <TextField
        size="settings"
        mode={mode}
        aria-label={label}
        {...field}
        style={{ width: FIELD_WIDTH }}
      />
    </SettingsRow>
  );
}

/**
 * Swift `settingsNote`: 13 px muted copy. Inside a section it shares the cell
 * of the row above it, so a caveat reads as part of the setting it explains.
 */
export function SettingsNote({
  mode,
  children,
  trailing
}: {
  mode: ThemeMode;
  children: ReactNode;
  /** Inline action after the copy (an accent link). */
  trailing?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
      <span
        data-selectable=""
        style={{
          ...sizeStyle("bodySmall"),
          lineHeight: lineHeights.sectionTitle,
          color: palette.inkMuted,
          whiteSpace: "pre-wrap",
          minWidth: 0
        }}
      >
        {children}
      </span>
      {trailing}
    </div>
  );
}
SettingsNote.settingsRole = "note" as const;

/** Swift `SettingsInfoButton`: an ⓘ beside a row label; a section without a title is the whole text. */
export function SettingsInfoGlyph({
  mode,
  title,
  sections
}: {
  mode: ThemeMode;
  title: string;
  sections: ReadonlyArray<{ title?: string; body: string }>;
}): JSX.Element {
  const text = [
    title,
    ...sections.map(({ title: name, body }) =>
      name ? uiText("settings.common.infoSection", { title: name, body }) : body
    )
  ].join("\n");
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      style={{ display: "inline-flex", color: paletteFor(mode).inkMuted, cursor: "help" }}
    >
      <PhosphorGlyph id="info" size={iconSizes.control} />
    </span>
  );
}

/** Swift `deepLinkRow`: accent glyph + label, trailing chevron, one row high. */
export function SettingsDeepLink({
  mode,
  label,
  glyph,
  onClick
}: {
  mode: ThemeMode;
  label: string;
  glyph: string;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      className="cx-settings-link"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: controlSizes.row,
        width: "100%",
        textAlign: "start",
        color: palette.accent,
        ...sizeStyle("body", "medium")
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.control} />
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ color: palette.inkMuted, display: "inline-flex" }}>
        <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
      </span>
    </button>
  );
}

/** Swift `Button { Label(…) }.buttonStyle(.plain)` in accent, 13 semibold. */
export function SettingsAccentLink({
  mode,
  label,
  glyph,
  onClick,
  tone = "accent",
  disabled = false
}: {
  mode: ThemeMode;
  label: string;
  glyph?: string;
  onClick: () => void;
  tone?: "accent" | "danger" | "secondary";
  disabled?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const color =
    tone === "danger"
      ? palette.danger
      : tone === "secondary"
        ? palette.inkSecondary
        : palette.accent;
  return (
    <button
      type="button"
      className="cx-settings-link"
      disabled={disabled}
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignSelf: "flex-start",
        alignItems: "center",
        gap: 8,
        color,
        ...sizeStyle("bodySmall", "semibold"),
        lineHeight: lineHeights.sectionTitle,
        whiteSpace: "nowrap",
        opacity: disabled ? 0.5 : 1
      }}
    >
      {glyph ? <PhosphorGlyph id={glyph} size={iconSizes.inline} /> : null}
      {label}
    </button>
  );
}

/**
 * Swift `MokunSecondaryButtonStyle`, `MokunPrimaryButtonStyle` and
 * `MokunDangerButtonStyle`, all at the secondary height (36 px).
 */
export function SettingsButton({
  mode,
  variant = "secondary",
  style,
  ...rest
}: {
  mode: ThemeMode;
  variant?: "secondary" | "primary" | "danger";
} & ButtonHTMLAttributes<HTMLButtonElement>): JSX.Element {
  const palette = paletteFor(mode);
  const look: CSSProperties =
    variant === "primary"
      ? {
          minHeight: controlSizes.secondaryButtonHeight,
          padding: `0 ${controlSizes.primaryButtonPaddingX}px`,
          border: "none",
          ...accentSurface(palette),
          color: palette.onAccent
        }
      : variant === "danger"
        ? {
            minHeight: controlSizes.secondaryButtonHeight,
            padding: `0 ${controlSizes.primaryButtonPaddingX}px`,
            border: "none",
            background: palette.danger,
            color: "#fff"
          }
        : {
            minHeight: controlSizes.secondaryButtonHeight,
            padding: `0 ${controlSizes.secondaryButtonPaddingX}px`,
            background: withAlpha(palette.chromeRaised, 0.86),
            border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
            color: palette.inkSecondary
          };
  return (
    <button
      type="button"
      className={`cx-settings-button ${variant === "secondary" ? "cx-btn-secondary" : "cx-btn-primary"}`}
      {...rest}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        borderRadius: radii.control,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("bodySmall", "semibold"),
        whiteSpace: "nowrap",
        flexShrink: 0,
        cursor: "default",
        opacity: rest.disabled ? 0.55 : 1,
        ...look,
        ...style
      }}
    />
  );
}

/** A pane's destructive actions, in their own red-rimmed card (Swift `settingsDangerZone`). */
export function SettingsDangerZone({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.common.dangerZone")} tone="danger">
      {children}
    </SettingsPaneCard>
  );
}

/** Swift `settingsDivider()`. */
export function SettingsDivider({ mode }: { mode: ThemeMode }): JSX.Element {
  return <Divider mode={mode} strength="section" />;
}

/** Swift `harnessCounterRow`: a read-only counter, label left, tabular value right. */
export function SettingsCounterRow({
  mode,
  label,
  value,
  hint
}: {
  mode: ThemeMode;
  label: string;
  value: string | number;
  hint?: string | null; // row tooltip (Swift `.help`), e.g. an estimated cost
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsRow mode={mode} title={label} help={hint ?? undefined}>
      <span
        data-selectable=""
        style={{
          ...sizeStyle("body", "medium"),
          color: palette.inkSecondary,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        {value}
      </span>
    </SettingsRow>
  );
}

/** Inline caption: 14 px copy for empty / placeholder / status lines. */
export function SettingsCaption({
  mode,
  children,
  tone = "muted"
}: {
  mode: ThemeMode;
  children: ReactNode;
  tone?: "muted" | "secondary" | "danger" | "success";
}): JSX.Element {
  const palette = paletteFor(mode);
  const color =
    tone === "danger"
      ? palette.danger
      : tone === "success"
        ? palette.success
        : tone === "secondary"
          ? palette.inkSecondary
          : palette.inkMuted;
  return (
    <p data-selectable="" style={{ margin: 0, ...roleStyle("body", "inherit"), color }}>
      {children}
    </p>
  );
}
