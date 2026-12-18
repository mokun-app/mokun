/**
 * General › Language: the UI language picker. Each language shows in its own
 * name, so it is findable from any UI language; a pick applies at the next launch.
 */

import { useState, type JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsPickerRow } from "./settings-controls.js";
import { launchUiLanguageChoice, uiText } from "../../i18n/ui-text.js";
import {
  SHIPPED_UI_LOCALES,
  readUiLanguageChoice,
  uiLanguageEndonym,
  writeUiLanguageChoice,
  type UiLanguageChoice
} from "../../i18n/ui-locales.js";

const LANGUAGE_OPTIONS: ReadonlyArray<PopupMenuOption<UiLanguageChoice>> = [
  { value: "system", label: uiText("settings.appearance.languageSystem") },
  ...SHIPPED_UI_LOCALES.map((locale) => ({ value: locale, label: uiLanguageEndonym(locale) }))
];

export function LanguageRow({ mode }: { mode: ThemeMode }): JSX.Element {
  const [language, setLanguage] = useState<UiLanguageChoice>(() => readUiLanguageChoice());
  return (
    <SettingsPickerRow
      mode={mode}
      label={uiText("settings.appearance.language")}
      detail={
        language === launchUiLanguageChoice
          ? undefined
          : uiText("settings.appearance.languageRestart")
      }
      value={language}
      options={LANGUAGE_OPTIONS}
      onChange={(choice) => {
        writeUiLanguageChoice(choice);
        setLanguage(choice);
      }}
    />
  );
}
