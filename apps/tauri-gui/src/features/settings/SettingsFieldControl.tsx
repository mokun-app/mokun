/**
 * One schema field → one Swift `SettingsChrome.swift` row. Extracted from
 * `GenericSettingsSection` so the pane owner stays about load/save/layout;
 * this file only maps a control kind onto the shared row vocabulary.
 */

import type { JSX } from "react";
import { ChoiceGroup } from "../../ui/primitives/ChoiceGroup.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { formatStepperValue, type SettingsField } from "./settings-schema.js";
import {
  SettingsInfoGlyph,
  SettingsMenuRow,
  SettingsPickerRow,
  SettingsStepperRow,
  SettingsTextFieldRow,
  SettingsToggleRow
} from "./settings-controls.js";
import { SettingsMarkedToggleRow } from "./SettingsMarkedRow.js";
import type { OwnSwitches } from "./shell-security-port.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface SettingsFieldControlProps {
  mode: ThemeMode;
  field: SettingsField;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
  /** A project's page: its switches say when only this project decides them. */
  own?: OwnSwitches | null | undefined;
  secret: {
    draft: string;
    available: boolean;
    onDraft: (value: string) => void;
    onCommit: () => void;
  };
}

/** A switch with its explanation; on a project's page it says when only this project decides it. */
function SwitchRow({
  mode,
  field,
  detail,
  checked,
  disabled,
  own,
  onChange
}: Pick<SettingsFieldControlProps, "mode" | "field" | "disabled" | "own" | "onChange"> & {
  detail: string;
  checked: boolean;
}): JSX.Element {
  const shared = { mode, checked, disabled, onChange };
  return own ? (
    <SettingsMarkedToggleRow
      {...shared}
      title={field.label}
      info={detail}
      isOwn={own.keys.has(field.key)}
      onFollowApp={() => void own.followApp(field.key).catch(() => {})}
    />
  ) : (
    <SettingsToggleRow {...shared} label={field.label} detail={detail} />
  );
}

export function SettingsFieldControl({
  mode,
  field,
  value,
  disabled,
  onChange,
  own,
  secret
}: SettingsFieldControlProps): JSX.Element {
  const control = field.control;
  // Swift shows a field's explanation as the row's description.
  const detail = field.help ? { detail: field.help } : {};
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
        <SwitchRow
          mode={mode}
          field={field}
          detail={control.detail}
          checked={value === true}
          disabled={disabled}
          own={own}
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
