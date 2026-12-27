/**
 * What the Providers pane reads: the provider list and the settings record
 * (loaded once, re-read after a change that moves them), and the connected
 * rows built from the runtime's `connectedProviders`, plus the providers the user
 * just added whose key is still to come.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import type { ProviderEntry } from "./provider-catalog.js";
import { withLocalEngine, withPendingProviders } from "./provider-pane-rows.js";
import type { SettingsRecord } from "./provider-settings-model.js";

export interface ProviderPaneData {
  providers: ProviderEntry[];
  settings: SettingsRecord | null;
  setSettings: (next: SettingsRecord | null) => void;
  /** The newest settings record, also between two renders. */
  latestSettings: () => SettingsRecord | null;
  loading: boolean;
  failed: boolean;
  /** Re-reads the provider list and the settings record. */
  reload: () => Promise<void>;
  rows: ConnectedProviderRow[];
  addPending: (providerId: string) => void;
}

export function useProviderPaneData(
  actions: ProviderActions,
  settingsActions: ProviderSettingsActions,
  connected: ReadonlyArray<ConnectedProviderRow> | null | undefined,
  hasLocalEngine: boolean
): ProviderPaneData {
  const [providers, setProviders] = useState<ProviderEntry[]>([]);
  const [settings, setSettingsState] = useState<SettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const latest = useRef<SettingsRecord | null>(null);

  const setSettings = useCallback((next: SettingsRecord | null) => {
    latest.current = next;
    setSettingsState(next);
  }, []);

  // The caller builds these per render; a reload that followed their identity would run again on
  // every render its own result causes.
  const ports = useRef({ actions, settingsActions });
  ports.current = { actions, settingsActions };

  const reload = useCallback(async (): Promise<void> => {
    try {
      const [entries, record] = await Promise.all([
        ports.current.actions.list(),
        ports.current.settingsActions.load()
      ]);
      setProviders(entries);
      setSettings(record);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [setSettings]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // A runtime that lists a provider has taken over: its row replaces the pending one.
  useEffect(() => {
    if (!connected) return;
    setPending((ids) => {
      const left = ids.filter((id) => !connected.some((row) => row.provider === id));
      return left.length === ids.length ? ids : left;
    });
  }, [connected]);

  const rows = useMemo(
    () =>
      withLocalEngine(
        withPendingProviders(connected ?? [], pending, providers, settings),
        hasLocalEngine
      ),
    [connected, providers, settings, pending, hasLocalEngine]
  );

  return {
    providers,
    settings,
    setSettings,
    latestSettings: () => latest.current,
    // Until the runtime reports which providers are set up there is nothing to show.
    loading: loading || (!connected && !failed),
    failed,
    reload,
    rows,
    addPending: (providerId) =>
      setPending((ids) => (ids.includes(providerId) ? ids : [...ids, providerId]))
  };
}
