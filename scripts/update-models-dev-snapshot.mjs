/**
 * Refresh the bundled models.dev snapshot
 * (`packages/runtime/src/models/models-dev-snapshot.json`).
 *
 * The runtime reads models.dev live (`models/models-dev-catalog.ts`); the
 * snapshot is the offline / first-start fallback, so a hosted model without a
 * reachable catalog is still planned for its real context window instead of
 * the 65 536 default. Only the providers Mokun offers are kept, and only the
 * fields the catalog parser reads. `models` is the list of the models
 * themselves (`models/models-dev-model-list.ts`), for weights the user serves.
 *
 * CLI: node scripts/update-models-dev-snapshot.mjs
 *        [--source <api.json path or URL>] [--models-source <models.json path or URL>]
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

const LIST_FIELDS = [
  ...MODEL_FIELDS.filter((field) => field !== "id"),
  "weights",
  "open_weights",
  "benchmarks"
];
/** Of a test result: who ran it and when is on models.dev. */
const BENCHMARK_FIELDS = ["name", "version", "score"];

const pick = (row, fields) =>
  Object.fromEntries(fields.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]));

function trimModel(row, fields = MODEL_FIELDS) {
  const out = {};
  for (const field of fields) if (row[field] !== undefined) out[field] = row[field];
  if (out.cost && typeof out.cost === "object") {
    out.cost = pick(out.cost, COST_FIELDS);
  }
  if (out.benchmarks) out.benchmarks = out.benchmarks.map((row) => pick(row, BENCHMARK_FIELDS));
  return out;
}

const SAMPLING_FIELDS = ["temperature", "top_p", "top_k", "min_p"];

/** Requests at a time against the Hub; its anonymous limit is per five minutes, not per second. */
const HUB_LANES = 8;

function hubRepo(row) {
  const link = (row.weights ?? []).find(({ url }) => url?.startsWith("https://huggingface.co/"));
  return link && new URL(link.url).pathname.split("/").filter(Boolean).slice(0, 2).join("/");
}

/** The maker's `generation_config.json`; a gated or missing file means it publishes none. */
async function publishedSampling(repo) {
  const url = `https://huggingface.co/${repo}/resolve/main/generation_config.json`;
  const response = await fetch(url);
  if ([401, 403, 404].includes(response.status)) return undefined;
  if (!response.ok) throw new Error(`${repo}: Hugging Face answered ${response.status}`);
  const config = await response.json();
  const fields = SAMPLING_FIELDS.filter((field) => typeof config[field] === "number");
  if (fields.length === 0) return undefined;
  return Object.fromEntries(fields.map((field) => [field, config[field]]));
}

/** Number of weights, as the Hub counts them in the maker's files. */
async function publishedParameters(repo) {
  const response = await fetch(`https://huggingface.co/api/models/${repo}?expand[]=safetensors`);
  if ([401, 403, 404].includes(response.status)) return undefined;
  if (!response.ok) throw new Error(`${repo}: Hugging Face answered ${response.status}`);
  const total = (await response.json()).safetensors?.total;
  return typeof total === "number" && total > 0 ? total : undefined;
}

async function joinPublishedFacts(models) {
  const queue = Object.values(models).filter(hubRepo);
  const lane = async () => {
    for (let row = queue.pop(); row; row = queue.pop()) {
      const sampling = await publishedSampling(hubRepo(row));
      if (sampling) row.sampling = sampling;
      const parameters = row.benchmarks ? await publishedParameters(hubRepo(row)) : undefined;
      if (parameters) row.parameters = parameters;
    }
  };
  await Promise.all(Array.from({ length: HUB_LANES }, lane));
}

function sourceArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index > 0 ? process.argv[index + 1] : fallback;
}

const [catalog, list] = await Promise.all([
  loadSource(sourceArg("--source", "https://models.dev/api.json")),
  loadSource(sourceArg("--models-source", "https://models.dev/models.json"))
]);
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
const models = Object.fromEntries(
  Object.keys(list)
    .sort()
    .map((key) => [key, trimModel(list[key], LIST_FIELDS)])
);
await joinPublishedFacts(models);
if (Object.keys(models).length === 0) throw new Error("models.dev lists no models");
const snapshot = {
  source: "https://models.dev/api.json",
  generatedAt: new Date().toISOString(),
  providers,
  models
};
await writeFile(OUT, `${JSON.stringify(snapshot)}\n`);
const count = Object.values(providers).reduce((sum, p) => sum + Object.keys(p.models).length, 0);
console.log(
  `models.dev snapshot: ${PROVIDER_KEYS.length} providers, ${count} models, ${Object.keys(models).length} listed → ${path.relative(ROOT, OUT)}`
);
