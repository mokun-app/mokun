/** "Folders and engine" of Mokun's own models: where the files are kept and which program runs them. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { diskSize, engineGoneText, fileName } from "../local-models/local-model-text.js";
import { HubAccountSection } from "../local-models/HubAccess.js";
import { LocalPageHeader } from "../local-models/LocalPageHeader.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { LocalModelFolders } from "./LocalModelFolders.js";
import type { SettingsRecord } from "./provider-settings-model.js";

function EngineSection({ mode, local }: { mode: ThemeMode; local: LocalModels }): JSX.Element {
  const engine = local.library?.engine;
  const busy = local.busyId !== null;
  const savedBytes = local.library?.savedBytes ?? 0;
  const detail = !engine
    ? uiText("localModels.engineFile.hint")
    : engine.found
      ? engine.path
      : engineGoneText(engine.path);
  return (
    <SettingsPaneCard mode={mode} title={uiText("localModels.engineFile.title")}>
      <SettingsRow
        mode={mode}
        title={engine ? fileName(engine.path) : uiText("localModels.engineFile.bundled")}
        detail={detail}
      >
        {engine ? (
          <ToolbarButton
            mode={mode}
            label={uiText("localModels.engineFile.reset")}
            glyph="arrow-u-up-left"
            disabled={busy}
            onClick={local.useOwnEngine}
          />
        ) : null}
        <Button mode={mode} size="compact" disabled={busy} onClick={local.chooseEngineFile}>
          {uiText("localModels.engineFile.choose")}
        </Button>
      </SettingsRow>
      {savedBytes > 0 ? (
        <SettingsRow
          mode={mode}
          title={uiText("localModels.engineFile.saved")}
          detail={uiText("localModels.engineFile.savedDetail", { size: diskSize(savedBytes) })}
        >
          <Button mode={mode} size="compact" disabled={busy} onClick={local.clearSaved}>
            {uiText("localModels.engineFile.savedDelete")}
          </Button>
        </SettingsRow>
      ) : null}
    </SettingsPaneCard>
  );
}

export function LocalEngineFoldersPage({
  mode,
  local,
  settings,
  onBack
}: {
  mode: ThemeMode;
  local: LocalModels;
  settings: SettingsRecord | null;
  onBack: () => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28, paddingTop: 8 }}>
      <LocalPageHeader
        mode={mode}
        title={uiText("localModels.folders.pageTitle")}
        onBack={onBack}
      />
      <LocalModelFolders mode={mode} local={local} settings={settings} />
      <HubAccountSection mode={mode} local={local} />
      <EngineSection mode={mode} local={local} />
      {local.error ? (
        <InlineError mode={mode} size="body">
          {local.error}
        </InlineError>
      ) : null}
    </div>
  );
}
