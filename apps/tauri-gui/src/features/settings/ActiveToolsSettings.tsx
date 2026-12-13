/**
 * Settings › Active tools: the chat tools every request sends to the model
 * (Swift `ActiveToolsSettingsSections`). The token total sits in a card titled
 * like the pane, so it has no header; then one card per catalog group with a
 * switch per tool; a switched-off tool stays reachable, the runtime loads it
 * when a chat needs it. The switches are `AppSettings.chatDisabledTools`.
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import {
  activeToolGroupTitle,
  readDisabledTools,
  switchingTool,
  thousandsOfTokens,
  tokenTotals,
  type ActiveToolGroupView
} from "../../domain/active-tools.js";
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
        setSettings(loaded ?? {});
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

  const disabled = readDisabledTools(settings);
  const onSwitch = useCallback(
    (name: string, on: boolean): void => {
      if (!settings) return;
      const previous = settings;
      const next = { ...settings, chatDisabledTools: switchingTool(name, on, disabled) };
      setSettings(next);
      setSaveError(null);
      void save(next).catch((err: unknown) => {
        setSettings(previous);
        setSaveError(unknownErrorMessage(err));
      });
    },
    [settings, disabled, save]
  );

  if (groups && settings) {
    const totals = tokenTotals(groups, disabled);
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
                checked={!disabled.includes(tool.name)}
                onChange={(on) => onSwitch(tool.name, on)}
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
