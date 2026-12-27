/**
 * Settings › Active tools: the chat tools every request sends to the model
 * (Swift `ActiveToolsSettingsSections`). The token total sits in a card titled
 * like the pane, so it has no header; then one card per catalog group with a
 * switch per tool; a tool that is off stays reachable, a chat finds it by
 * search. The switches are `AppSettings.chatDisabledTools` and `chatEnabledTools`;
 * what is on and the token totals are the runtime's.
 */

import type { JSX } from "react";
import {
  activeToolGroupTitle,
  isToolOn,
  thousandsOfTokens,
  type ActiveToolCatalogView,
  type ActiveToolGroupView,
  type ActiveToolView
} from "../../domain/active-tools.js";
import { useToolSwitches, type ToolCatalogLoader } from "./use-tool-switches.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsNote, SettingsRow, SettingsToggleRow } from "./settings-controls.js";

export interface ActiveToolsActions {
  loadCatalog: ToolCatalogLoader;
  load: () => Promise<Record<string, unknown> | null>;
  save: (settings: Record<string, unknown>) => Promise<void>;
}

function TokenTotal({
  mode,
  catalog
}: {
  mode: ThemeMode;
  catalog: ActiveToolCatalogView;
}): JSX.Element | null {
  const { tokensOn, tokensAll } = catalog;
  if (tokensOn === undefined || tokensAll === undefined) return null;
  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.categories.activeTools.label")}>
      <SettingsRow mode={mode} title={uiText("settings.activeTools.sentWithEveryChat")}>
        <span
          data-testid="active-tools-total"
          style={{
            ...sizeStyle("body"),
            color: paletteFor(mode).inkSecondary,
            fontVariantNumeric: "tabular-nums"
          }}
        >
          {uiText("settings.activeTools.tokensOfTotal", {
            on: thousandsOfTokens(tokensOn),
            all: thousandsOfTokens(tokensAll)
          })}
        </span>
      </SettingsRow>
    </SettingsPaneCard>
  );
}

function GroupCard({
  mode,
  group,
  pending,
  onSwitch
}: {
  mode: ThemeMode;
  group: ActiveToolGroupView;
  pending: ReadonlyMap<string, boolean>;
  onSwitch: (tool: ActiveToolView, on: boolean) => void;
}): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={activeToolGroupTitle(group)}>
      {group.tools.map((tool) => (
        <SettingsToggleRow
          key={tool.name}
          mode={mode}
          label={tool.name}
          detail={uiText("settings.activeTools.tokens", { count: tool.tokens })}
          checked={isToolOn(tool, pending)}
          onChange={(on) => onSwitch(tool, on)}
        />
      ))}
    </SettingsPaneCard>
  );
}

export function ActiveToolsSettings({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: ActiveToolsActions;
}): JSX.Element {
  const { catalog, failure, saveError, pending, flip } = useToolSwitches(
    actions.loadCatalog,
    actions
  );

  if (catalog) {
    return (
      <>
        {saveError ? <InlineError mode={mode}>{saveError}</InlineError> : null}
        <TokenTotal mode={mode} catalog={catalog} />
        {catalog.groups.map((group) => (
          <GroupCard
            key={group.id}
            mode={mode}
            group={group}
            pending={pending}
            onSwitch={(tool, on) => flip([tool], on)}
          />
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
