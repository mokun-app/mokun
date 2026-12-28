/**
 * The rows of a page that exists for the app and for a project (Swift `SettingsMarkedRow.swift`): a row
 * whose value a project can take over says so and gives it back, a row that opens in place, a row that
 * leads somewhere, and the way from a project's section to the app's page of the same settings.
 */

import { useState, type JSX, type ReactNode } from "react";
import type { SandboxStatusLine } from "../../domain/shell-security.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { DeviationDot } from "../../ui/primitives/DeviationDot.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { SETTINGS_ROW_INSET } from "../../ui/primitives/SettingsPaneCard.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  iconSizes,
  motion,
  opacity,
  paletteFor,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsAccentLink, SettingsInfoGlyph, SettingsRow } from "./settings-controls.js";

const STATUS_GLYPH = { good: "check", neutral: "lock", warning: "warning" } as const;

function MarkLine({ glyph, text }: { glyph: ReactNode; text: string }): JSX.Element {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span
        aria-hidden="true"
        style={{ display: "inline-flex", width: iconSizes.tiny, justifyContent: "center" }}
      >
        {glyph}
      </span>
      {text}
    </span>
  );
}

export interface SettingsMarkedRowProps {
  mode: ThemeMode;
  title: string;
  /** What the setting does, behind the ⓘ. */
  info?: string | undefined;
  status?: SandboxStatusLine | null;
  /** Only this project decides the value; `onFollowApp` gives it back. */
  isOwn?: boolean;
  onFollowApp?: (() => void) | undefined;
  disabled?: boolean;
  children: ReactNode;
}

export function SettingsMarkedRow({
  mode,
  title,
  info,
  status = null,
  isOwn = false,
  onFollowApp,
  disabled = false,
  children
}: SettingsMarkedRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const tones = { good: palette.success, neutral: palette.inkMuted, warning: palette.warning };
  const marks =
    status || isOwn ? (
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {status ? (
          <MarkLine
            text={status.text}
            glyph={
              <span style={{ display: "inline-flex", color: tones[status.tone] }}>
                <PhosphorGlyph id={STATUS_GLYPH[status.tone]} size={iconSizes.tiny} />
              </span>
            }
          />
        ) : null}
        {isOwn ? (
          <MarkLine text={uiText("shellSecurity.onlyHere")} glyph={<DeviationDot mode={mode} />} />
        ) : null}
      </span>
    ) : null;
  return (
    <SettingsRow
      mode={mode}
      title={title}
      detail={marks}
      info={
        info ? (
          <SettingsInfoGlyph mode={mode} title={title} sections={[{ body: info }]} />
        ) : undefined
      }
    >
      {isOwn && onFollowApp ? (
        <ToolbarButton
          mode={mode}
          label={uiText("shellSecurity.useAppSetting")}
          glyph="arrow-u-up-left"
          onClick={onFollowApp}
        />
      ) : null}
      <span style={{ display: "inline-flex", opacity: disabled ? opacity.dimmed : 1 }}>
        {children}
      </span>
    </SettingsRow>
  );
}

/** `SettingsMarkedRow` with a switch. */
export function SettingsMarkedToggleRow({
  checked,
  onChange,
  ...row
}: Omit<SettingsMarkedRowProps, "children" | "status"> & {
  checked: boolean;
  onChange: (next: boolean) => void;
}): JSX.Element {
  return (
    <SettingsMarkedRow {...row}>
      <Switch
        mode={row.mode}
        label={row.title}
        checked={checked}
        disabled={row.disabled === true}
        onToggle={() => onChange(!checked)}
      />
    </SettingsMarkedRow>
  );
}

export interface SettingsRowLinkProps {
  mode: ThemeMode;
  title: string;
  /** How much is behind it. */
  value?: string | null | undefined;
  /** A plain statement with its glyph instead of a row title. */
  glyph?: string;
  /** Opens in place: the caret turns. */
  expanded?: boolean;
  onClick: () => void;
}

/** A row that leads somewhere, or opens in place. */
export function SettingsRowLink({
  mode,
  title,
  value,
  glyph,
  expanded,
  onClick
}: SettingsRowLinkProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      className="cx-settings-link"
      {...(expanded === undefined ? {} : { "aria-expanded": expanded })}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        minHeight: controlSizes.row,
        textAlign: "start"
      }}
    >
      {glyph ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.success }}>
          <PhosphorGlyph id={glyph} size={iconSizes.inline} />
        </span>
      ) : null}
      <span
        style={{
          flex: 1,
          minWidth: 0,
          ...(glyph ? sizeStyle("body") : roleStyle("body", "medium")),
          color: glyph ? palette.inkSecondary : palette.ink
        }}
      >
        {title}
      </span>
      {value ? (
        <span
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {value}
        </span>
      ) : null}
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          color: palette.inkMuted,
          transform: expanded ? "rotate(90deg)" : "none",
          transition: `transform ${motion.standard}`
        }}
      >
        <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
      </span>
    </button>
  );
}

/** A row that opens in place: title left, how much is behind it and a caret right. */
export function SettingsDisclosureRow({
  children,
  startsOpen = false,
  ...link
}: Omit<SettingsRowLinkProps, "expanded" | "onClick"> & {
  startsOpen?: boolean;
  children: ReactNode;
}): JSX.Element {
  const [open, setOpen] = useState(startsOpen);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <SettingsRowLink {...link} expanded={open} onClick={() => setOpen(!open)} />
      {open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 4 }}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** The way from a project's section to the app's own page of the same settings. */
export function SettingsAppLink({
  mode,
  onClick
}: {
  mode: ThemeMode;
  onClick: () => void;
}): JSX.Element {
  return (
    <SettingsAccentLink
      mode={mode}
      tone="secondary"
      label={uiText("shellSecurity.appSettings")}
      onClick={onClick}
    />
  );
}

/** One quiet line under a section's card. */
export function SettingsBareNote({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  return (
    <span
      style={{
        ...sizeStyle("bodySmall"),
        color: paletteFor(mode).inkMuted,
        padding: `0 ${SETTINGS_ROW_INSET}px`
      }}
    >
      {children}
    </span>
  );
}
SettingsBareNote.settingsRole = "bare" as const;
