/** Settings › Providers › Mokun › Expert settings: an engine file of the user's own. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Disclosure } from "../../ui/primitives/Disclosure.js";
import { SettingsCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { LocalModels } from "../local-models/use-local-models.js";

export function LocalEngineExpertSettings({
  mode,
  local
}: {
  mode: ThemeMode;
  local: LocalModels;
}): JSX.Element {
  const engine = local.library?.engine;
  const busy = local.busyId !== null;
  const detail = !engine
    ? uiText("localModels.engineFile.bundled")
    : engine.found
      ? engine.path
      : uiText("localModels.engineFile.gone", { path: engine.path });
  return (
    // A file that is gone stops every local model, so it does not hide.
    <Disclosure
      mode={mode}
      title={uiText("localModels.customize.expert")}
      startsOpen={engine?.found === false}
    >
      <SettingsCard mode={mode}>
        <SettingsRow mode={mode} title={uiText("localModels.engineFile.title")} detail={detail}>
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
      </SettingsCard>
    </Disclosure>
  );
}
