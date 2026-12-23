import type { ServingCapabilityIdentity } from "../provider/request-context-identity.js";
import { isSelfHostedProviderUrl } from "../provider/provider-url-utils.js";
import { primeHuggingFaceModel } from "./huggingface-model-identity.js";
import { modelsDevNeedsPriming, primeModelsDevModel } from "./models-dev-catalog.js";
import { listedModel, refreshModelList } from "./models-dev-model-list.js";
import {
  isKnownModel,
  resolveServingModelRuntimeProfile,
  type ModelRuntimeProfile
} from "./model-runtime-profile.js";
import { getServingModelDescriptor, servingModelIdentityHints } from "./serving-model-registry.js";

/**
 * The serving profile with the outside sources asked first. A hosted endpoint
 * is described by its provider's entry on models.dev, since a host may serve
 * less than the model can do; it is looked up once per pick, and again once
 * the catalog's cooldown (unreachable) or TTL passed. Weights on the user's
 * own server are described by the model's own record. A name this build does
 * not list may be newer than it, so the live list is read; only a name still
 * unknown then is asked about on the Hub. What the server itself reports beats
 * all of them (`resolveServingModelRuntimeProfile`).
 */
export async function resolvePrimedServingProfile(
  modelId: string,
  identity: ServingCapabilityIdentity
): Promise<ModelRuntimeProfile> {
  const { endpointUrl, provider } = identity;
  const hosted = !!endpointUrl && !isSelfHostedProviderUrl(endpointUrl);
  const described =
    hosted &&
    (!modelsDevNeedsPriming(modelId, provider) ||
      (await primeModelsDevModel(modelId, provider, {}, endpointUrl)));
  if (!described) {
    const hints = servingModelIdentityHints(getServingModelDescriptor(endpointUrl, modelId));
    if (!listedModel([modelId, ...hints])?.exact) await refreshModelList();
    if (!isKnownModel(modelId, hints)) await primeHuggingFaceModel(modelId);
  }
  return resolveServingModelRuntimeProfile(modelId, identity);
}
