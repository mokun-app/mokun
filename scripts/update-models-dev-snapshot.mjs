/**
 * Refresh the bundled models.dev snapshot
 * (`packages/runtime/src/models/models-dev-snapshot.json`).
 *
 * The runtime reads models.dev live (`models/models-dev-catalog.ts`); the
 * snapshot is the offline / first-start fallback, so a hosted model without a
 * reachable catalog is still planned for its real context window instead of
 * the 65 536 default. Only the providers Mokun offers are kept, and only the
 * fields the catalog parser reads (≈240 KB instead of ≈5 MB).
 *
 * CLI: node scripts/update-models-dev-snapshot.mjs [--source <api.json path or URL>]
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "packages/runtime/src/models/models-dev-snapshot.json");

/**
 * models.dev keys of the hosted providers Mokun offers (`PROVIDER_REGISTRY`,
 * mapped through `MODELS_DEV_PROVIDER_KEYS`; models.dev has no SambaNova).
 * `models-dev-snapshot.test.ts` fails when a hosted provider is missing here.
 */
const PROVIDER_KEYS = [
  "alibaba",
  "anthropic",
  "azure",
  "cerebras",
  "deepinfra",
  "deepseek",
  "edenai",
  "fireworks-ai",
  "google",
  "groq",
  "minimax",
  "mistral",
  "moonshotai",
  "nebius",
  "novita-ai",
  "openai",
  "opencode-go",
  "openrouter",
  "togetherai",
  "xai",
  "zai"
];

const MODEL_FIELDS = [
  "id",
  "name",
  "family",
  "base_model",
  "base_model_omit",
  "tool_call",
  "attachment",
  "reasoning",
  "structured_output",
  "temperature",
  "modalities",
  "limit",
  "cost"
];
const COST_FIELDS = ["input", "output", "cache_read", "cache_write"];

async function loadSource(source) {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`models.dev answered ${response.status}`);
    return response.json();
  }
  return JSON.parse(await readFile(source, "utf8"));
}

function trimModel(row) {
  const out = {};
  for (const field of MODEL_FIELDS) if (row[field] !== undefined) out[field] = row[field];
  if (out.cost && typeof out.cost === "object") {
    out.cost = Object.fromEntries(
      COST_FIELDS.filter((key) => out.cost[key] !== undefined).map((key) => [key, out.cost[key]])
    );
  }
  return out;
}

const sourceIndex = process.argv.indexOf("--source");
const source = sourceIndex > 0 ? process.argv[sourceIndex + 1] : "https://models.dev/api.json";
const catalog = await loadSource(source);
const providers = {};
for (const key of PROVIDER_KEYS) {
  const provider = catalog[key];
  if (!provider?.models) throw new Error(`models.dev has no provider "${key}"`);
  const models = {};
  for (const modelKey of Object.keys(provider.models).sort()) {
    models[modelKey] = trimModel(provider.models[modelKey]);
  }
  providers[key] = { id: provider.id ?? key, models };
}
const snapshot = {
  source: "https://models.dev/api.json",
  generatedAt: new Date().toISOString(),
  providers
};
await writeFile(OUT, `${JSON.stringify(snapshot)}\n`);
const count = Object.values(providers).reduce((sum, p) => sum + Object.keys(p.models).length, 0);
console.log(
  `models.dev snapshot: ${PROVIDER_KEYS.length} providers, ${count} models → ${path.relative(ROOT, OUT)}`
);
