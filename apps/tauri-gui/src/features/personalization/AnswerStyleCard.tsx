/**
 * Answer style: length, tone, structure, emoji and answer language — the
 * settings rows both onboarding (step 4) and Settings › Personalization draw.
 */

import type { JSX } from "react";
import {
  ANSWER_LENGTHS,
  ANSWER_TONES,
  type AnswerLength,
  type AnswerTone
} from "../../domain/personalization.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsPickerRow, SettingsToggleRow } from "../settings/settings-controls.js";
import { answerLanguageOptions } from "./answer-languages.js";
import type { PersonalizationModel } from "./use-personalization.js";
import { uiText } from "../../i18n/ui-text.js";

/** A segmented row whose current pick may still be unknown (older runtime). */
function PickRow<T extends string>({
  mode,
  label,
  values,
  titleOf,
  value,
  onPick
}: {
  mode: ThemeMode;
  label: string;
  values: readonly T[];
  titleOf: (value: T) => string;
  value: T | null;
  onPick: (value: T) => void;
}): JSX.Element {
  return (
    <SettingsRow mode={mode} title={label}>
      <SegmentedControl
        mode={mode}
        label={label}
        scale="settings"
        // Without a reported pick nothing is highlighted: the client invents no default.
        value={(value ?? "") as T}
        onChange={onPick}
        segments={values.map((entry) => ({
          value: entry,
          label: titleOf(entry),
          title: titleOf(entry)
        }))}
      />
    </SettingsRow>
  );
}

export function AnswerStyleCard({
  mode,
  model
}: {
  mode: ThemeMode;
  model: PersonalizationModel;
}): JSX.Element {
  const { value, update } = model;
  const disabled = model.loading;
  return (
    <SettingsPaneCard mode={mode} title={uiText("personalization.styleCard")}>
      <PickRow<AnswerLength>
        mode={mode}
        label={uiText("personalization.length.label")}
        values={ANSWER_LENGTHS}
        titleOf={(entry) => uiText(`personalization.length.${entry}`)}
        value={value.length}
        onPick={(length) => update({ length })}
      />
      <PickRow<AnswerTone>
        mode={mode}
        label={uiText("personalization.tone.label")}
        values={ANSWER_TONES}
        titleOf={(entry) => uiText(`personalization.tone.${entry}`)}
        value={value.tone}
        onPick={(tone) => update({ tone })}
      />
      <SettingsToggleRow
        mode={mode}
        label={uiText("personalization.structure.label")}
        detail={uiText("personalization.structure.detail")}
        checked={value.structure === true}
        disabled={disabled}
        onChange={(structure) => update({ structure })}
      />
      <SettingsToggleRow
        mode={mode}
        label={uiText("personalization.emoji.label")}
        detail={uiText("personalization.emoji.detail")}
        checked={value.emoji === true}
        disabled={disabled}
        onChange={(emoji) => update({ emoji })}
      />
      <SettingsPickerRow
        mode={mode}
        label={uiText("personalization.language.label")}
        value={value.language}
        options={answerLanguageOptions(value.language)}
        disabled={disabled}
        onChange={(language) => update({ language })}
      />
    </SettingsPaneCard>
  );
}
