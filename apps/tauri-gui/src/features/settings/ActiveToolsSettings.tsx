/**
 * Settings › Active tools: the chat tools every request sends to the model
 * (Swift `ActiveToolsSettingsSections`). The token total sits in a card titled
 * like the pane, so it has no header; then one card per catalog group with a
 * switch per tool; a tool that is off stays reachable, a chat finds it by
 * search. The switches are `AppSettings.chatDisabledTools` and `chatEnabledTools`.
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import {
  activeToolGroupTitle,
  isToolOn,
  readToolSwitches,
  switchingTool,
  thousandsOfTokens,
  tokenTotals,
  withToolSwitches,
  type ActiveToolGroupView,
  type ActiveToolView
} from "../../domain/active-tools.js";
import { saveSettingsPatch } from "./save-settings-patch.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsNote, SettingsRow, SettingsToggleRow } from "./settings-controls.js";

export interface ActiveToolsActions {
  loadCatalog: () => Promise<{ groups: ActiveToolGroupView[] } | { error: string }>;
  load: () => Promise<Record<string, unknown> | null>;
  save: (settings: Record<string, unknown>) => Promise<void>;
}

export function ActiveToolsSettings({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: ActiveToolsActions;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [groups, setGroups] = useState<ActiveToolGroupView[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { loadCatalog, load, save } = actions;

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadCatalog(), load()])
      .then(([catalog, loaded]) => {
        if (cancelled) return;
        // Without the stored record a switch has nothing to save over.
        if (!loaded) {
          setFailure(uiText("settings.generic.noRecord"));
          return;
        }
        setSettings(loaded);
        if ("groups" in catalog) setGroups(catalog.groups);
        else setFailure(catalog.error);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(unknownErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [loadCatalog, load]);

  const switches = readToolSwitches(settings);
  const onSwitch = useCallback(
    (tool: ActiveToolView, on: boolean): void => {
      if (!settings) return;
      const previous = settings;
      const changed = switchingTool(tool, on, readToolSwitches(settings));
      const next = withToolSwitches(settings, changed);
      setSettings(next);
      setSaveError(null);
      void saveSettingsPatch({ load, save }, withToolSwitches({}, changed)).catch(
        (err: unknown) => {
          setSettings(previous);
          setSaveError(unknownErrorMessage(err));
        }
      );
    },
    [settings, load, save]
  );

  if (groups && settings) {
    const totals = tokenTotals(groups, switches);
    return (
      <>
        {saveError ? <InlineError mode={mode}>{saveError}</InlineError> : null}
        <SettingsPaneCard mode={mode} title={uiText("settings.categories.activeTools.label")}>
          <SettingsRow mode={mode} title={uiText("settings.activeTools.sentWithEveryChat")}>
            <span
              data-testid="active-tools-total"
              style={{
                ...sizeStyle("body"),
                color: palette.inkSecondary,
                fontVariantNumeric: "tabular-nums"
              }}
            >
              {uiText("settings.activeTools.tokensOfTotal", {
                on: thousandsOfTokens(totals.on),
                all: thousandsOfTokens(totals.all)
              })}
            </span>
          </SettingsRow>
        </SettingsPaneCard>
        {groups.map((group) => (
          <SettingsPaneCard key={group.id} mode={mode} title={activeToolGroupTitle(group)}>
            {group.tools.map((tool) => (
              <SettingsToggleRow
                key={tool.name}
                mode={mode}
                label={tool.name}
                detail={uiText("settings.activeTools.tokens", { count: tool.tokens })}
                checked={isToolOn(tool, switches)}
                onChange={(on) => onSwitch(tool, on)}
              />
            ))}
          </SettingsPaneCard>
        ))}
      </>
    );
  }
  if (failure) {
    return (
      <SettingsPaneCard mode={mode} title={uiText("settings.categories.activeTools.label")}>
        <SettingsNote mode={mode}>{failure}</SettingsNote>
      </SettingsPaneCard>
    );
  }
  return <Spinner size="small" label={uiText("settings.activeTools.loading")} />;
}
