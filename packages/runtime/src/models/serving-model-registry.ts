import {
  resolveEndpointDialect,
  type ServingCapabilityIdentity
} from "../provider/request-context-identity.js";
import type { ServingModelDescriptor } from "./serving-model-discovery.js";
import type { ReasoningCapability } from "./lmstudio-reasoning-capabilities.js";
import { clearLearnedVisionServingUnavailable } from "./vision-serving-capability.js";
import { isSelfHostedProviderUrl } from "../provider/provider-url-utils.js";

/**
 * Process-local live serving observations, scoped by endpoint and requested id.
 * Static catalogs never write here: entries describe one concrete server load.
 */
const descriptors = new Map<string, ServingModelDescriptor>();

function registryKey(endpointUrl: string, requestedModelId: string): string {
  return JSON.stringify({
    endpoint: resolveEndpointDialect(endpointUrl),
    requestedModelId: requestedModelId.trim()
  });
}

export function recordServingModelDescriptor(
  endpointUrl: string,
  descriptor: ServingModelDescriptor
): void {
  if (!endpointUrl || !descriptor.requestedModelId.trim()) return;
  descriptors.set(registryKey(endpointUrl, descriptor.requestedModelId), descriptor);
  const { vision } = descriptor.capabilities;
  if (vision.status === "reported" && vision.value === true) {
    clearLearnedVisionServingUnavailable(endpointUrl, descriptor.requestedModelId);
  }
}

export function getServingModelDescriptor(
  endpointUrl: string | undefined,
  requestedModelId: string
): ServingModelDescriptor | undefined {
  if (!endpointUrl || !requestedModelId.trim()) return undefined;
  return descriptors.get(registryKey(endpointUrl, requestedModelId));
}

const servedReasoning = new Map<string, ReasoningCapability>();

/** What the server's own answer (its listing, or the template it serves) says about a model's thinking. */
export function recordServedReasoningCapability(
  endpointUrl: string,
  modelId: string,
  capability: ReasoningCapability
): void {
  servedReasoning.set(registryKey(endpointUrl, modelId), capability);
}

export function servedReasoningCapability(
  endpointUrl: string | undefined,
  modelId: string
): ReasoningCapability | undefined {
  if (!endpointUrl || !modelId.trim()) return undefined;
  return servedReasoning.get(registryKey(endpointUrl, modelId));
}

/** The `reasoning_effort` values the server's own listing says it takes for a model. */
export function servingDeclaresReasoningEffort(
  endpointUrl: string,
  modelId: string,
  effort: string
): boolean {
  const capability = servedReasoningCapability(endpointUrl, modelId);
  if (capability?.source !== "declared") return false;
  return (
    capability.allowedOptions.includes(effort) || Object.hasOwn(capability.aliases ?? {}, effort)
  );
}

/**
 * Endpoints whose gateway knows every model itself, loaded or not
 * (`provider/local-engine-gateway.ts`), and records what it knows on demand. The
 * server there answers for the one model it has loaded, whatever name it is
 * asked about, so it is not probed.
 */
const describers = new Map<string, (modelId: string) => Promise<void>>();

export function describeEndpointModelsBy(
  endpointUrl: string,
  describe: (modelId: string) => Promise<void>
): void {
  describers.set(resolveEndpointDialect(endpointUrl), describe);
}

/** Has the endpoint's gateway record the model; false where the server itself is to be asked. */
export async function describedByGateway(endpointUrl: string, modelId?: string): Promise<boolean> {
  const describe = describers.get(resolveEndpointDialect(endpointUrl));
  if (!describe) return false;
  if (modelId) await describe(modelId);
  return true;
}

/** Test/process reset; endpoint changes need no reset because keys are scoped. */
export function resetServingModelDescriptors(): void {
  descriptors.clear();
  servedReasoning.clear();
  servedModels.clear();
}

/**
 * The model a HOSTED endpoint reported running for a requested id (response
 * `model`). An Azure deployment or a relay alias names no catalog record; the
 * server's answer does. Self-hosted servers are never asked: a local stack
 * may echo a placeholder (`gpt-3.5-turbo`) that would borrow a hosted
 * model's facts.
 */
const servedModels = new Map<string, string>();

export function getObservedServedModel(
  endpointUrl: string | undefined,
  requestedModelId: string
): string | undefined {
  if (!endpointUrl || !requestedModelId.trim()) return undefined;
  return servedModels.get(registryKey(endpointUrl, requestedModelId));
}

/** Pass chunks through; remember the first `model` a hosted server reports that differs from the request. */
export async function* observeServedModel<T extends { model?: string }>(
  endpointUrl: string,
  requestedModelId: string,
  chunks: AsyncIterable<T>
): AsyncGenerator<T> {
  let observing = !isSelfHostedProviderUrl(endpointUrl);
  for await (const chunk of chunks) {
    if (observing && typeof chunk.model === "string" && chunk.model.trim()) {
      observing = false;
      recordObservedServedModel(endpointUrl, requestedModelId, chunk.model);
    }
    yield chunk;
  }
}

export function recordObservedServedModel(
  endpointUrl: string,
  requestedModelId: string,
  observedModelId: string
): void {
  const requested = requestedModelId.trim();
  const observed = observedModelId.trim();
  if (!endpointUrl || !requested || !observed || observed === requested) return;
  if (isSelfHostedProviderUrl(endpointUrl)) return;
  servedModels.set(registryKey(endpointUrl, requested), observed);
}

/**
 * Only an exact provider match is an identity hint. A sole loaded instance is
 * useful serving evidence, but it does not prove that an arbitrary alias names
 * those weights.
 */
export function servingModelIdentityHints(
  descriptor: ServingModelDescriptor | undefined
): string[] {
  if (!descriptor || descriptor.identity.status !== "exact-match") return [];
  const hints = [descriptor.observedModelId, descriptor.modelPathHint.value].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  return [...new Set(hints)];
}

/** Capability-cache boundary for one concrete model load/template. */
export function capabilityIdentityFromDescriptor(
  descriptor: ServingModelDescriptor | undefined,
  base: ServingCapabilityIdentity
): ServingCapabilityIdentity {
  if (!descriptor) return base;
  const templateFingerprint = descriptor.templateFingerprint.value;
  return {
    ...base,
    ...(templateFingerprint ? { templateFingerprint } : {}),
    instanceFingerprint: descriptor.fingerprint.fingerprint
  };
}

/** What a gateway reports about where it serves; mocks and hosted gateways may report neither. */
interface ServingGatewayProbe {
  getEndpointUrl?: () => string | undefined;
  getProviderIdentity?: () => string | undefined;
}

export function gatewayEndpointUrl(gateway: ServingGatewayProbe | undefined): string | undefined {
  return gateway?.getEndpointUrl?.();
}

/** Capability identity of the gateway that serves `model`. */
export function servingIdentityOf(
  gateway: ServingGatewayProbe,
  model: string
): ServingCapabilityIdentity {
  const provider = gateway.getProviderIdentity?.();
  const endpointUrl = gatewayEndpointUrl(gateway);
  return capabilityIdentityFromDescriptor(getServingModelDescriptor(endpointUrl, model), {
    ...(provider ? { provider } : {}),
    ...(endpointUrl ? { endpointUrl } : {})
  });
}
