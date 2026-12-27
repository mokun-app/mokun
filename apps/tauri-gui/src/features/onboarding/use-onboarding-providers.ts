/**
 * The model step's data: the runtime's provider list, the settings record,
 * which cloud providers already hold a key and "Use" on a found local server.
 * What runs locally is `useLocalServers`' to say, not this hook's.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import type { LocalServer } from "../providers/local-servers.js";
import { adoptLocalServer } from "../providers/provider-key-setup.js";
import { liveProviderIdFrom } from "../providers/provider-settings-model.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import type { ChosenModel } from "./onboarding-steps.js";

/** The ChatGPT plan sign-in, then OpenRouter; the rest sit behind "Show all providers". */
export const FEATURED_PROVIDER_IDS = ["chatgpt", "openrouter"] as const;

const isCustomSlot = (entry: ProviderEntry): boolean =>
  entry.id === "custom" || entry.id.startsWith("custom:");

export interface OnboardingProviders {
  loading: boolean;
  failed: boolean;
  cloud: ProviderEntry[];
  /** The "OpenAI-compatible server" row. */
  customServer: ProviderEntry | undefined;
  keyPresent: Record<string, boolean>;
  /** Signed in to the ChatGPT plan with plan usage granted: its models can be fetched. */
  chatgptSignedIn: boolean;
  liveProvider: string;
  /** Docs page of a catalog provider (`lmstudio`, `ollama`), for "How to install". */
  docsUrlFor: (providerId: string) => string | undefined;
  /** Re-reads settings and key presence after a dialog saved. */
  refresh: () => void;
  /** Records a picked model with its provider's display name. */
  choose: (provider: string, model: string) => void;
  /** "Use" on a found server: configure it and make its first model live. */
  adoptServer: (server: LocalServer) => Promise<void>;
}

export function useOnboardingProviders(
  deps: OnboardingDeps,
  onChosen: (model: ChosenModel) => void
): OnboardingProviders {
  const [entries, setEntries] = useState<ProviderEntry[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [keyPresent, setKeyPresent] = useState<Record<string, boolean>>({});
  const [chatgptSignedIn, setChatgptSignedIn] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([deps.providers.list(), deps.settings.load()])
      .then(([list, record]) => {
        if (cancelled) return;
        setEntries(list);
        setSettings(record);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deps.providers, deps.settings, revision]);

  const cloud = useMemo(
    () => entries.filter((entry) => !entry.isLocal && !isCustomSlot(entry)),
    [entries]
  );

  useEffect(() => {
    const bridge = deps.setup.credentials;
    if (!bridge || cloud.length === 0) return;
    const fields = cloud.flatMap((entry) => secretFieldForProvider(entry.id) ?? []);
    let cancelled = false;
    void bridge
      .status(fields)
      .then((statuses) => {
        if (cancelled) return;
        setKeyPresent(Object.fromEntries(statuses.map((status) => [status.key, status.present])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [deps.setup.credentials, cloud, revision]);

  useEffect(() => {
    const plan = deps.providers.chatgptPlan;
    if (!plan) return;
    let cancelled = false;
    void plan
      .status()
      .then((status) => {
        if (!cancelled) setChatgptSignedIn(status.state === "signed_in" && status.planUsageEnabled);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [deps.providers.chatgptPlan, revision]);

  const choose = useCallback(
    (provider: string, model: string) => {
      const providerName = entries.find((entry) => entry.id === provider)?.name;
      onChosen({ provider, model, ...(providerName ? { providerName } : {}) });
    },
    [entries, onChosen]
  );

  const adoptServer = useCallback(
    async (server: LocalServer): Promise<void> => {
      const picked = await adoptLocalServer(deps.setup, server);
      if (picked) choose(picked.providerId, picked.model);
      setRevision((value) => value + 1);
    },
    [deps.setup, choose]
  );
  return {
    loading,
    failed,
    cloud,
    customServer: entries.find((entry) => entry.id === "custom"),
    keyPresent,
    chatgptSignedIn,
    liveProvider: liveProviderIdFrom(settings),
    docsUrlFor: (providerId) => entries.find((entry) => entry.id === providerId)?.docsUrl,
    refresh: () => setRevision((value) => value + 1),
    choose,
    adoptServer
  };
}
