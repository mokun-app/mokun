import path from "node:path";

import type {
  CapabilityRegistry,
  ModelDiscoveryService,
  ModelSelectionStore
} from "@mokun/runtime";

/** The model-side objects `mokun models …` and `mokun images inspect` read. */
export interface ModelCommandEnv {
  selectionStore: ModelSelectionStore;
  modelDiscovery: ModelDiscoveryService;
  capabilityRegistry: CapabilityRegistry;
}

/** Fill the registry from the discovered models plus the workspace's overrides file. */
export async function loadCapabilities(env: ModelCommandEnv): Promise<void> {
  const catalog = await env.modelDiscovery.discover();
  env.capabilityRegistry.loadFromModels(catalog.models);
  await env.capabilityRegistry.loadOverrides(
    path.resolve(process.cwd(), ".mokun", "model-capabilities.json")
  );
}

export async function runModelsListCommand(env: ModelCommandEnv): Promise<number> {
  const catalog = await env.modelDiscovery.discover();

  console.log(`models source: ${catalog.source}`);
  for (const model of catalog.models) {
    console.log(`- ${model.id}`);
  }
  return 0;
}

export async function runModelsCurrentCommand(env: ModelCommandEnv): Promise<number> {
  const settings = await env.selectionStore.load();
  console.log(`default: ${settings.defaultModel}`);
  return 0;
}

/** `args` = the words after `models set-default`. */
export async function runModelsSetDefaultCommand(
  args: string[],
  env: ModelCommandEnv
): Promise<number> {
  const modelId = args[0];
  if (!modelId) {
    throw new Error("Usage: mokun models set-default <modelId>");
  }

  await env.selectionStore.setDefaultModel(modelId);
  console.log(`default model set to ${modelId}`);
  return 0;
}

/** `args` = the words after `models capabilities`. */
export async function runModelsCapabilitiesCommand(
  args: string[],
  env: ModelCommandEnv
): Promise<number> {
  const modelId = args[0];
  if (!modelId) {
    throw new Error("Usage: mokun models capabilities <modelId>");
  }

  await loadCapabilities(env);

  const capability = env.capabilityRegistry.get(modelId);
  if (!capability) {
    console.log(`No capability info found for ${modelId}`);
    return 0;
  }

  console.log(JSON.stringify(capability, null, 2));
  return 0;
}
