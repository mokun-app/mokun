/**
 * Step 4: the large, rarely needed tools (the runtime's onboarding choices) with
 * one switch each; Settings › Active tools has every single tool. A switched-off
 * tool is still fetched when a chat needs it. A switch saves at once through the
 * onboarding's settings save.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import {
  groupSummary,
  activeToolGroupTitle,
  isGroupOn,
  readDisabledTools,
  switchingGroup,
  type ActiveToolGroupView
} from "../../domain/active-tools.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  SettingsPaneCard,
  SettingsPaneTitleContext
} from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { activeToolsPath } from "../personalization/paths.js";
import { SettingsToggleRow } from "../settings/settings-controls.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { StepHeading } from "./StepHeading.js";

export function ToolsStep({
  mode,
  deps,
  disabled,
  onDisabledChange
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  disabled: string[];
  onDisabledChange: (disabled: string[]) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [groups, setGroups] = useState<ActiveToolGroupView[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const record = useRef<Record<string, unknown>>({});
  const { loadToolCatalog, settings } = deps;

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadToolCatalog(), settings.load()])
      .then(([catalog, loaded]) => {
        if (cancelled) return;
        record.current = loaded ?? {};
        onDisabledChange(readDisabledTools(record.current));
        if ("groups" in catalog) setGroups(catalog.onboarding);
        else setFailure(catalog.error);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(unknownErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [loadToolCatalog, settings, onDisabledChange]);

  const onSwitch = (group: ActiveToolGroupView, on: boolean): void => {
    const previous = disabled;
    const next = switchingGroup(group, on, disabled);
    record.current = { ...record.current, chatDisabledTools: next };
    onDisabledChange(next);
    setSaveError(null);
    void settings.save(record.current).catch((err: unknown) => {
      record.current = { ...record.current, chatDisabledTools: previous };
      onDisabledChange(previous);
      setSaveError(unknownErrorMessage(err));
    });
  };

  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.tools.title")}
        subtitle={uiText("onboarding.tools.subtitle")}
      />
      <div
        style={{
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 16
        }}
      >
        {saveError ? <InlineError mode={mode}>{saveError}</InlineError> : null}
        {groups ? (
          <SettingsPaneTitleContext.Provider value={uiText("onboarding.tools.title")}>
            <SettingsPaneCard mode={mode} title={uiText("onboarding.tools.title")}>
              {groups.map((group) => (
                <SettingsToggleRow
                  key={group.id}
                  mode={mode}
                  label={activeToolGroupTitle(group)}
                  detail={groupSummary(group) ?? undefined}
                  checked={isGroupOn(group, disabled)}
                  onChange={(on) => onSwitch(group, on)}
                />
              ))}
            </SettingsPaneCard>
          </SettingsPaneTitleContext.Provider>
        ) : failure ? (
          <InlineError mode={mode}>{failure}</InlineError>
        ) : (
          <Spinner size="small" label={uiText("settings.activeTools.loading")} />
        )}
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("onboarding.tools.footnote", { where: activeToolsPath() })}
        </span>
      </div>
    </>
  );
}
