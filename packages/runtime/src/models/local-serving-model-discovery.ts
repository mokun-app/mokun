/**
 * The serving descriptors of the local servers' native metadata: LM Studio,
 * llama.cpp and Ollama. Pure, like `serving-model-discovery.ts`.
 */
import { createHash } from "node:crypto";
import { dialectFromChatTemplate } from "./chat-template-dialect.js";
import { credibleTokens } from "./serving-metadata-probe.js";
import {
  asStringArray,
  capability,
  contentFingerprint,
  emptyDescriptor,
  evidence,
  getEntries,
  servedInputModalities,
  visionFromModalities,
  type ServingDiscoverySource,
  type ServingEvidence,
  type ServingModelDescriptor,
  type UnknownRecord
} from "./serving-model-discovery.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { trimTrailing } from "../utils/char-trim.js";

function pathBasename(value: unknown): string | undefined {
  const path = asNonEmptyString(value);
  if (!path) return undefined;
  const normalized = trimTrailing(path.replace(/\\/g, "/"), "/");
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  return basename || undefined;
}

function boolField(
  row: UnknownRecord,
  key: string,
  source: ServingDiscoverySource
): ServingEvidence<boolean> {
  const value = row[key];
  return capability(source, typeof value === "boolean" ? value : undefined);
}

/** The listed row the requested id means: itself, else the one loaded instance. */
function selectLmStudioEntry(
  entries: UnknownRecord[],
  requestedModelId: string
): {
  selected: UnknownRecord | undefined;
  activeInstance: UnknownRecord | undefined;
  status: ServingModelDescriptor["identity"]["status"];
} {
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
  return { selected, activeInstance, status };
}

/** Parse LM Studio `/api/v1/models`; exact requested IDs take precedence. */
export function parseLmStudioServingModels(
  body: unknown,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  const choice = selectLmStudioEntry(getEntries(body), requestedModelId);
  const { selected, status } = choice;
  let { activeInstance } = choice;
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
