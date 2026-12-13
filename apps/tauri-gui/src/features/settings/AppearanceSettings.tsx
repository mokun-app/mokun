/**
 * Appearance controls shared by the shell and runtime settings. The layout
 * mirrors Swift `SettingsView+VoiceAppearance.swift`: theme, chat typography,
 * UI language, token visibility, reveal mode, tool detail, the desk pet and
 * the online place lookup live in one card; desktop-only sections (`children`) follow it.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ThemePreference } from "../../application/app-shell-store.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ChoiceGroup, type ChoiceOption } from "../../ui/primitives/ChoiceGroup.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SettingsPickerRow, SettingsToggleRow, SettingsStepperRow } from "./settings-controls.js";
import type { GenericSettingsActions } from "./GenericSettingsSection.js";
import {
  DEFAULT_CHAT_FONT_SIZE,
  getChatAppearancePrefs,
  hydrateChatAppearancePrefs,
  patchChatAppearancePrefs,
  type StreamRevealMode,
  type ToolDensity
} from "../chat/chat-appearance-prefs.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { launchUiLanguageChoice, uiText } from "../../i18n/ui-text.js";
import {
  SHIPPED_UI_LOCALES,
  readUiLanguageChoice,
  uiLanguageEndonym,
  writeUiLanguageChoice,
  type UiLanguageChoice
} from "../../i18n/ui-locales.js";
import type { PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface AppearanceSettingsProps {
  mode: ThemeMode;
  themePreference: ThemePreference;
  onSelectTheme: (preference: ThemePreference) => void;
  /** Runtime-backed appearance settings; optional for isolated component use. */
  settingsActions?: GenericSettingsActions;
  /** Desktop-only rows appended to the pane (inspector policy). */
  children?: ReactNode;
}

interface AppearanceValues {
  chatFontSize: number;
  showTokenCounts: boolean;
  chatStreamRevealMode: StreamRevealMode;
  chatToolDensity: ToolDensity;
  companionPetEnabled: boolean;
  mapLookupOnline: boolean;
}

const OPTIONS: ReadonlyArray<ChoiceOption<ThemePreference>> = [
  { id: "system", label: uiText("settings.appearance.system") },
  { id: "light", label: uiText("settings.appearance.light") },
  { id: "dark", label: uiText("settings.appearance.dark") }
];

const REVEAL_OPTIONS: ReadonlyArray<ChoiceOption<StreamRevealMode>> = [
  { id: "smooth", label: uiText("settings.appearance.smooth") },
  { id: "instant", label: uiText("settings.appearance.instant") }
];

const DENSITY_OPTIONS: ReadonlyArray<ChoiceOption<ToolDensity>> = [
  { id: "compact", label: uiText("settings.appearance.compact") },
  { id: "standard", label: uiText("settings.appearance.standard") },
  { id: "detailed", label: uiText("settings.appearance.detailed") }
];

// Each language in its own name, so it is findable from any UI language.
const LANGUAGE_OPTIONS: ReadonlyArray<PopupMenuOption<UiLanguageChoice>> = [
  { value: "system", label: uiText("settings.appearance.languageSystem") },
  ...SHIPPED_UI_LOCALES.map((locale) => ({ value: locale, label: uiLanguageEndonym(locale) }))
];

const DEFAULT_VALUES: AppearanceValues = {
  chatFontSize: DEFAULT_CHAT_FONT_SIZE,
  showTokenCounts: true,
  chatStreamRevealMode: "smooth",
  chatToolDensity: "standard",
  companionPetEnabled: false,
  mapLookupOnline: true
};

function loadedValues(settings: Record<string, unknown>): Partial<AppearanceValues> {
  const next: Partial<AppearanceValues> = {};
  if (typeof settings.showTokenCounts === "boolean") {
    next.showTokenCounts = settings.showTokenCounts;
  }
  if (settings.chatStreamRevealMode === "instant" || settings.chatStreamRevealMode === "smooth") {
    next.chatStreamRevealMode = settings.chatStreamRevealMode;
  }
  return next;
}

/** The values the local mirror (`chat-appearance-prefs`) owns. */
function localPrefValues(): Omit<AppearanceValues, "showTokenCounts"> {
  const prefs = getChatAppearancePrefs();
  return {
    chatFontSize: prefs.chatFontSize,
    chatStreamRevealMode: prefs.chatStreamRevealMode,
    chatToolDensity: prefs.chatToolDensity,
    companionPetEnabled: prefs.companionPetEnabled,
    mapLookupOnline: prefs.mapLookupOnline
  };
}

export function AppearanceSettings({
  mode,
  themePreference,
  onSelectTheme,
  settingsActions,
  children
}: AppearanceSettingsProps): JSX.Element {
  const [values, setValues] = useState<AppearanceValues>(() => ({
    ...DEFAULT_VALUES,
    ...localPrefValues()
  }));
  const [language, setLanguage] = useState<UiLanguageChoice>(() => readUiLanguageChoice());
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = settingsActions?.load;

  useEffect(() => {
    if (!load) return;
    let cancelled = false;
    void load()
      .then((loaded) => {
        if (cancelled || !loaded) return;
        setSettings(loaded);
        hydrateChatAppearancePrefs(loaded);
        setValues((current) => ({ ...current, ...loadedValues(loaded), ...localPrefValues() }));
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const commit = (patch: Record<string, unknown>): void => {
    if (!settingsActions?.save) return;
    const next = { ...(settings ?? {}), ...patch };
    setSettings(next);
    setError(null);
    void settingsActions.save(next).catch((reason: unknown) => {
      setError(unknownErrorMessage(reason));
    });
  };

  const selectTheme = (preference: ThemePreference): void => {
    onSelectTheme(preference);
    commit({ themeId: preference });
  };

  const setLocalToggle = (key: "companionPetEnabled" | "mapLookupOnline", on: boolean): void => {
    patchChatAppearancePrefs({ [key]: on });
    setValues((current) => ({ ...current, [key]: on }));
    commit({ [key]: on });
  };

  const setFontSize = (fontSize: number): void => {
    const prefs = patchChatAppearancePrefs({ chatFontSize: fontSize });
    setValues((current) => ({ ...current, chatFontSize: prefs.chatFontSize }));
  };

  const selectLanguage = (choice: UiLanguageChoice): void => {
    writeUiLanguageChoice(choice);
    setLanguage(choice);
  };

  const setDensity = (density: ToolDensity): void => {
    patchChatAppearancePrefs({ chatToolDensity: density });
    setValues((current) => ({ ...current, chatToolDensity: density }));
  };

  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("settings.appearance.title")}>
        <ChoiceGroup
          mode={mode}
          label={uiText("settings.appearance.theme")}
          options={OPTIONS}
          selected={themePreference}
          onSelect={selectTheme}
        />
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
          onChange={selectLanguage}
        />
        <SettingsStepperRow
          mode={mode}
          label={uiText("settings.appearance.textSize")}
          value={values.chatFontSize}
          min={11}
          max={22}
          format={(size) => `${size} pt`}
          onChange={setFontSize}
        />
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.appearance.tokenUsage")}
          detail={uiText("settings.appearance.tokenUsageDetail")}
          checked={values.showTokenCounts}
          onChange={(showTokenCounts) => {
            setValues((current) => ({ ...current, showTokenCounts }));
            commit({ showTokenCounts });
          }}
        />
        <ChoiceGroup
          mode={mode}
          label={uiText("settings.appearance.reveal")}
          options={REVEAL_OPTIONS}
          selected={values.chatStreamRevealMode}
          onSelect={(chatStreamRevealMode) => {
            patchChatAppearancePrefs({ chatStreamRevealMode });
            setValues((current) => ({ ...current, chatStreamRevealMode }));
            commit({ chatStreamRevealMode });
          }}
        />
        <ChoiceGroup
          mode={mode}
          label={uiText("settings.appearance.toolSteps")}
          options={DENSITY_OPTIONS}
          selected={values.chatToolDensity}
          onSelect={setDensity}
        />
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.appearance.pet")}
          detail={uiText("settings.appearance.petDetail")}
          checked={values.companionPetEnabled}
          onChange={(on) => setLocalToggle("companionPetEnabled", on)}
        />
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.appearance.mapLookup")}
          detail={uiText("settings.appearance.mapLookupDetail")}
          checked={values.mapLookupOnline}
          onChange={(on) => setLocalToggle("mapLookupOnline", on)}
        />
        {error ? (
          <InlineError mode={mode} size="body">
            {error}
          </InlineError>
        ) : null}
      </SettingsPaneCard>
      {children}
    </>
  );
}
