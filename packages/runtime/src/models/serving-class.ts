import type { ServingClass } from "../contracts/task-shape.js";
import { isCustomProviderId } from "../settings/global-provider-settings.js";
import type { ModelReliabilityTier } from "./model-runtime-profile.js";
import { isLocalProvider } from "./provider-types.js";
import { isSelfHostedProviderUrl } from "./provider-url-utils.js";

export function resolveServingClass(input: {
  providerUrl?: string;
  provider?: string;
  reliabilityTier?: ModelReliabilityTier;
}): ServingClass {
  const url = input.providerUrl?.trim() ?? "";
  const provider = input.provider?.trim();
  // Hosted registry identity is part of the live serving-class owner (URL +
  // provider), not a model-name fork. A leftover loopback `providerUrl` from a
  // previous local stack must not demote OpenRouter/OpenAI/….
  if (isHostedRegistryProvider(provider)) return "hosted";
  // Same predicate as the serving-model registry: a `custom` / OpenAI-compatible
  // endpoint on a LAN, tailnet or `.local` host is a self-hosted stack.
  const local = url.length === 0 || isSelfHostedProviderUrl(url);
  if (!local) return "hosted";
  if (input.reliabilityTier === "capable") return "local_capable";
  return "local_fragile";
}

/** Whether the live provider facts name a cloud endpoint rather than a self-hosted stack. */
export function isHostedServing(input: { providerUrl?: string; provider?: string }): boolean {
  return resolveServingClass(input) === "hosted";
}

/** Settings `provider` ids that are cloud APIs (`custom` and its `custom:<slot>` ids stay URL-owned). */
function isHostedRegistryProvider(provider?: string): boolean {
  const normalized = provider?.trim().toLowerCase();
  if (
    !normalized ||
    normalized === "custom" ||
    normalized === "openai-compatible" ||
    isCustomProviderId(normalized)
  ) {
    return false;
  }
  return !isLocalProvider(normalized);
}

/**
 * Live serving facts for {@link resolveServingClass}: hosted registry identity
 * and a non-loopback URL win over leftover localhost / generic gateway ids.
 */
export function resolveLiveProviderContext(input: {
  endpointUrl?: string | undefined;
  settingsBaseUrl?: string | undefined;
  gatewayIdentity?: string | undefined;
  settingsProvider?: string | undefined;
}): { providerUrl?: string; provider?: string } {
  const settingsProvider = input.settingsProvider?.trim();
  const gatewayIdentity = input.gatewayIdentity?.trim();
  const provider = isHostedRegistryProvider(settingsProvider)
    ? settingsProvider
    : gatewayIdentity && gatewayIdentity !== "openai-compatible"
      ? gatewayIdentity
      : settingsProvider || undefined;

  const urls = [input.endpointUrl, input.settingsBaseUrl]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  const hostedUrl = urls.find((url) => !isSelfHostedProviderUrl(url));
  const providerUrl = hostedUrl ?? urls[0];
  return {
    ...(providerUrl ? { providerUrl } : {}),
    ...(provider ? { provider } : {})
  };
}

/** The serving class of the endpoint a gateway talks to, from its live facts. */
export function resolveLiveServingClass(
  input: Parameters<typeof resolveLiveProviderContext>[0],
  reliabilityTier?: ModelReliabilityTier
): ServingClass {
  return resolveServingClass({
    ...resolveLiveProviderContext(input),
    ...(reliabilityTier ? { reliabilityTier } : {})
  });
}
