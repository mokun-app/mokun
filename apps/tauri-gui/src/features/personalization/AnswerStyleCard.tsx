/**
 * Answer style: length, tone, structure, emoji, answer language and how terse
 * the wording is — everything that shapes an answer's size, on one card.
 */

import type { JSX } from "react";
import {
  ANSWER_LENGTHS,
  ANSWER_TONES,
  type AnswerLength,
  type AnswerTone,
  type TerseLevel
} from "../../domain/personalization.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ChoiceGroup } from "../../ui/primitives/ChoiceGroup.js";
import {
  SettingsInfoGlyph,
  SettingsPickerRow,
  SettingsToggleRow
} from "../settings/settings-controls.js";
import { TERSE_ANSWERS_FIELD } from "../settings/settings-shared-fields.js";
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

function TerseRow({
  mode,
  value,
  onPick
}: {
  mode: ThemeMode;
  value: TerseLevel | null;
  onPick: (value: TerseLevel) => void;
}): JSX.Element {
  const { control, label, info } = TERSE_ANSWERS_FIELD;
  if (control.kind !== "segmented") throw new Error("Terse answers is a segmented field");
  return (
    <ChoiceGroup
      mode={mode}
      label={label}
      options={control.options.map((option) => ({ id: option.value, label: option.label }))}
      selected={value ?? control.options[0]?.value ?? ""}
      onSelect={(next) => onPick(next as TerseLevel)}
      info={
        info ? (
          <SettingsInfoGlyph mode={mode} title={info.title} sections={info.sections} />
        ) : undefined
      }
    />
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
      <TerseRow mode={mode} value={value.terse} onPick={(terse) => update({ terse })} />
    </SettingsPaneCard>
  );
}
