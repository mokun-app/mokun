/**
 * Normalizes native serving metadata into a provider-neutral model descriptor.
 * This module is deliberately pure: callers own discovery requests and decide
 * whether an observed descriptor is relevant to the requested model.
 */
import { createHash } from "node:crypto";
import type { Dialect } from "../contracts/model-dialect.js";
import { credibleTokens } from "./serving-metadata-probe.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";

export const SERVING_DISCOVERY_SOURCES = [
  "lmstudio",
  "llama-cpp",
  "ollama",
  "openai-models",
  "gemini-models",
  "anthropic-models"
] as const;
export type ServingDiscoverySource = (typeof SERVING_DISCOVERY_SOURCES)[number];
export const SERVING_CONFIDENCES = ["high", "medium", "low"] as const;
export type ServingConfidence = (typeof SERVING_CONFIDENCES)[number];
export const SERVING_IDENTITY_STATUSES = [
  "exact-match",
  "active-candidate-conflict",
  "unmatched"
] as const;

export interface ServingEvidence<T> {
  status: "reported" | "not-reported";
  source: ServingDiscoverySource;
  confidence: ServingConfidence;
  value?: T;
}

export interface ServingFingerprintEvidence {
  /** SHA-256 of canonical serving identity and normalized model attributes. */
  fingerprint: string;
  algorithm: "sha256";
  version: 1;
  source: ServingDiscoverySource;
}

export interface ServingModelDescriptor {
  /** User/provider selection; never rewritten to the observed candidate. */
  requestedModelId: string;
  /** Provider-reported model identity, when one could be observed. */
  observedModelId?: string;
  /** Exact catalog match or a cautious single-loaded-instance candidate. */
  identity: {
    status: (typeof SERVING_IDENTITY_STATUSES)[number];
    confidence: ServingConfidence;
    evidence: string;
  };
  source: ServingDiscoverySource;
  fingerprint: ServingFingerprintEvidence;
  architecture: ServingEvidence<string>;
  displayName: ServingEvidence<string>;
  quantization: ServingEvidence<string>;
  parameterCount: ServingEvidence<string>;
  modelDigest: ServingEvidence<string>;
  contextTokens: ServingEvidence<number>;
  capabilities: {
    vision: ServingEvidence<boolean>;
    toolUse: ServingEvidence<boolean>;
    reasoning: ServingEvidence<boolean>;
  };
  modalities: ServingEvidence<string[]>;
  templateFingerprint: ServingEvidence<string>;
  /**
   * In-band call syntax the served chat template teaches — set only by
   * servers that expose the template text (llama.cpp, Ollama).
   */
  toolCallDialect?: ServingEvidence<Dialect>;
  /** Basename is intentionally only a display hint; the absolute path is never returned. */
  modelPathHint: ServingEvidence<string>;
  activeInstanceId: ServingEvidence<string>;
  /** Whether the server holds the model in memory right now — only a listing that says so reports it. */
  loaded?: ServingEvidence<boolean>;
}

export type UnknownRecord = Record<string, unknown>;

export function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value.map(asNonEmptyString).filter((item): item is string => item !== undefined);
  return values.length ? [...new Set(values)] : undefined;
}

/**
 * Input modalities as a server states them: llama-server's `/props` (and its
 * forks) sends a flag object such as `{ vision: true, audio: false }`, other
 * servers a list such as `["text", "image"]`. Undefined when neither form is present.
 */
export function servedInputModalities(value: unknown): string[] | undefined {
  const flags = asRecord(value);
  if (!flags) return asStringArray(value);
  const stated = Object.entries(flags).filter(([, on]) => typeof on === "boolean");
  if (stated.length === 0) return undefined;
  return ["text", ...stated.filter(([, on]) => on === true).map(([name]) => name)];
}

export function visionFromModalities(
  modalities: readonly string[] | undefined
): boolean | undefined {
  return modalities ? modalities.some((item) => /image|vision/i.test(item)) : undefined;
}

export function evidence<T>(
  source: ServingDiscoverySource,
  value: T | undefined,
  confidence: ServingConfidence = "high"
): ServingEvidence<T> {
  return value === undefined
    ? { status: "not-reported", source, confidence: "low" }
    : { status: "reported", source, confidence, value };
}

export function capability(
  source: ServingDiscoverySource,
  value: boolean | undefined,
  confidence: ServingConfidence = "high"
): ServingEvidence<boolean> {
  return evidence(source, value, confidence);
}

export function getEntries(body: unknown): UnknownRecord[] {
  if (Array.isArray(body))
    return body.map(asRecord).filter((item): item is UnknownRecord => !!item);
  const root = asRecord(body);
  if (!root) return [];
  for (const key of ["data", "models"]) {
    if (Array.isArray(root[key]))
      return (root[key] as unknown[]).map(asRecord).filter((item): item is UnknownRecord => !!item);
  }
  return [];
}

function identityFor(
  requestedModelId: string,
  observedModelId: string | undefined,
  status: ServingModelDescriptor["identity"]["status"]
): ServingModelDescriptor["identity"] {
  if (status === "exact-match") {
    return {
      status,
      confidence: "high",
      evidence: "requested identifier exactly matches a reported model identifier"
    };
  }
  if (status === "active-candidate-conflict") {
    return {
      status,
      confidence: "low",
      evidence:
        "requested identifier was absent; exactly one loaded LLM instance was reported, but alias equivalence is unproven"
    };
  }
  return {
    status: "unmatched",
    confidence: "low",
    evidence: observedModelId
      ? `requested identifier ${requestedModelId} does not match reported identifier ${observedModelId}`
      : "no model identifier was reported"
  };
}

function hashFingerprint(
  source: ServingDiscoverySource,
  fields: Record<string, unknown>
): ServingFingerprintEvidence {
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)))
  );
  return {
    fingerprint: createHash("sha256").update(`${source}\n${canonical}`).digest("hex"),
    algorithm: "sha256",
    version: 1,
    source
  };
}

export function contentFingerprint(value: unknown): string | undefined {
  const content = asNonEmptyString(value);
  return content ? createHash("sha256").update(content).digest("hex") : undefined;
}

export function emptyDescriptor(
  source: ServingDiscoverySource,
  requestedModelId: string,
  observedModelId: string | undefined,
  identityStatus: ServingModelDescriptor["identity"]["status"],
  values: Partial<
    Omit<
      ServingModelDescriptor,
      | "requestedModelId"
      | "observedModelId"
      | "identity"
      | "source"
      | "fingerprint"
      | "capabilities"
    >
  > & { capabilities?: Partial<ServingModelDescriptor["capabilities"]> },
  fingerprintFields: Record<string, unknown>
): ServingModelDescriptor {
  return {
    requestedModelId,
    ...(observedModelId ? { observedModelId } : {}),
    identity: identityFor(requestedModelId, observedModelId, identityStatus),
    source,
    fingerprint: hashFingerprint(source, fingerprintFields),
    architecture: values.architecture ?? evidence<string>(source, undefined),
    displayName: values.displayName ?? evidence<string>(source, undefined),
    quantization: values.quantization ?? evidence<string>(source, undefined),
    parameterCount: values.parameterCount ?? evidence<string>(source, undefined),
    modelDigest: values.modelDigest ?? evidence<string>(source, undefined),
    contextTokens: values.contextTokens ?? evidence<number>(source, undefined),
    capabilities: {
      vision: values.capabilities?.vision ?? capability(source, undefined),
      toolUse: values.capabilities?.toolUse ?? capability(source, undefined),
      reasoning: values.capabilities?.reasoning ?? capability(source, undefined)
    },
    modalities: values.modalities ?? evidence<string[]>(source, undefined),
    templateFingerprint: values.templateFingerprint ?? evidence<string>(source, undefined),
    ...(values.toolCallDialect?.value ? { toolCallDialect: values.toolCallDialect } : {}),
    modelPathHint: values.modelPathHint ?? evidence<string>(source, undefined),
    activeInstanceId: values.activeInstanceId ?? evidence<string>(source, undefined),
    ...(values.loaded?.value !== undefined ? { loaded: values.loaded } : {})
  };
}

/** Parse generic OpenAI-compatible `/v1/models` data without inferring capabilities. */
export function parseOpenAIModelServingCatalog(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const entries = getEntries(body);
  const idOf = (row: UnknownRecord) => asNonEmptyString(row.id) ?? asNonEmptyString(row.key);
  const exact = entries.find((row) =>
    [idOf(row), ...(asStringArray(row.aliases) ?? [])].includes(requestedModelId)
  );
  const selected = exact ?? (entries.length === 1 ? entries[0] : undefined);
  if (!selected) return undefined;
  const source: ServingDiscoverySource = "openai-models";
  const observed = idOf(selected);
  const meta = asRecord(selected.meta) ?? {};
  const context = credibleTokens(meta.n_ctx);
  const aliases = asStringArray(selected.aliases);
  // Nothing is inferred from the id: only a row's own `vision` flag or
  // `input_modalities` list counts as a capability claim.
  const modalities = servedInputModalities(selected.input_modalities);
  const vision =
    typeof selected.vision === "boolean" ? selected.vision : visionFromModalities(modalities);
  return emptyDescriptor(
    source,
    requestedModelId,
    observed,
    exact ? "exact-match" : "unmatched",
    {
      displayName: evidence<string>(source, undefined),
      contextTokens: evidence(source, context),
      capabilities: {
        vision: capability(source, vision),
        toolUse: capability(source, undefined),
        reasoning: capability(source, undefined)
      }
    },
    { modelId: observed, aliases: aliases?.slice().sort(), context }
  );
}

/**
 * Parse a Gemini `GET /v1beta/models` page (`{ models: [{ name: "models/<id>",
 * inputTokenLimit, thinking, … }] }`). The listing needs the API key, so the
 * Gemini gateway — not the unauthenticated window probe — records these.
 */
export function parseGeminiModelServingCatalog(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const requested = requestedModelId.trim().replace(/^models\//, "");
  const idOf = (row: UnknownRecord) => asNonEmptyString(row.name)?.replace(/^models\//, "");
  const selected = getEntries(body).find((row) => idOf(row) === requested);
  if (!selected) return undefined;
  const source: ServingDiscoverySource = "gemini-models";
  const observed = idOf(selected);
  const context = credibleTokens(selected.inputTokenLimit);
  const thinking = typeof selected.thinking === "boolean" ? selected.thinking : undefined;
  return emptyDescriptor(
    source,
    requestedModelId,
    observed,
    "exact-match",
    {
      displayName: evidence(source, asNonEmptyString(selected.displayName)),
      contextTokens: evidence(source, context),
      capabilities: { reasoning: capability(source, thinking) }
    },
    { modelId: observed, version: asNonEmptyString(selected.version), context, thinking }
  );
}

/** `capabilities.<path>.supported` of an Anthropic model row, when reported. */
function anthropicSupported(
  capabilities: UnknownRecord | undefined,
  ...path: string[]
): boolean | undefined {
  let node: UnknownRecord | undefined = capabilities;
  for (const key of path) node = asRecord(node?.[key]);
  return typeof node?.supported === "boolean" ? node.supported : undefined;
}

/**
 * Parse an Anthropic `GET /v1/models` page (`{ data: [{ id, display_name,
 * max_input_tokens, max_tokens, capabilities }], has_more, last_id }`). The
 * listing needs the API key, so the Anthropic gateway — not the
 * unauthenticated window probe — records these.
 */
export function parseAnthropicModelServingCatalog(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const requested = requestedModelId.trim();
  const selected = getEntries(body).find((row) => asNonEmptyString(row.id) === requested);
  if (!selected) return undefined;
  const source: ServingDiscoverySource = "anthropic-models";
  const capabilities = asRecord(selected.capabilities);
  const context = credibleTokens(selected.max_input_tokens);
  const vision = anthropicSupported(capabilities, "image_input");
  const thinking = anthropicSupported(capabilities, "thinking");
  return emptyDescriptor(
    source,
    requestedModelId,
    requested,
    "exact-match",
    {
      displayName: evidence(source, asNonEmptyString(selected.display_name)),
      contextTokens: evidence(source, context),
      capabilities: { vision: capability(source, vision), reasoning: capability(source, thinking) }
    },
    {
      modelId: requested,
      context,
      maxTokens: credibleTokens(selected.max_tokens),
      vision,
      thinking
    }
  );
}
