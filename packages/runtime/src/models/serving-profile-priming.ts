import type { ServingCapabilityIdentity } from "../provider/request-context-identity.js";
import { isSelfHostedProviderUrl } from "../provider/provider-url-utils.js";
import { primeHuggingFaceModel } from "./huggingface-model-identity.js";
import { modelIdentityTargets } from "./model-identity.js";
import { modelsDevNeedsPriming, primeModelsDevModel } from "./models-dev-catalog.js";
import {
  primeBundledModel,
  primeListedAncestor,
  primeListedModel
} from "./models-dev-model-list.js";
import {
  resolveServingModelRuntimeProfile,
  type ModelRuntimeProfile
} from "./model-runtime-profile.js";
import { getServingModelDescriptor, servingModelIdentityHints } from "./serving-model-registry.js";

/**
 * The serving profile with the outside catalogs consulted first: a family row
 * describes a family, a catalog record this very model. Looked up once per
 * pick, and again once the catalog's cooldown (unreachable) or TTL passed. What
 * the server itself reports beats both (`resolveServingModelRuntimeProfile`).
 *
 * A hosted endpoint is described by its provider's entry on models.dev, since
 * a host may serve less than the model can do. The user's own server is
 * described by the model's own record, by name (`models-dev-model-list.ts`).
 * Only a name neither a row nor a list knows is asked about on the Hub.
 */
export async function resolvePrimedServingProfile(
  modelId: string,
  identity: ServingCapabilityIdentity
): Promise<ModelRuntimeProfile> {
  const profile = resolveServingModelRuntimeProfile(modelId, identity);
  if (!identity.endpointUrl && profile.label !== modelId) return profile;
  if (!modelsDevNeedsPriming(modelId, identity.provider)) return profile;
  await primeServedModel(modelId, identity, profile.label === modelId);
  return resolveServingModelRuntimeProfile(modelId, identity);
}

async function primeServedModel(
  modelId: string,
  identity: ServingCapabilityIdentity,
  unknownFamily: boolean
): Promise<void> {
  const { endpointUrl, provider } = identity;
  const served = { modelId, provider };
  const ids = [
    modelId,
    ...modelIdentityTargets(modelId, endpointUrl),
    ...servingModelIdentityHints(getServingModelDescriptor(endpointUrl, modelId))
  ];
  const selfHosted = !!endpointUrl && isSelfHostedProviderUrl(endpointUrl);
  const listed = selfHosted
    ? await primeListedModel(served, ids)
    : ((await primeModelsDevModel(modelId, provider, {}, endpointUrl)) ??
      primeBundledModel(served, ids));
  if (listed) return;
  const card = unknownFamily ? await primeHuggingFaceModel(modelId) : undefined;
  if (card && (await primeListedModel(served, [card.id, ...(card.baseModels ?? [])]))) return;
  if (selfHosted) primeListedAncestor(served, ids);
}
