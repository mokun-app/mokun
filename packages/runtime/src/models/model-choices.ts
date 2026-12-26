import type { ProviderModelRef } from "./model-availability.js";
import type { ModelChoicePause } from "../settings/connected-providers.js";
import type { ModelChoiceFacts } from "./model-choice-facts.js";

/** One selectable model in the chat picker, with the provider it runs on. */
export interface ModelChoice extends ModelChoiceFacts {
  provider: string;
  /** Display name of the provider: registry name, or a custom slot's own name. Never a URL. */
  providerLabel: string;
  model: string;
  /** The provider's credential does not work: the model stays checked but cannot be picked. */
  paused?: ModelChoicePause;
}

/**
 * The chat picker's list, in the Mac picker's order: providers by first
 * appearance in the checked list, models in checked order inside each
 * provider. An empty checked list falls back to the live provider's own model
 * (`seed`); a model a live listing proves gone is hidden.
 */
export function buildModelChoices(args: {
  /** Checked models; a user `label` becomes the choice's `displayName` over any catalog name. */
  enabled: readonly (ProviderModelRef & { label?: string })[];
  seed: ProviderModelRef | null;
  unavailable: readonly ProviderModelRef[];
  providerLabel: (provider: string) => string;
  /** What the runtime knows about a choice (`modelChoiceFacts`); absent facts are omitted. */
  facts?: (ref: ProviderModelRef) => ModelChoiceFacts;
  /** Why a provider's models cannot be picked (`pauseOf`); absent when they can. */
  paused?: (provider: string) => ModelChoicePause | undefined;
}): ModelChoice[] {
  const source: readonly (ProviderModelRef & { label?: string })[] =
    args.enabled.length > 0 ? args.enabled : args.seed ? [args.seed] : [];
  const gone = new Set(args.unavailable.map((ref) => `${ref.provider}\0${ref.model}`));
  const order: string[] = [];
  const buckets = new Map<string, { model: string; label?: string }[]>();
  for (const { provider, model, label } of source) {
    if (!provider || gone.has(`${provider}\0${model}`)) continue;
    const entry = label ? { model, label } : { model };
    const bucket = buckets.get(provider);
    if (bucket) bucket.push(entry);
    else {
      order.push(provider);
      buckets.set(provider, [entry]);
    }
  }
  return order.flatMap((provider) => {
    const providerLabel = args.providerLabel(provider);
    const paused = args.paused?.(provider);
    return (buckets.get(provider) ?? []).map(({ model, label }) => ({
      provider,
      providerLabel,
      model,
      ...args.facts?.({ provider, model }),
      ...(paused ? { paused } : {}),
      ...(label ? { displayName: label } : {})
    }));
  });
}
