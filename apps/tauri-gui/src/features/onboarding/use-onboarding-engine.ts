/**
 * Mokun's own engine across the steps: it looks for a model from the start,
 * and a download goes on while the user sets up the rest.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { LocalEngineStatus } from "../../domain/local-engine.js";
import {
  LOCAL_ENGINE_NAME,
  LOCAL_ENGINE_PROVIDER,
  usesOtherAppsModels
} from "../local-models/local-model-actions.js";
import { useLocalModels, type LocalModels } from "../local-models/use-local-models.js";
import { liveProviderIdFrom, type SettingsRecord } from "../providers/provider-settings-model.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import type { ChosenModel } from "./onboarding-steps.js";

export interface OnboardingEngine {
  local: LocalModels;
  /** The local model chats run on. */
  inUse: string | null;
  /** The same as a pick for the summary. */
  chosen: ChosenModel | null;
  /** The name of a model on its way. */
  arrivingModel: string | null;
  /** Mokun already offers what other apps downloaded. */
  sharesFolder: boolean;
  /** The user asked for Mokun's own engine although another server leads. */
  preferred: boolean;
  prefer: () => void;
  refresh: () => void;
}

function useSettingsRecord(
  load: () => Promise<SettingsRecord | null>,
  ready: boolean,
  changedWith: unknown
): [SettingsRecord | null, () => void] {
  const [record, setRecord] = useState<SettingsRecord | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    // A failed read keeps what is known; the step itself says when settings cannot be read.
    void load()
      .then((next) => {
        if (!cancelled && next) setRecord(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [load, ready, changedWith, round]);
  return [record, useCallback(() => setRound((value) => value + 1), [])];
}

/** The model chats run on, when Mokun's own engine serves it. */
function localModelInUse(record: SettingsRecord | null): string | null {
  const model = record?.defaultModel;
  return liveProviderIdFrom(record) === LOCAL_ENGINE_PROVIDER && typeof model === "string" && model
    ? model
    : null;
}

export function useOnboardingEngine(
  deps: OnboardingDeps,
  status: LocalEngineStatus | null,
  connectedProviders: ReadonlyArray<ConnectedProviderRow> | null,
  ready: boolean
): OnboardingEngine {
  const [record, refresh] = useSettingsRecord(deps.settings.load, ready, connectedProviders);
  const [preferred, setPreferred] = useState(false);
  const inUse = localModelInUse(record);
  const local = useLocalModels({
    status,
    actions: deps.providers.localModels,
    ports: deps.setup,
    inUse,
    active: ready,
    onSettingsChanged: refresh
  });
  const { offer, library } = local;
  const modelName = library?.models.find((model) => model.id === inUse)?.name;
  const chosen = useMemo(
    () =>
      inUse && modelName
        ? {
            provider: LOCAL_ENGINE_PROVIDER,
            model: inUse,
            providerName: LOCAL_ENGINE_NAME,
            modelName
          }
        : null,
    [inUse, modelName]
  );
  const download = offer?.kind === "downloading" ? offer.download : null;
  return {
    local,
    inUse,
    chosen,
    arrivingModel: download && download.phase !== "failed" ? download.name : null,
    sharesFolder: usesOtherAppsModels(record),
    preferred,
    prefer: () => setPreferred(true),
    refresh
  };
}
