/**
 * "About you": what Mokun should know, how it should respond (each capped,
 * with a live counter and chips that insert a starter line), and the Mokun
 * Chat memory opt-in. Shared by onboarding (step 5) and Settings ›
 * Personalization.
 */

import type { JSX } from "react";
import { useId } from "react";
import { PERSONALIZATION_TEXT_LIMIT, PREFERRED_NAME_LIMIT } from "../../domain/personalization.js";
import { Button } from "../../ui/primitives/Button.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import {
  SettingsNote,
  SettingsTextFieldRow,
  SettingsToggleRow
} from "../settings/settings-controls.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import type { PersonalizationModel } from "./use-personalization.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

export type ChipId = "role" | "tools" | "languages" | "skipPreamble" | "codeFirst" | "askFirst";

/** Joins a starter line onto what is written, on its own line. */
export function withStarterLine(current: string, line: string): string {
  const base = current.trimEnd();
  return base ? `${base}\n${line}` : line;
}

export function TextBlock({
  mode,
  label,
  placeholder,
  value,
  chips,
  onChange
}: {
  mode: ThemeMode;
  label: string;
  placeholder: string;
  value: string;
  chips: readonly ChipId[];
  onChange: (value: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const id = useId();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <label htmlFor={id} style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>
        {label}
      </label>
      <TextArea
        mode={mode}
        fluid
        id={id}
        rows={3}
        maxLength={PERSONALIZATION_TEXT_LIMIT}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{ minHeight: 72, padding: "10px 12px" }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {chips.map((chip) => (
          <Button
            key={chip}
            mode={mode}
            variant="secondary"
            size="compact"
            aria-label={uiText("personalization.chips.insert", {
              text: uiText(`personalization.chips.${chip}.line`).trim()
            })}
            onClick={() =>
              onChange(withStarterLine(value, uiText(`personalization.chips.${chip}.line`)))
            }
          >
            {uiText(`personalization.chips.${chip}.label`)}
          </Button>
        ))}
        <span
          style={{
            marginInlineStart: "auto",
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {uiText("personalization.counter", {
            used: value.length.toLocaleString(activeUiLocale),
            limit: PERSONALIZATION_TEXT_LIMIT.toLocaleString(activeUiLocale)
          })}
        </span>
      </div>
    </div>
  );
}

function NameField({
  mode,
  value,
  onChange
}: {
  mode: ThemeMode;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <SettingsTextFieldRow
      mode={mode}
      label={uiText("personalization.preferredName.label")}
      maxLength={PREFERRED_NAME_LIMIT}
      placeholder={uiText("personalization.preferredName.placeholder")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function AboutYouCard({
  mode,
  model,
  memoryWhere
}: {
  mode: ThemeMode;
  model: PersonalizationModel;
  /** The path to the memory list ("This project › Memory"), named by the host. */
  memoryWhere: string;
}): JSX.Element {
  const { value, update } = model;
  return (
    <SettingsPaneCard mode={mode} title={uiText("personalization.aboutCard")}>
      <NameField
        mode={mode}
        value={value.preferredName}
        onChange={(preferredName) => update({ preferredName }, { debounce: true })}
      />
      <TextBlock
        mode={mode}
        label={uiText("personalization.aboutUser.label")}
        placeholder={uiText("personalization.aboutUser.placeholder")}
        value={value.aboutUser}
        chips={["role", "tools", "languages"]}
        onChange={(aboutUser) => update({ aboutUser }, { debounce: true })}
      />
      <TextBlock
        mode={mode}
        label={uiText("personalization.instructions.label")}
        placeholder={uiText("personalization.instructions.placeholder")}
        value={value.responseInstructions}
        chips={["skipPreamble", "codeFirst", "askFirst"]}
        onChange={(responseInstructions) => update({ responseInstructions }, { debounce: true })}
      />
      <SettingsToggleRow
        mode={mode}
        label={uiText("personalization.memory.label")}
        detail={uiText("personalization.memory.detail", { where: memoryWhere })}
        checked={value.memory}
        disabled={model.loading}
        onChange={(memory) => update({ memory })}
      />
      <SettingsNote mode={mode}>{uiText("personalization.privacy")}</SettingsNote>
    </SettingsPaneCard>
  );
}
