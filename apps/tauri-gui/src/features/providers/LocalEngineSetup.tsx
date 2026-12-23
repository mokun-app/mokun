/** With no provider set up: the model Mokun suggests, and the ones other apps already downloaded. */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_PROVIDER, usesOtherAppsModels } from "../local-models/local-model-actions.js";
import { LocalModelOfferCard } from "../local-models/LocalModelOfferCard.js";
import { OtherAppsRow } from "../local-models/OtherAppsRow.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { OnboardingList } from "../onboarding/OnboardingRow.js";
import type { SettingsRecord } from "./provider-settings-model.js";

export function LocalEngineSetup({
  mode,
  local,
  settings,
  live
}: {
  mode: ThemeMode;
  local: LocalModels;
  settings: SettingsRecord | null;
  live: { provider: string; model: string | null };
}): JSX.Element {
  const apps = local.library?.otherApps ?? [];
  const use = (id: string): void => void local.use(id);
  return (
    <>
      <LocalModelOfferCard mode={mode} local={local} place="onboarding" onUse={use} />
      {apps.length > 0 ? (
        <OnboardingList mode={mode}>
          <OtherAppsRow
            mode={mode}
            local={local}
            apps={apps}
            inUse={live.provider === LOCAL_ENGINE_PROVIDER ? live.model : null}
            sharesFolder={usesOtherAppsModels(settings)}
            onUse={use}
          />
        </OnboardingList>
      ) : null}
    </>
  );
}
