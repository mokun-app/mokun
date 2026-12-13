/**
 * The per-model facts the serving probes read from an OpenAI-style `/models`
 * listing (declared reasoning levels in `lmstudio-reasoning-capabilities.ts`,
 * context windows in `context-window-discovery.ts`), and the source through
 * which the catalog owner (`ModelDiscoveryService`) hands them over instead of
 * each probe downloading the listing again. A row is cut to exactly the keys
 * those parsers read, so a persisted row parses to what the live row did.
 */

import { asRecord } from "../utils/unknown-record.js";

export type ListingRow = { id: string } & Record<string, unknown>;

/** The listing held for exactly this base URL while it is within its TTL; undefined when none. */
export type ModelListingSource = (baseUrl: string) => readonly ListingRow[] | undefined;

const SCALAR_KEYS = [
  "id",
  "key",
  "name",
  "max_model_len",
  "context_length",
  "max_context_length",
  "context_window",
  "context_size",
  "default_reasoning_effort"
] as const;
const STRING_LIST_KEYS = ["aliases", "reasoning_efforts"] as const;

type Plain = Record<string, unknown>;

function isScalar(value: unknown): value is string | number {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
}

function pickWhere(source: Plain | undefined, keep: (key: string) => boolean): Plain {
  const out: Plain = {};
  for (const [key, value] of Object.entries(source ?? {})) {
    if (keep(key) && isScalar(value)) out[key] = value;
  }
  return out;
}

function reasoningAliases(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [from, to] of Object.entries(asRecord(value) ?? {})) {
    if (typeof to === "string") out[from] = to;
  }
  return out;
}

/** A listing row cut to the keys the probe parsers read; null without a string `id`. */
export function listingFacts(row: unknown): ListingRow | null {
  const source = asRecord(row);
  if (!source || typeof source.id !== "string" || source.id.length === 0) return null;
  const out: Plain = {};
  for (const key of SCALAR_KEYS) if (isScalar(source[key])) out[key] = source[key];
  for (const key of STRING_LIST_KEYS) {
    const list = Array.isArray(source[key])
      ? source[key].filter((item): item is string => typeof item === "string")
      : [];
    if (list.length > 0) out[key] = list;
  }
  const aliases = reasoningAliases(source.reasoning_effort_aliases);
  if (Object.keys(aliases).length > 0) out.reasoning_effort_aliases = aliases;
  const topProvider = pickWhere(asRecord(source.top_provider), (key) => key === "context_length");
  if (Object.keys(topProvider).length > 0) out.top_provider = topProvider;
  const meta = pickWhere(asRecord(source.meta), (key) => key === "n_ctx");
  if (Object.keys(meta).length > 0) out.meta = meta;
  const modelInfo = pickWhere(
    asRecord(source.model_info),
    (key) => key === "context_length" || key.endsWith(".context_length")
  );
  if (Object.keys(modelInfo).length > 0) out.model_info = modelInfo;
  return out as ListingRow;
}

/**
 * A probe's `/models` body from the held listing, only when that listing names
 * the model: a server that answers for any model name (llama.cpp) or lists it
 * under another key is probed live.
 */
export function listingBody(
  listing: ModelListingSource | undefined,
  baseUrl: string,
  modelId: string
): { data: readonly ListingRow[] } | undefined {
  const rows = listing?.(baseUrl);
  return rows?.some((row) => row.id === modelId) ? { data: rows } : undefined;
}
