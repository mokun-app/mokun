/**
 * Normalizes native serving metadata into a provider-neutral model descriptor.
 * This module is deliberately pure: callers own discovery requests and decide
 * whether an observed descriptor is relevant to the requested model.
 */
import { createHash } from "node:crypto";
import { dialectFromChatTemplate } from "../agent/dialect/dialect-registry.js";
import type { Dialect } from "../agent/dialect/dialect-types.js";
import { credibleTokens } from "./serving-metadata-probe.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { trimTrailing } from "../utils/text-utils.js";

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

type UnknownRecord = Record<string, unknown>;

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value.map(asNonEmptyString).filter((item): item is string => item !== undefined);
  return values.length ? [...new Set(values)] : undefined;
}

/**
 * Input modalities as a server states them: llama-server's `/props` (and its
 * forks) sends a flag object such as `{ vision: true, audio: false }`, other
 * servers a list such as `["text", "image"]`. Undefined when neither form is present.
 */
function servedInputModalities(value: unknown): string[] | undefined {
  const flags = asRecord(value);
  if (!flags) return asStringArray(value);
  const stated = Object.entries(flags).filter(([, on]) => typeof on === "boolean");
  if (stated.length === 0) return undefined;
  return ["text", ...stated.filter(([, on]) => on === true).map(([name]) => name)];
}

function visionFromModalities(modalities: readonly string[] | undefined): boolean | undefined {
  return modalities ? modalities.some((item) => /image|vision/i.test(item)) : undefined;
}

function evidence<T>(
  source: ServingDiscoverySource,
  value: T | undefined,
  confidence: ServingConfidence = "high"
): ServingEvidence<T> {
  return value === undefined
    ? { status: "not-reported", source, confidence: "low" }
    : { status: "reported", source, confidence, value };
}

function capability(
  source: ServingDiscoverySource,
  value: boolean | undefined,
  confidence: ServingConfidence = "high"
): ServingEvidence<boolean> {
  return evidence(source, value, confidence);
}

function getEntries(body: unknown): UnknownRecord[] {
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

function pathBasename(value: unknown): string | undefined {
  const path = asNonEmptyString(value);
  if (!path) return undefined;
  const normalized = trimTrailing(path.replace(/\\/g, "/"), "/");
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  return basename || undefined;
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

function contentFingerprint(value: unknown): string | undefined {
  const content = asNonEmptyString(value);
  return content ? createHash("sha256").update(content).digest("hex") : undefined;
}

function emptyDescriptor(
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

function boolField(
  row: UnknownRecord,
  key: string,
  source: ServingDiscoverySource
): ServingEvidence<boolean> {
  const value = row[key];
  return capability(source, typeof value === "boolean" ? value : undefined);
}

/** Parse LM Studio `/api/v1/models`; exact requested IDs take precedence. */
export function parseLmStudioServingModels(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const entries = getEntries(body);
  const exact = entries.find(
    (entry) =>
      asNonEmptyString(entry.key) === requestedModelId ||
      asNonEmptyString(entry.id) === requestedModelId
  );
  let selected = exact;
  let activeInstance: UnknownRecord | undefined;
  let status: ServingModelDescriptor["identity"]["status"] = exact ? "exact-match" : "unmatched";
  if (!selected) {
    const loaded = entries.flatMap((entry) => {
      const instances = Array.isArray(entry.loaded_instances)
        ? entry.loaded_instances.map(asRecord).filter((item): item is UnknownRecord => !!item)
        : [];
      return instances.map((instance) => ({ entry, instance }));
    });
    if (loaded.length === 1) {
      selected = loaded[0]!.entry;
      activeInstance = loaded[0]!.instance;
      status = "active-candidate-conflict";
    }
  }
  if (!selected) return undefined;
  activeInstance ??= Array.isArray(selected.loaded_instances)
    ? selected.loaded_instances.map(asRecord).find((item): item is UnknownRecord => !!item)
    : undefined;
  const observedId = asNonEmptyString(selected.key) ?? asNonEmptyString(selected.id);
  const source: ServingDiscoverySource = "lmstudio";
  const caps = asRecord(selected.capabilities) ?? {};
  const reasoning =
    typeof caps.reasoning === "boolean"
      ? caps.reasoning
      : asRecord(caps.reasoning)
        ? true
        : undefined;
  const modalities = ["text", ...(caps.vision === true ? ["image"] : [])];
  const quant =
    asNonEmptyString(asRecord(caps.quantization)?.name) ??
    asNonEmptyString(asRecord(selected.quantization)?.name);
  const context =
    credibleTokens(asRecord(activeInstance?.config)?.context_length) ??
    credibleTokens(selected.loaded_context_length) ??
    credibleTokens(selected.max_context_length);
  const instanceId = asNonEmptyString(activeInstance?.id);
  const modelPath = asNonEmptyString(selected.path);
  const fpFields = {
    modelId: observedId ?? requestedModelId,
    architecture: asNonEmptyString(selected.architecture),
    quantization: quant,
    parameters: asNonEmptyString(selected.params_string),
    context,
    instanceId,
    // Include only a one-way digest for locally revealing model paths.
    modelPathHash: modelPath ? createHash("sha256").update(modelPath).digest("hex") : undefined
  };
  return emptyDescriptor(
    source,
    requestedModelId,
    observedId,
    status,
    {
      architecture: evidence(source, asNonEmptyString(selected.architecture)),
      displayName: evidence(source, asNonEmptyString(selected.display_name)),
      quantization: evidence(source, quant),
      parameterCount: evidence(source, asNonEmptyString(selected.params_string)),
      contextTokens: evidence(source, context),
      capabilities: {
        vision: boolField(caps, "vision", source),
        toolUse: boolField(caps, "trained_for_tool_use", source),
        reasoning: capability(source, reasoning)
      },
      modalities: evidence(source, modalities),
      activeInstanceId: evidence(source, instanceId),
      loaded: evidence(source, loadedState(selected, activeInstance))
    },
    fpFields
  );
}

/** Loaded or not, from the fields an LM Studio listing row carries; undefined when it carries none. */
function loadedState(row: UnknownRecord, instance: UnknownRecord | undefined): boolean | undefined {
  if (instance || credibleTokens(row.loaded_context_length) !== undefined) return true;
  if (Array.isArray(row.loaded_instances)) return false;
  const state = asNonEmptyString(row.state);
  return state === undefined ? undefined : state === "loaded";
}

/** Every model an LM Studio native listing holds, each as its own descriptor. */
export function parseLmStudioServingCatalog(body: unknown): ServingModelDescriptor[] {
  return getEntries(body).flatMap((entry) => {
    const id = asNonEmptyString(entry.key) ?? asNonEmptyString(entry.id);
    const descriptor = id ? parseLmStudioServingModels(body, id) : undefined;
    return descriptor ? [descriptor] : [];
  });
}

/** Parse llama.cpp `/props`, optionally matching an observed model identifier. */
export function parseLlamaCppServingProps(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const props = asRecord(body);
  if (!props) return undefined;
  const alias = asNonEmptyString(props.model_alias);
  const modelPathHint = pathBasename(props.model_path);
  const observed = alias ?? modelPathHint;
  const status = alias === requestedModelId ? "exact-match" : "unmatched";
  const caps = asRecord(props.chat_template_caps) ?? {};
  const modalities = servedInputModalities(props.modalities);
  const settings = asRecord(props.default_generation_settings);
  const context = credibleTokens(props.n_ctx) ?? credibleTokens(settings?.n_ctx);
  const source: ServingDiscoverySource = "llama-cpp";
  const pathHash = asNonEmptyString(props.model_path)
    ? createHash("sha256").update(asNonEmptyString(props.model_path)!).digest("hex")
    : undefined;
  const vision = visionFromModalities(modalities);
  const toolUse = typeof caps.tool_use === "boolean" ? caps.tool_use : undefined;
  const reasoning = typeof caps.reasoning === "boolean" ? caps.reasoning : undefined;
  const fpFields = {
    modelId: observed ?? requestedModelId,
    modelPathHash: pathHash,
    modalities: modalities?.slice().sort(),
    context,
    templateFingerprint: contentFingerprint(props.chat_template)
  };
  return emptyDescriptor(
    source,
    requestedModelId,
    observed,
    status,
    {
      displayName: evidence<string>(source, undefined),
      contextTokens: evidence(source, context),
      capabilities: {
        vision: capability(source, vision),
        toolUse: capability(source, toolUse),
        reasoning: capability(source, reasoning)
      },
      modalities: evidence(source, modalities),
      templateFingerprint: evidence(source, contentFingerprint(props.chat_template)),
      toolCallDialect: evidence(
        source,
        dialectFromChatTemplate(asNonEmptyString(props.chat_template))
      ),
      modelPathHint: evidence(source, modelPathHint, "medium")
    },
    fpFields
  );
}

/** Parse Ollama `/api/show` metadata. The caller supplies the requested model name. */
export function parseOllamaServingShow(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const show = asRecord(body);
  if (!show) return undefined;
  const source: ServingDiscoverySource = "ollama";
  const details = asRecord(show.details) ?? {};
  const modelInfo = asRecord(show.model_info) ?? {};
  const capabilities = asStringArray(show.capabilities);
  const architecture = asNonEmptyString(details.family) ?? asNonEmptyString(modelInfo.architecture);
  const quantization = asNonEmptyString(details.quantization_level);
  const parameterCount = asNonEmptyString(details.parameter_size);
  const contextKey = Object.keys(modelInfo).find(
    (key) => key === "context_length" || key.endsWith(".context_length")
  );
  const context = contextKey ? credibleTokens(modelInfo[contextKey]) : undefined;
  const digest = asNonEmptyString(show.digest);
  const templateFingerprint = contentFingerprint(show.template);
  const observed = asNonEmptyString(show.name) ?? requestedModelId;
  const boolFrom = (names: string[]) =>
    capabilities ? capabilities.some((item) => names.includes(item.toLowerCase())) : undefined;
  const fpFields = {
    modelId: observed,
    digest,
    architecture,
    quantization,
    parameterCount,
    context,
    capabilities: capabilities?.slice().sort(),
    templateFingerprint
  };
  return emptyDescriptor(
    source,
    requestedModelId,
    observed,
    observed === requestedModelId ? "exact-match" : "unmatched",
    {
      architecture: evidence(source, architecture),
      displayName: evidence(source, asNonEmptyString(show.name)),
      quantization: evidence(source, quantization),
      parameterCount: evidence(source, parameterCount),
      modelDigest: evidence(source, digest),
      contextTokens: evidence(source, context),
      capabilities: {
        vision: capability(source, boolFrom(["vision"])),
        toolUse: capability(source, boolFrom(["tools", "tool_use"])),
        reasoning: capability(source, boolFrom(["thinking", "reasoning"]))
      },
      modalities: evidence(
        source,
        capabilities?.map((item) => item.toLowerCase())
      ),
      templateFingerprint: evidence(source, templateFingerprint),
      toolCallDialect: evidence(source, dialectFromChatTemplate(asNonEmptyString(show.template)))
    },
    fpFields
  );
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
