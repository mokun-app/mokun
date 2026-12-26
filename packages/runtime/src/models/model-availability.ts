/**
 * Model availability — is the session's model id still offered by its
 * provider? A persisted chat keeps its `activeProvider` + `activeModel`
 * forever; when the provider retires or renames that id, the next submit was
 * accepted and only then failed. This owner answers before a submit is
 * accepted, from evidence only:
 *
 * - `absent` needs a provider whose listing is authoritative
 *   (`ProviderMeta.authoritativeModelCatalog`) AND a successful live listing
 *   (`ProviderGateway.knownModelCatalog`) re-fetched at check time that lacks
 *   the exact id (or the provider's declared unlisted forms, see
 *   `ProviderMeta.unlistedIdForms`). Ids are compared exactly — never
 *   fuzzy-matched.
 * - Everything else is `unknown` and fails OPEN: local servers (llama.cpp
 *   ignores the id, LM Studio loads on demand), custom endpoints, providers
 *   with unlisted aliases / deployments / routing suffixes, a failed or
 *   fallback listing, or an empty one.
 *
 * The rejection itself carries `ProviderFailureKind` `model_not_found`.
 */

import { type ProviderGateway, type ProviderMeta, type ProviderType } from "./provider-types.js";
import { PROVIDER_REGISTRY } from "./provider-registry.js";

export type ModelAvailability = "available" | "absent" | "unknown";

type CatalogGateway = Pick<ProviderGateway, "listModels" | "knownModelCatalog">;

/** Display name of a registry provider, else the raw id. */
export function providerDisplayName(provider: string): string {
  const meta = Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, provider)
    ? PROVIDER_REGISTRY[provider as ProviderType]
    : undefined;
  return meta?.name ?? provider;
}

function authoritativeMeta(provider: string): ProviderMeta | undefined {
  if (!Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, provider)) return undefined;
  const meta = PROVIDER_REGISTRY[provider as ProviderType];
  return meta.authoritativeModelCatalog === true ? meta : undefined;
}

/** Whether a live listing of this provider can prove an id gone (else it never hides anything). */
export function listingDecidesAvailability(provider: string): boolean {
  return authoritativeMeta(provider.trim()) !== undefined;
}

/** A listing as an array (the gateway's evidence) or a set (the catalog owner's held ids). */
type ListedIds = readonly string[] | ReadonlySet<string>;

function listedCount(ids: ListedIds): number {
  return "size" in ids ? ids.size : ids.length;
}

function isListed(ids: ListedIds, id: string): boolean {
  return "size" in ids ? ids.has(id) : ids.includes(id);
}

/** Offered through an unlisted form (`ProviderMeta.unlistedIdForms`) the listing cannot show. */
function offeredUnlisted(forms: ProviderMeta["unlistedIdForms"], ids: ListedIds, id: string) {
  if (!forms) return "no" as const;
  if (forms.passthroughPrefixes?.some((prefix) => id.startsWith(prefix))) return "unknown" as const;
  const at = forms.variantSeparator ? id.lastIndexOf(forms.variantSeparator) : -1;
  if (at <= 0 || !forms.variantSeparator) return "no" as const;
  const variant = id.slice(at + forms.variantSeparator.length);
  if (forms.listedVariants?.includes(variant)) return "no" as const;
  return isListed(ids, id.slice(0, at)) ? ("available" as const) : ("no" as const);
}

/** Pure verdict for one id against one listing. */
export function resolveModelAvailability(args: {
  provider: string;
  modelId: string;
  catalog: { ids: ListedIds } | undefined;
}): ModelAvailability {
  const modelId = args.modelId.trim();
  const meta = authoritativeMeta(args.provider.trim());
  if (!modelId || !meta) return "unknown";
  const ids = args.catalog?.ids;
  if (!ids || listedCount(ids) === 0) return "unknown";
  if (isListed(ids, modelId)) return "available";
  const unlisted = offeredUnlisted(meta.unlistedIdForms, ids, modelId);
  return unlisted === "no" ? "absent" : unlisted;
}

export interface ProviderModelRef {
  provider: string;
  model: string;
}

/**
 * The checked models a live listing proves gone — what a model picker hides.
 * `listedIds` answers per provider with the ids of a live listing, or
 * `undefined` without one (a down provider hides nothing). `keep` is the pick
 * a chat is on: it never vanishes from under it.
 */
export function unavailableEnabledModels(args: {
  enabled: readonly ProviderModelRef[];
  listedIds: (provider: string) => ReadonlySet<string> | undefined;
  keep?: ProviderModelRef;
}): ProviderModelRef[] {
  const listings = new Map<string, ReadonlySet<string> | undefined>();
  const gone: ProviderModelRef[] = [];
  for (const { provider, model } of args.enabled) {
    if (args.keep?.provider === provider && args.keep.model === model) continue;
    if (!listings.has(provider)) {
      listings.set(
        provider,
        listingDecidesAvailability(provider) ? args.listedIds(provider) : undefined
      );
    }
    const ids = listings.get(provider);
    if (
      ids &&
      resolveModelAvailability({ provider, modelId: model, catalog: { ids } }) === "absent"
    ) {
      gone.push({ provider, model });
    }
  }
  return gone;
}

/**
 * Submit-time check. No network unless the cached listing already says
 * `absent`; then the listing is refreshed once and only a FRESH listing that
 * still lacks the id yields `absent` (a model released after the cached
 * listing must not be rejected). Never throws.
 */
export async function checkModelAvailability(args: {
  provider: string;
  modelId: string;
  gateway: CatalogGateway;
  now?: () => number;
}): Promise<ModelAvailability> {
  const { provider, modelId, gateway } = args;
  const cached = resolveModelAvailability({
    provider,
    modelId,
    catalog: gateway.knownModelCatalog?.()
  });
  if (cached !== "absent") return cached;
  const refreshStartedAt = (args.now ?? Date.now)();
  try {
    await gateway.listModels(true);
  } catch (error) {
    console.error("[model-availability] catalog refresh failed; not blocking the submit:", error);
    return "unknown";
  }
  const fresh = gateway.knownModelCatalog?.();
  // A failed refresh may hand back the old listing without throwing.
  if (!fresh || fresh.fetchedAt < refreshStartedAt) return "unknown";
  return resolveModelAvailability({ provider, modelId, catalog: fresh });
}
