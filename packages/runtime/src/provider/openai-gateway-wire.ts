import { randomUUID } from "node:crypto";

import { resolveServingModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../models/serving-model-registry.js";
import { resolveEffectiveSystemPlacement } from "../models/system-placement-capability.js";
import { renderProviderRequest } from "./openai-request-build.js";
import { validateProviderRequest } from "./openai-request-validate.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";
import { resolveUnprocessableDropParameter, resolveUnprocessableRename } from "./wire-rejection.js";
import { hostRequestHeaders } from "./host-cache-policy.js";
import { recordLearnedOmittedWireField, recordLearnedWireRename } from "./wire-support-evidence.js";
import { tryRenderOpenAiResponsesTransport } from "./openai-responses-adapter.js";
import { ProviderRequestLayoutError, preparingRequest } from "./openai-error-mapping.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  OpenAICompatibleProviderConfig,
  ProviderConfig,
  ProviderModel,
  ProviderSystemPlacement
} from "./openai-provider-types.js";
import { isRecord } from "../utils/unknown-record.js";

export type GatewayRuntimeConfig = Required<Omit<ProviderConfig, "streamIdleTimeoutMs">> & {
  /** Unset follows `requestTimeoutMs`; resolved where it is read. */
  streamIdleTimeoutMs?: number;
  provider?: string;
  systemPlacement?: ProviderSystemPlacement;
  authStyle: NonNullable<OpenAICompatibleProviderConfig["authStyle"]>;
  configuredModelIds: string[];
  routing?: OpenAICompatibleProviderConfig["routing"];
};

/** Which wire one request attempt used — the fallback decision reads this, per call. */
export interface TransportAttempt {
  parseMode: "responses" | "chat";
}

export interface RenderedTransport {
  path: "/responses" | "/chat/completions";
  serialized: string;
  parseMode: "responses" | "chat";
}

type WireConfig = Pick<
  GatewayRuntimeConfig,
  "baseUrl" | "provider" | "systemPlacement" | "routing"
>;

function remoteWirePolicyOf(config: WireConfig, modelId: string) {
  return resolveRemoteWirePolicy({
    ...(config.provider ? { provider: config.provider } : {}),
    baseUrl: config.baseUrl,
    modelId
  });
}

export function gatewayServingIdentity(config: WireConfig, modelId: string) {
  return capabilityIdentityFromDescriptor(getServingModelDescriptor(config.baseUrl, modelId), {
    ...(config.provider ? { provider: config.provider } : {}),
    endpointUrl: config.baseUrl
  });
}

/**
 * A model listing body: OpenAI's `{ data: [{ id }] }`, or the `{ models: [{ slug,
 * visibility }] }` of the ChatGPT plan route, where only `visibility: "list"`
 * entries are meant for a picker.
 */
export function modelsFromListing(body: unknown): ProviderModel[] {
  if (!isRecord(body)) return [];
  if (Array.isArray(body.data)) {
    return body.data.filter(
      (entry): entry is ProviderModel =>
        isRecord(entry) && typeof entry.id === "string" && entry.id !== ""
    );
  }
  if (!Array.isArray(body.models)) return [];
  return body.models.flatMap((entry): ProviderModel[] => {
    if (!isRecord(entry)) return [];
    const id = typeof entry.slug === "string" ? entry.slug : entry.id;
    const hidden = entry.visibility !== undefined && entry.visibility !== "list";
    return typeof id === "string" && id && !hidden ? [{ id, object: "model" }] : [];
  });
}

/** A non-streaming chat body, checked at the boundary: one without `choices` is a failure, not a TypeError downstream. */
export function chatCompletionFromBody(body: unknown): ChatCompletionResponse {
  if (!hasChoices(body)) {
    throw new Error("The provider answered a chat completion without a choices list.");
  }
  return body;
}

function hasChoices(body: unknown): body is ChatCompletionResponse {
  return isRecord(body) && Array.isArray(body.choices);
}

/** One stand-in session key per gateway, for calls that run outside any chat. */
const sessionlessKeys = new WeakMap<object, string>();

/** Cache-affinity and attribution headers of this host (`hostRequestHeaders`). */
export function gatewayHostHeaders(
  config: WireConfig,
  request: ChatCompletionRequest
): Record<string, string> {
  let fallback = sessionlessKeys.get(config);
  if (!fallback) {
    fallback = `mokun-${randomUUID()}`;
    sessionlessKeys.set(config, fallback);
  }
  return hostRequestHeaders(
    remoteWirePolicyOf(config, request.model),
    request.prompt_cache_key,
    fallback
  );
}

/** Auth headers for OpenAI-compat vs Azure OpenAI / Foundry v1; none while there is no key. */
export function gatewayAuthHeaders(
  config: Pick<GatewayRuntimeConfig, "authStyle" | "apiKey">
): Record<string, string> {
  if (!config.apiKey.trim()) return {};
  if (config.authStyle === "azure-api-key") {
    return {
      "api-key": config.apiKey,
      authorization: `Bearer ${config.apiKey}`
    };
  }
  return { authorization: `Bearer ${config.apiKey}` };
}

export function renderGatewayTransport(
  config: WireConfig,
  responsesUnavailable: boolean,
  request: ChatCompletionRequest,
  stream: boolean,
  omittedFields: ReadonlySet<string> = new Set()
): RenderedTransport {
  return preparingRequest(() => {
    if (!responsesUnavailable) {
      const responses = tryRenderOpenAiResponsesTransport(request, {
        stream,
        ...(config.provider ? { provider: config.provider } : {}),
        baseUrl: config.baseUrl,
        ...(omittedFields.size > 0 ? { omitFields: [...omittedFields] } : {})
      });
      if (responses) {
        return { path: "/responses", serialized: responses.serialized, parseMode: "responses" };
      }
    }
    return {
      path: "/chat/completions",
      serialized: renderAndValidatePayload(config, request, stream, omittedFields).serialized,
      parseMode: "chat"
    };
  });
}

function renderAndValidatePayload(
  config: WireConfig,
  request: ChatCompletionRequest,
  stream: boolean,
  omittedFields: ReadonlySet<string>
) {
  const servingIdentity = gatewayServingIdentity(config, request.model);
  const modelProfile = resolveServingModelRuntimeProfile(request.model, servingIdentity);
  const systemPlacement = resolveEffectiveSystemPlacement(
    request.model,
    config.systemPlacement ?? modelProfile.systemPlacement,
    servingIdentity
  );
  const rendered = renderProviderRequest(request, stream, {
    ...(config.provider ? { provider: config.provider } : {}),
    baseUrl: config.baseUrl,
    systemPlacement,
    ...(omittedFields.size > 0 ? { omitFields: [...omittedFields] } : {}),
    ...(config.routing ? { routing: config.routing } : {})
  });
  const remoteWire = remoteWirePolicyOf(config, request.model);
  const issues = validateProviderRequest(rendered.body, {
    model: request.model,
    ...(config.provider ? { provider: config.provider } : {}),
    systemPlacement,
    ...(remoteWire ? { allowedFields: remoteWire.acceptedTopLevelFields } : {}),
    ...(remoteWire ? { reasoningEffortWithTools: remoteWire.reasoningEffortWithTools } : {})
  });
  if (issues.length > 0) throw new ProviderRequestLayoutError(issues);
  return rendered;
}

/**
 * A 422 naming one optional field: drop it for this and later requests when
 * that changes the serialized body. Returns whether a retry is worthwhile.
 */
export function tryDropUnsupportedWireParameter(
  config: WireConfig,
  responsesUnavailable: boolean,
  error: unknown,
  request: ChatCompletionRequest,
  stream: boolean,
  omittedFields: Set<string>
): boolean {
  if (omittedFields.size >= 8) return false;
  const policy = remoteWirePolicyOf(config, request.model);
  if (!policy) return false;
  const field = resolveUnprocessableDropParameter(error, policy);
  if (!field || omittedFields.has(field)) return false;
  const before = renderGatewayTransport(
    config,
    responsesUnavailable,
    request,
    stream,
    omittedFields
  ).serialized;
  const nextFields = new Set(omittedFields);
  nextFields.add(field);
  const after = renderGatewayTransport(
    config,
    responsesUnavailable,
    request,
    stream,
    nextFields
  ).serialized;
  if (before === after) return false;
  omittedFields.add(field);
  recordLearnedOmittedWireField(
    request.model,
    field,
    gatewayServingIdentity(config, request.model)
  );
  return true;
}

/**
 * A 400/422 asking for the other spelling of the output-token limit: latch the
 * rename for this serving identity (the next render applies it) when the body
 * we sent still carries the rejected spelling. Free re-attempts are bounded by
 * the retry loop, and a latched rename removes its own trigger.
 */
export function tryRenameUnsupportedWireParameter(
  config: WireConfig,
  responsesUnavailable: boolean,
  error: unknown,
  request: ChatCompletionRequest,
  stream: boolean,
  omittedFields: ReadonlySet<string>
): boolean {
  const rename = resolveUnprocessableRename(error);
  if (!rename) return false;
  const sent = renderGatewayTransport(
    config,
    responsesUnavailable,
    request,
    stream,
    omittedFields
  ).serialized;
  if (!Object.hasOwn(JSON.parse(sent) as Record<string, unknown>, rename.from)) return false;
  return recordLearnedWireRename(
    request.model,
    rename,
    gatewayServingIdentity(config, request.model)
  );
}
