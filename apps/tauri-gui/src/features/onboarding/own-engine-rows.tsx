/** The rows of Mokun's own engine in the "On this computer" column, and which card leads the step. */

import type { ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_NAME, LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import type { LocalModelOffer } from "../local-models/local-model-offer.js";
import { OtherAppsRow } from "../local-models/OtherAppsRow.js";
import type { LocalServer } from "../providers/local-servers.js";
import { ServerMark } from "./LocalServersColumn.js";
import { OnboardingRow } from "./OnboardingRow.js";
import type { OnboardingEngine } from "./use-onboarding-engine.js";

/** Mokun's own engine takes the lead from a running server once it was asked for or has work to show. */
export function engineLeads({ local, preferred }: OnboardingEngine): boolean {
  const { offer } = local;
  return preferred || offer?.kind === "downloading" || (offer?.kind === "installed" && offer.inUse);
}

function engineDetail(offer: LocalModelOffer | null): string | null {
  switch (offer?.kind) {
    case "suggested":
      return uiText("localModels.offer.noOtherApp");
    case "installed":
      return offer.model.name;
    default:
      return null;
  }
}

export function ownEngineRows({
  mode,
  engine,
  servers,
  serverLeads,
  onUse
}: {
  mode: ThemeMode;
  engine: OnboardingEngine;
  servers: readonly LocalServer[];
  /** Another server has the card, so the engine gets a row. */
  serverLeads: boolean;
  onUse: (id: string) => void;
}): ReactNode[] {
  const { local } = engine;
  const detail = serverLeads ? engineDetail(local.offer) : null;
  // A running LM Studio serves the same models itself.
  const served = servers.some(
    (server) => server.kind === "lmstudio" && server.status === "running"
  );
  const apps = (local.library?.otherApps ?? []).filter(
    (app) => !(served && app.source === "lmstudio")
  );
  return [
    detail ? (
      <OnboardingRow
        key="engine"
        mode={mode}
        leading={<ServerMark kind={LOCAL_ENGINE_PROVIDER} size={iconSizes.empty} />}
        title={LOCAL_ENGINE_NAME}
        detail={detail}
        trailing={
          <Button mode={mode} size="compact" onClick={engine.prefer}>
            {uiText("localModels.offer.setUp")}
          </Button>
        }
      />
    ) : null,
    apps.length > 0 ? (
      <OtherAppsRow
        key="apps"
        mode={mode}
        local={local}
        apps={apps}
        inUse={engine.inUse}
        sharesFolder={engine.sharesFolder}
        onUse={onUse}
      />
    ) : null
  ];
}
