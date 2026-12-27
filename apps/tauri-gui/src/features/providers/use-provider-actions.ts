/**
 * The commands of the Providers pane that reach beyond the settings record:
 * storing a key and checking it at once, "Check again", adding a provider
 * (register, connect a found server, a new custom endpoint) and removing one
 * (the runtime's `removeProvider`, then its stored key). Each says what it did
 * to screen readers.
 */

import { useEffect, useMemo, useState } from "react";
import { needsAddress } from "./provider-pane-rows.js";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import type { Announcer } from "./Announcer.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import type { ProviderEntry } from "./provider-catalog.js";
import {
  connectLocalServer,
  registerProvider,
  storeProviderKey,
  type ProviderSetupPorts
} from "./provider-key-setup.js";
import type { LocalServer } from "./local-servers.js";
import { changeSettingsRecord } from "../settings/save-settings-patch.js";
import { appendCustomSlot, newSlotId } from "./provider-settings-model.js";
import type { ProviderModelsState } from "./use-provider-models.js";
import type { ProviderPaneData } from "./use-provider-pane-data.js";
import type { SecretChange } from "../../domain/settings-secret-patch.js";

export interface ProviderCommands {
  /** Whether the credential store holds a key for this provider. */
  keySaved: (providerId: string) => boolean;
  keyBusy: boolean;
  keyError: string | null;
  saveKey: (entry: ProviderEntry, key: string) => void;
  checking: boolean;
  checkError: string | null;
  check: (entry: ProviderEntry) => void;
  /** Sets a catalog provider up (the pane then asks for its key or sign-in). */
  register: (entry: ProviderEntry) => Promise<void>;
  /** "Connect" on a found server; the provider id it now lives under. */
  connectServer: (server: LocalServer, makeLive: boolean) => Promise<string | null>;
  /** A new custom endpoint; its provider id. */
  addCustom: () => Promise<string>;
  /** Deletes the key, then asks the runtime to drop the provider; where chats go on, when it moved. */
  remove: (entry: ProviderEntry) => Promise<{ provider: string; model: string } | null>;
  canRemove: boolean;
}

/** Which providers the credential store holds a key for, read for the selected one. */
function useKeyPresence(
  bridge: CredentialBridge | null,
  selectedId: string | null
): [Record<string, boolean>, (field: string, present: boolean) => void] {
  const [present, setPresent] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const field = selectedId ? secretFieldForProvider(selectedId) : null;
    if (!bridge || !field) return;
    let cancelled = false;
    void bridge
      .status([field])
      .then((statuses) => {
        if (cancelled) return;
        setPresent((prev) => ({
          ...prev,
          ...Object.fromEntries(statuses.map((status) => [status.key, status.present]))
        }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bridge, selectedId]);
  return [present, (field, value) => setPresent((prev) => ({ ...prev, [field]: value }))];
}

/** One attempt per provider: what went wrong with one is not said about the next one selected. */
interface Attempt {
  busy: boolean;
  error: string | null;
}

function useAttempts(selectedId: string | null): [Attempt, (id: string, next: Attempt) => void] {
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const shown = (selectedId && attempts[selectedId]) || { busy: false, error: null };
  return [shown, (id, next) => setAttempts((prev) => ({ ...prev, [id]: next }))];
}

/** Asks the provider with the stored key and says what it answered; the failure, if any. */
async function testSavedKey(
  actions: ProviderActions,
  models: ProviderModelsState,
  announcer: Announcer,
  entry: ProviderEntry
): Promise<string | null> {
  const result = await actions.test(entry.id);
  if (result.models?.length) models.adopt(entry.id, result.models);
  if (result.success) {
    announcer.announce(
      uiText("providerPane.announce.keyWorks", {
        name: entry.name,
        count: result.models?.length ?? 0
      })
    );
    return null;
  }
  announcer.announce(uiText("providerPane.announce.keyRejected", { name: entry.name }), true);
  return result.error ?? uiText("providers.view.testFailed");
}

export function useProviderCommands(input: {
  actions: ProviderActions;
  settingsActions: ProviderSettingsActions;
  credentialBridge: CredentialBridge | null;
  data: ProviderPaneData;
  models: ProviderModelsState;
  selectedId: string | null;
  announcer: Announcer;
  onChanged: (change?: SecretChange) => void;
}): ProviderCommands {
  const { actions, settingsActions, credentialBridge, data, models, announcer, onChanged } = input;
  const [present, setPresent] = useKeyPresence(credentialBridge, input.selectedId);
  const [keyAttempt, setKeyAttempt] = useAttempts(input.selectedId);
  const [checkAttempt, setCheckAttempt] = useAttempts(input.selectedId);

  const ports = useMemo<ProviderSetupPorts>(
    () => ({
      settings: settingsActions,
      providers: actions,
      credentials: credentialBridge,
      syncToRuntime: async (change) => onChanged(change),
      chooseModel: actions.chooseModel ?? (async () => false)
    }),
    [settingsActions, actions, credentialBridge, onChanged]
  );

  return {
    keySaved: (providerId) => present[secretFieldForProvider(providerId) ?? ""] === true,
    keyBusy: keyAttempt.busy,
    keyError: keyAttempt.error,
    saveKey: (entry, key) => {
      setKeyAttempt(entry.id, { busy: true, error: null });
      void (async () => {
        let failure: string | null = null;
        try {
          await storeProviderKey(ports, entry, key);
          const field = secretFieldForProvider(entry.id);
          if (field) setPresent(field, true);
          // A key alone reaches nothing while the address is still to come.
          if (!needsAddress(entry.id, data.settings)) {
            failure = await testSavedKey(actions, models, announcer, entry);
          }
          await data.reload();
        } catch (error) {
          failure = unknownErrorMessage(error);
          announcer.announce(failure, true);
        }
        setKeyAttempt(entry.id, { busy: false, error: failure });
      })();
    },
    checking: checkAttempt.busy,
    checkError: checkAttempt.error,
    check: (entry) => {
      setCheckAttempt(entry.id, { busy: true, error: null });
      void actions
        .getModels(entry.id)
        .then((result) => {
          if (!result.error && result.models.length > 0) models.adopt(entry.id, result.models);
          setCheckAttempt(entry.id, { busy: false, error: result.error ?? null });
          if (result.error) announcer.announce(`${entry.name}: ${result.error}`, true);
          else
            announcer.announce(
              uiText("providerPane.announce.reachable", {
                name: entry.name,
                count: result.models.length
              })
            );
        })
        .catch((error: unknown) =>
          setCheckAttempt(entry.id, { busy: false, error: unknownErrorMessage(error) })
        );
    },
    register: async (entry) => {
      // A plan signs in on its own page; only a provider with a key (or an address) is saved first.
      if (!entry.signIn) await registerProvider(ports, entry);
      data.addPending(entry.id);
      await data.reload();
    },
    connectServer: async (server, makeLive) => {
      const providerId = await connectLocalServer(ports, server, makeLive);
      if (providerId) data.addPending(providerId);
      await data.reload();
      return providerId;
    },
    addCustom: async () => {
      const id = newSlotId();
      await changeSettingsRecord(settingsActions, (record) => appendCustomSlot(record, id));
      onChanged();
      data.addPending(`custom:${id}`);
      await data.reload();
      return `custom:${id}`;
    },
    remove: async (entry) => {
      // The key goes only once the runtime dropped the provider: a refused removal keeps both.
      const result = await actions.removeProvider?.(entry.id);
      const field = secretFieldForProvider(entry.id);
      if (field && credentialBridge) await credentialBridge.clear(field);
      onChanged();
      await data.reload();
      announcer.announce(uiText("providerPane.announce.removed", { name: entry.name }));
      return result?.switchedTo ?? null;
    },
    canRemove: actions.removeProvider !== undefined
  };
}
