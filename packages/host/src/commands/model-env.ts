// The models of the providers set up in the app, read without booting a runtime
// and without writing: what `mokun models …` and `mokun images inspect` see.

import {
  CapabilityRegistry,
  ModelDiscoveryService,
  ModelSelectionStore,
  ReplayRedactor,
  RoleGatewayRegistry,
  UnselectedProviderGateway,
  buildConnectedProviders,
  chatgptPlanSession,
  createGateway,
  createProviderKeyVault,
  declareEnabledModelOverrides,
  defaultProviderId,
  defaultSettings,
  enabledModelsForPicker,
  loadGlobalProviderSettings,
  loadProjectSettings,
  mergeGlobalProviderSettings,
  noteSuppressedError,
  providerApiKeyOf,
  providerLabelOf,
  resolveSettingsWithGlobalProvider,
  saveGlobalProviderSettings,
  sharedSealingStore,
  unknownErrorMessage,
  withStoredProviderKeys,
  type AppSettings,
  type ConnectedProviderRow,
  type ModelCatalog
} from "@mokun/runtime";
import path from "node:path";

import { resolveModelName, type ModelName } from "./model-name.js";

/** A provider's own error text, cleared of anything key-like. */
const redact = (text: string): string => new ReplayRedactor().redact(text);

export interface ProviderListing {
  models: ModelCatalog["models"];
  /** Why the provider could not be asked. */
  error?: string;
}

export interface ModelCommandEnv {
  /** The app's default provider and model; either is empty when none is chosen. */
  defaultPick: ModelName;
  providers: readonly Pick<ConnectedProviderRow, "provider" | "label" | "credential">[];
  /** The models checked for the chat menu. */
  checked: readonly ModelName[];
  list(provider: string): Promise<ProviderListing>;
  setDefault(pick: ModelName): Promise<void>;
  capabilityRegistry: CapabilityRegistry;
}

/** `name` as `mokun -m` reads it. */
export function resolveEnvModel(
  env: ModelCommandEnv,
  name: string
): Promise<ModelName | { error: string }> {
  return resolveModelName(name, env.checked, async () => {
    const { provider } = env.defaultPick;
    const listing = provider ? await env.list(provider) : { models: [] };
    return { provider, models: listing.models.map((model) => model.id) };
  });
}

/** The settings a runtime of this folder would boot with; nothing is migrated or written. */
function readSettings(configDir: string, workspaceRoot: string): AppSettings {
  return mergeGlobalProviderSettings(
    { ...defaultSettings, ...loadProjectSettings(workspaceRoot, configDir) },
    loadGlobalProviderSettings(configDir)
  );
}

async function withKeys(configDir: string, settings: AppSettings): Promise<AppSettings> {
  const vault = createProviderKeyVault({ configDir, store: () => sharedSealingStore(configDir) });
  return withStoredProviderKeys(settings, await vault.all());
}

function bootGateway(settings: AppSettings): ReturnType<typeof createGateway> {
  try {
    return createGateway(settings);
  } catch (error) {
    noteSuppressedError("model-env.bootGateway", error, "probe");
    return new UnselectedProviderGateway();
  }
}

function providerRows(
  settings: AppSettings,
  discovery: ModelDiscoveryService
): ModelCommandEnv["providers"] {
  const rows = buildConnectedProviders(
    settings,
    {
      keyOf: (provider) => providerApiKeyOf(settings, provider),
      rejected: () => false,
      plan: () => chatgptPlanSession().credentialState() ?? "unknown",
      keysPending: false
    },
    (provider) => discovery.endpointOf(provider)
  );
  const live = defaultProviderId(settings);
  if (!live || rows.some((row) => row.provider === live)) return rows;
  return [
    { provider: live, label: providerLabelOf(settings, live), credential: "notRequired" },
    ...rows
  ];
}

/** Writes the app default the way a runtime stores it; a running app reads it with its next save. */
async function storeDefault(
  configDir: string,
  workspaceRoot: string,
  pick: ModelName
): Promise<void> {
  const settings = resolveSettingsWithGlobalProvider(configDir, {
    ...defaultSettings,
    ...loadProjectSettings(workspaceRoot, configDir)
  });
  saveGlobalProviderSettings(configDir, {
    ...settings,
    provider: pick.provider,
    defaultModel: pick.model
  });
  await new ModelSelectionStore(path.join(configDir, "model-selection.json"), "").setDefaultModel(
    pick.model
  );
}

export async function openModelCommandEnv(
  configDir: string,
  workspaceRoot: string = process.cwd()
): Promise<ModelCommandEnv> {
  const settings = await withKeys(configDir, readSettings(configDir, workspaceRoot));
  declareEnabledModelOverrides(settings);
  const gateway = bootGateway(settings);
  const gateways = new RoleGatewayRegistry(
    () => settings,
    () => gateway
  );
  // No cache file: listing never writes the app's catalog.
  const discovery = new ModelDiscoveryService({
    resolveGateway: (provider) => gateways.gatewayForProvider(provider),
    defaultProvider: () => defaultProviderId(settings)
  });
  return {
    defaultPick: { provider: defaultProviderId(settings), model: settings.defaultModel ?? "" },
    providers: providerRows(settings, discovery),
    checked: enabledModelsForPicker(settings),
    list: async (provider) => {
      try {
        const outcome = await discovery.refresh(provider, "explicit");
        return {
          models: outcome.catalog?.models ?? [],
          ...(outcome.error ? { error: redact(outcome.error) } : {})
        };
      } catch (error) {
        return { models: [], error: redact(unknownErrorMessage(error)) };
      }
    },
    setDefault: (pick) => storeDefault(configDir, workspaceRoot, pick),
    capabilityRegistry: new CapabilityRegistry()
  };
}
