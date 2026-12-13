/**
 * Settings segmented choice: one `SettingsRow` (label left, optional detail)
 * with the settings-scale `SegmentedControl` right — Swift
 * `settingsSegmentedRow`. A radiogroup; arrow keys move the selection.
 */

import type { JSX, ReactNode } from "react";
import type { ThemeMode } from "../theme/tokens.js";
import { SegmentedControl } from "./SegmentedControl.js";
import { SettingsRow } from "./SettingsPaneCard.js";

export interface ChoiceOption<T extends string> {
  id: T;
  label: string;
}

export interface ChoiceGroupProps<T extends string> {
  mode: ThemeMode;
  /** Row title and accessible name for the radiogroup. */
  label: string;
  options: ReadonlyArray<ChoiceOption<T>>;
  selected: T;
  onSelect: (id: T) => void;
  /** Swift `SettingsInfoButton` beside the label. */
  info?: ReactNode;
  /** Secondary description under the label. */
  detail?: ReactNode;
  help?: string | undefined;
}

export function ChoiceGroup<T extends string>({
  mode,
  label,
  options,
  selected,
  onSelect,
  info,
  detail,
  help
}: ChoiceGroupProps<T>): JSX.Element {
  return (
    <SettingsRow mode={mode} title={label} info={info} detail={detail} help={help}>
      <SegmentedControl
        mode={mode}
        label={label}
        scale="settings"
        segments={options.map((option) => ({
          value: option.id,
          label: option.label,
          title: option.label
        }))}
        value={selected}
        onChange={onSelect}
      />
    </SettingsRow>
  );
}
