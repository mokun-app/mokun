import path from "node:path";

import { resolveEnvModel, type ModelCommandEnv, type ProviderListing } from "./model-env.js";

const PAUSED: Readonly<Record<string, string>> = {
  missing: "no API key or sign-in",
  expired: "sign-in expired",
  rejected: "the key was refused"
};

/** The listing's lines for one provider: its models, or why they cannot be listed. */
function providerLines(
  env: ModelCommandEnv,
  row: ModelCommandEnv["providers"][number],
  listing: ProviderListing
): string[] {
  const checked = new Set(
    env.checked.filter((entry) => entry.provider === row.provider).map((entry) => entry.model)
  );
  const paused = PAUSED[row.credential];
  const why = paused ?? listing.error;
  // A provider that cannot be asked still shows the models picked from it.
  const ids = why ? [...checked] : listing.models.map((model) => model.id);
  const lines = [`${row.label} (${row.provider})${why ? `: ${why}` : ""}`];
  for (const id of ids) {
    const isDefault = row.provider === env.defaultPick.provider && id === env.defaultPick.model;
    const marks = [checked.has(id) ? "menu" : "", isDefault ? "default" : ""].filter(Boolean);
    lines.push(`- ${id}${marks.length > 0 ? ` [${marks.join(", ")}]` : ""}`);
  }
  return lines;
}

export async function runModelsListCommand(env: ModelCommandEnv): Promise<number> {
  if (env.providers.length === 0) {
    console.error("No provider is set up. Add one in Mokun's settings, or with /connect in mokun.");
    return 1;
  }
  const listings = await Promise.all(
    env.providers.map(async (row) => ({
      row,
      listing: PAUSED[row.credential] ? { models: [] } : await env.list(row.provider)
    }))
  );
  for (const { row, listing } of listings) {
    for (const line of providerLines(env, row, listing)) console.log(line);
  }
  const answered = listings.some(({ listing }) => listing.models.length > 0);
  return answered ? 0 : 1;
}

export function runModelsCurrentCommand(env: ModelCommandEnv): Promise<number> {
  const { provider, model } = env.defaultPick;
  console.log(
    model ? `default: ${provider ? `${provider}/` : ""}${model}` : "default: none chosen"
  );
  return Promise.resolve(0);
}

/** `args` = the words after `models set-default`. */
export async function runModelsSetDefaultCommand(
  args: string[],
  env: ModelCommandEnv
): Promise<number> {
  const name = args[0];
  if (!name) {
    throw new Error("Usage: mokun models set-default <model>");
  }

  const pick = await resolveEnvModel(env, name);
  if ("error" in pick) {
    console.error(`mokun models set-default: ${pick.error}`);
    return 2;
  }
  await env.setDefault(pick);
  console.log(`default model set to ${pick.provider}/${pick.model}`);
  return 0;
}

/** Fill the registry from a provider's listing plus the workspace's overrides file. */
export async function loadCapabilities(env: ModelCommandEnv, provider: string): Promise<void> {
  const listing = await env.list(provider);
  env.capabilityRegistry.loadFromModels(listing.models);
  await env.capabilityRegistry.loadOverrides(
    path.resolve(process.cwd(), ".mokun", "model-capabilities.json")
  );
}

/** `args` = the words after `models capabilities`. */
export async function runModelsCapabilitiesCommand(
  args: string[],
  env: ModelCommandEnv
): Promise<number> {
  const name = args[0];
  if (!name) {
    throw new Error("Usage: mokun models capabilities <model>");
  }

  const pick = await resolveEnvModel(env, name);
  if ("error" in pick) {
    console.error(`mokun models capabilities: ${pick.error}`);
    return 2;
  }
  await loadCapabilities(env, pick.provider);

  const capability = env.capabilityRegistry.get(pick.model);
  if (!capability) {
    console.log(`No capability info found for ${pick.model}`);
    return 0;
  }

  console.log(JSON.stringify(capability, null, 2));
  return 0;
}
