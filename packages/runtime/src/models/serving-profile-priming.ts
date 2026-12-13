import type { ServingCapabilityIdentity } from "../provider/request-context-identity.js";
import { isSelfHostedProviderUrl } from "../provider/provider-url-utils.js";
import { primeHuggingFaceModel } from "./huggingface-model-identity.js";
import { modelsDevNeedsPriming, primeModelsDevModel } from "./models-dev-catalog.js";
import {
  resolveServingModelRuntimeProfile,
  type ModelRuntimeProfile
} from "./model-runtime-profile.js";

/**
 * The serving profile with the outside catalogs consulted first where they
 * know more than the family rows. A name no row knows is looked up on
 * models.dev and Hugging Face, then resolved again so the family row (not the
 * capable-unknown default) wins. A hosted endpoint is looked up on models.dev
 * once per pick even for a known family (again after an outage, once the
 * catalog's retry cooldown passed): the provider's window beats the family's
 * architecture maximum. A self-hosted server's window comes from the
 * server, so a known family never reaches the network there.
 */
export async function resolvePrimedServingProfile(
  modelId: string,
  identity: ServingCapabilityIdentity
): Promise<ModelRuntimeProfile> {
  const profile = resolveServingModelRuntimeProfile(modelId, identity);
  const unknown = profile.label === modelId;
  const hostedUnprimed =
    !!identity.endpointUrl &&
    !isSelfHostedProviderUrl(identity.endpointUrl) &&
    modelsDevNeedsPriming(modelId, identity.provider);
  if (!unknown && !hostedUnprimed) return profile;
  await Promise.all([
    primeModelsDevModel(modelId, identity.provider, {}, identity.endpointUrl),
    unknown ? primeHuggingFaceModel(modelId) : undefined
  ]);
  return resolveServingModelRuntimeProfile(modelId, identity);
}
