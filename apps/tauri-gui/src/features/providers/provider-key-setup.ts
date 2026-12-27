/**
 * Add-a-key flow for one provider, as plain async steps over the same ports
 * `ProvidersView` uses (settings load/save, the OS credential bridge, the
 * provider actions): store the key, fetch the models it unlocks, enable the
 * checked ones. Onboarding's key dialog is the second host of these steps; the
 * rules (`applyProviderDrafts`, `toggleEnabledModel`) stay in
 * `provider-settings-model.ts`.
 */

import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import {
  planLocalServerUse,
  withServerSlot,
  withoutCustomSlot,
  type ServerSlot
} from "./custom-server.js";
import type { LocalServer } from "./local-servers.js";
import type { ProviderEntry } from "./provider-catalog.js";
import {
  EMPTY_FIELD,
  applyProviderDrafts,
  enabledModelsFrom,
  liveProviderIdFrom,
  newSlotId,
  type EnabledModel,
  type ProviderModelsResult,
  type ProviderTestResult,
  type SettingsRecord
} from "./provider-settings-model.js";
import { changeSettingsRecord, type SettingsRecordPort } from "../settings/save-settings-patch.js";
import { uiText } from "../../i18n/ui-text.js";
import type { SecretChange } from "../../domain/settings-secret-patch.js";

export interface ProviderSetupPorts {
  settings: SettingsRecordPort;
  providers: {
    test: (provider?: string) => Promise<ProviderTestResult>;
    getModels: (provider?: string) => Promise<ProviderModelsResult>;
  };
  credentials: CredentialBridge | null;
  /** Pushes stored secrets to the runtime (native injects them): what it lacks and `change`. */
  syncToRuntime: (change?: SecretChange) => Promise<void>;
  /** Makes `model` of `provider` the one the chats use. */
  chooseModel: (model: string, provider: string) => Promise<boolean>;
}

/** The ports the Providers pane itself needs: settings, the credential store and the runtime sync. */
export type ProviderPanePorts = Pick<
  ProviderSetupPorts,
  "settings" | "credentials" | "syncToRuntime"
>;

/** Writes the key to the OS store and registers the provider with the runtime. */
export async function storeProviderKey(
  ports: ProviderPanePorts,
  entry: Pick<ProviderEntry, "id" | "keyedCredentials" | "defaultBaseUrl"> &
    Partial<Pick<ProviderEntry, "isLocal" | "credentialFields">>,
  key: string
): Promise<void> {
  const field = secretFieldForProvider(entry.id);
  if (!field || !ports.credentials) throw new Error(uiText("providers.view.testFailed"));
  await changeSettingsRecord(
    ports.settings,
    (record) => applyProviderDrafts(record, entry.id, () => EMPTY_FIELD, entry).next
  );
  await ports.credentials.set(field, key.trim());
  await ports.syncToRuntime({ changed: [field] });
}

/** Takes a stored key back: out of the OS store, then out of the runtime. */
export async function forgetProviderKey(ports: ProviderPanePorts, field: string): Promise<void> {
  await ports.credentials?.clear(field);
  await ports.syncToRuntime({ removed: [field] });
}

/** The models the stored key unlocks: the connection test's list, else a plain fetch. */
export async function fetchProviderModels(
  ports: ProviderSetupPorts,
  providerId: string
): Promise<ProviderModelsResult> {
  const tested = await ports.providers.test(providerId);
  if (tested.models && tested.models.length > 0) return { models: tested.models };
  if (!tested.success)
    return { models: [], error: tested.error ?? uiText("providers.view.testFailed") };
  return ports.providers.getModels(providerId);
}

/** The checked models, or the chat model while nothing is saved: adding one must not drop it. */
function seededEnabledModels(record: SettingsRecord): EnabledModel[] {
  const stored = enabledModelsFrom(record);
  if (stored.length > 0) return stored;
  const provider = liveProviderIdFrom(record);
  const model = typeof record.defaultModel === "string" ? record.defaultModel : "";
  return provider && model ? [{ provider, model }] : [];
}

/** `fetched` models of `providerId` become exactly `checked` in the enabled list; other providers stay. */
export function withCheckedModels(
  record: SettingsRecord,
  providerId: string,
  fetched: readonly string[],
  checked: ReadonlySet<string>
): SettingsRecord {
  const known = new Set(fetched);
  const previous = seededEnabledModels(record);
  const own = (model: string): EnabledModel | undefined =>
    previous.find((entry) => entry.provider === providerId && entry.model === model);
  const kept = previous.filter((entry) => entry.provider !== providerId || !known.has(entry.model));
  // A model that stays checked keeps the name and limits the user gave it.
  const added: EnabledModel[] = fetched
    .filter((model) => checked.has(model))
    .map((model) => own(model) ?? { provider: providerId, model });
  return { ...record, enabledModels: [...kept, ...added] };
}

/** Saves the checklist and, when `activate` names a model, makes it the live one. */
export async function enableCheckedModels(
  ports: ProviderSetupPorts,
  providerId: string,
  fetched: readonly string[],
  checked: ReadonlySet<string>,
  activate: string | null
): Promise<void> {
  await changeSettingsRecord(ports.settings, (record) =>
    withCheckedModels(record, providerId, fetched, checked)
  );
  await ports.syncToRuntime();
  if (activate) await ports.chooseModel(activate, providerId);
}

/** Saves an OpenAI-compatible server as a `customProviders[]` slot; returns its provider id. */
export async function saveServerSlot(ports: ProviderSetupPorts, slot: ServerSlot): Promise<string> {
  await changeSettingsRecord(ports.settings, (record) => withServerSlot(record, slot));
  await ports.syncToRuntime();
  return `custom:${slot.id}`;
}

/** Takes a slot back with the models enabled for it, and the key when `clearKey`. */
export async function removeServerSlot(
  ports: ProviderSetupPorts,
  providerId: string,
  clearKey: boolean
): Promise<void> {
  await changeSettingsRecord(ports.settings, (record) => withoutCustomSlot(record, providerId));
  const field = secretFieldForProvider(providerId);
  if (clearKey && field && ports.credentials) await ports.credentials.clear(field);
  await ports.syncToRuntime();
}

/** Points the provider that matches a found server at it (`planLocalServerUse`); returns its id. */
async function pointAtServer(ports: ProviderSetupPorts, server: LocalServer): Promise<string> {
  const slotId = newSlotId();
  let providerId = "";
  await changeSettingsRecord(ports.settings, (record) => {
    const plan = planLocalServerUse(server, record, slotId);
    providerId = plan.providerId;
    return plan.record;
  });
  return providerId;
}

/** Every model the server lists becomes a choice; `live` also moves the chats to it. */
async function enableServerModels(
  ports: ProviderSetupPorts,
  providerId: string,
  models: readonly string[],
  live: string | null
): Promise<void> {
  await enableCheckedModels(ports, providerId, models, new Set(models), live);
}

/**
 * "Use" on a server the runtime found: points the matching provider at it
 * (`planLocalServerUse`), enables its models and makes the first the live one.
 * Null when the server lists no model.
 */
export async function adoptLocalServer(
  ports: ProviderSetupPorts,
  server: LocalServer
): Promise<{ providerId: string; model: string } | null> {
  const model = server.models[0];
  if (!model) return null;
  const providerId = await pointAtServer(ports, server);
  await enableServerModels(ports, providerId, server.models, model);
  return { providerId, model };
}

/**
 * Registers a catalog provider as set up before its key exists (the runtime lists a provider once
 * it is in `providerApiKeys`), so the pane can show it as "Needs an API key".
 */
export async function registerProvider(
  ports: ProviderPanePorts,
  entry: Pick<ProviderEntry, "id" | "keyedCredentials" | "defaultBaseUrl"> &
    Partial<Pick<ProviderEntry, "isLocal">>
): Promise<void> {
  await changeSettingsRecord(
    ports.settings,
    (record) => applyProviderDrafts(record, entry.id, () => EMPTY_FIELD, entry).next
  );
  await ports.syncToRuntime();
}

/**
 * "Connect" on a found server: points the matching provider at it and enables its models. Only when
 * nothing else is set up (`makeLive`) does the first become the live one — an added server never
 * takes the chats away from the model they run on. Null when it cannot be connected.
 */
export async function connectLocalServer(
  ports: ProviderSetupPorts,
  server: LocalServer,
  makeLive: boolean
): Promise<string | null> {
  if (makeLive) return (await adoptLocalServer(ports, server))?.providerId ?? null;
  const providerId = await pointAtServer(ports, server);
  await enableServerModels(ports, providerId, server.models, null);
  return providerId;
}
