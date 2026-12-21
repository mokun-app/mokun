/**
 * One schema field → one Swift `SettingsChrome.swift` row. Extracted from
 * `GenericSettingsSection` so the pane owner stays about load/save/layout;
 * this file only maps a control kind onto the shared row vocabulary.
 */

import type { JSX } from "react";
import { ChoiceGroup } from "../../ui/primitives/ChoiceGroup.js";
import {
  controlSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { formatStepperValue, type SettingsField } from "./settings-schema.js";
import {
  SettingsInfoGlyph,
  SettingsMenuRow,
  SettingsPickerRow,
  SettingsRow,
  SettingsStepperRow,
  SettingsTextFieldRow,
  SettingsToggleRow
} from "./settings-controls.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface SettingsFieldControlProps {
  mode: ThemeMode;
  field: SettingsField;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
  /** Measured desktop fact: the sandbox floor forbids lowering `require`. */
  sandboxRequired: boolean;
  secret: {
    draft: string;
    available: boolean;
    onDraft: (value: string) => void;
    onCommit: () => void;
  };
}

/**
 * Measured floor: the desktop sidecar always runs `require`; show the
 * effective mode, locked, instead of an editable picker.
 */
function SandboxLockedRow({ mode, label }: { mode: ThemeMode; label: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsRow
      mode={mode}
      title={label}
      detail={uiText("settings.field.sandboxEnforced")}
      help={uiText("settings.field.sandboxEnforcedHelp")}
    >
      <span
        aria-label={label}
        style={{
          display: "inline-flex",
          alignItems: "center",
          height: controlSizes.segment,
          padding: "0 12px",
          borderRadius: radii.segment,
          background: withAlpha(palette.accent, 0.08),
          color: palette.inkSecondary,
          ...sizeStyle("body")
        }}
      >
        {uiText("settings.common.always")}
      </span>
    </SettingsRow>
  );
}

export function SettingsFieldControl({
  mode,
  field,
  value,
  disabled,
  onChange,
  sandboxRequired,
  secret
}: SettingsFieldControlProps): JSX.Element {
  const control = field.control;
  // Swift shows a field's explanation as the row's description.
  const detail = field.help ? { detail: field.help } : {};
  if (field.key === "shellOsSandboxMode" && sandboxRequired) {
    return <SandboxLockedRow mode={mode} label={field.label} />;
  }
  switch (control.kind) {
    case "toggle":
      return (
        <SettingsToggleRow
          mode={mode}
          label={field.label}
          checked={value === true}
          disabled={disabled}
          {...detail}
          onChange={onChange}
        />
      );
    case "toggleCard":
      return (
        <SettingsToggleRow
          mode={mode}
          label={field.label}
          detail={control.detail}
          checked={value === true}
          disabled={disabled}
          onChange={onChange}
        />
      );
    case "stepper":
      return (
        <SettingsStepperRow
          mode={mode}
          label={field.label}
          value={typeof value === "number" ? value : control.min}
          min={control.min}
          max={control.max}
          step={control.step ?? 1}
          format={(v) => formatStepperValue(v, control.unit)}
          disabled={disabled}
          {...detail}
          onChange={onChange}
        />
      );
    case "segmented":
      return (
        <ChoiceGroup
          mode={mode}
          label={field.label}
          options={control.options.map((option) => ({ id: option.value, label: option.label }))}
          selected={typeof value === "string" ? value : (control.options[0]?.value ?? "")}
          onSelect={onChange}
          {...detail}
          info={
            field.info ? (
              <SettingsInfoGlyph
                mode={mode}
                title={field.info.title}
                sections={field.info.sections}
              />
            ) : undefined
          }
        />
      );
    case "menu":
    case "picker": {
      const Row = control.kind === "menu" ? SettingsMenuRow : SettingsPickerRow;
      return (
        <Row
          mode={mode}
          label={field.label}
          value={typeof value === "string" ? value : (control.options[0]?.value ?? "")}
          options={control.options}
          disabled={disabled}
          {...detail}
          onChange={onChange}
        />
      );
    }
    case "text": {
      const text = typeof value === "string" ? value : "";
      const onText = (event: { target: { value: string } }): void => onChange(event.target.value);
      return control.rowLabel ? (
        <SettingsTextFieldRow
          mode={mode}
          label={field.label}
          value={text}
          placeholder={control.placeholder}
          disabled={disabled}
          {...detail}
          onChange={onText}
        />
      ) : (
        <TextField
          size="settings"
          mode={mode}
          aria-label={field.label}
          title={field.help}
          value={text}
          placeholder={control.placeholder ?? field.label}
          disabled={disabled}
          onChange={onText}
        />
      );
    }
    case "secret": {
      const input = {
        type: "password" as const,
        autoComplete: "off",
        placeholder: control.placeholder,
        disabled: disabled || !secret.available,
        title: secret.available ? field.help : uiText("settings.field.secretDesktopOnly"),
        value: secret.draft,
        onChange: (event: { target: { value: string } }) => secret.onDraft(event.target.value),
        onBlur: secret.onCommit,
        onKeyDown: (event: { key: string }) => {
          if (event.key === "Enter") secret.onCommit();
        }
      };
      return control.rowLabel ? (
        <SettingsTextFieldRow mode={mode} label={field.label} {...input} />
      ) : (
        <TextField size="settings" mode={mode} aria-label={field.label} {...input} />
      );
    }
  }
}
