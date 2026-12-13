import type { ListingRow } from "./model-listing-facts.js";
import type { ServingModelDescriptor } from "./serving-model-discovery.js";
import { servesAsLocalStack } from "./context-window-discovery.js";

/** What the runtime knows about one picker choice; every field is omitted when it is not known. */
export interface ModelChoiceFacts {
  /** The name the catalog or provider gives the model; never derived from the id. */
  displayName?: string;
  /** Tokens the server serves (or the window learned for it) — absent for a model that is not loaded. */
  contextTokens?: number;
  /** Where it runs: on this machine or network (`local`) or at a hosted provider. */
  hosting?: "local" | "hosted";
  /** A local server's own listing says whether the model is in memory right now. */
  loaded?: boolean;
}

const LISTING_CONTEXT_KEYS = [
  "max_model_len",
  "context_length",
  "context_window",
  "context_size"
] as const;

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/** The facts of one model from the evidence the discovery plane holds; pure, no I/O. */
export function modelChoiceFacts(input: {
  provider: string;
  model: string;
  /** The provider's endpoint; without it neither hosting nor a window is claimed. */
  baseUrl: string | undefined;
  descriptor: ServingModelDescriptor | undefined;
  listingRow: ListingRow | undefined;
  /** The window a probe read from the server for this model. */
  discoveredContextTokens: number | undefined;
  /** The window a rejected request taught for this model. */
  learnedContextTokens: number | undefined;
}): ModelChoiceFacts {
  const { descriptor, listingRow, model } = input;
  const exact = descriptor?.identity.status === "exact-match" ? descriptor : undefined;
  const nameOf = (value: unknown): string | undefined =>
    typeof value === "string" && value.trim() && value.trim() !== model ? value.trim() : undefined;
  const displayName = nameOf(exact?.displayName.value) ?? nameOf(listingRow?.name);
  const loaded = exact?.loaded?.value;
  const served =
    input.discoveredContextTokens ??
    positive(exact?.contextTokens.value) ??
    LISTING_CONTEXT_KEYS.map((key) => positive(listingRow?.[key])).find((v) => v !== undefined);
  const contextTokens =
    loaded === false || served === undefined
      ? undefined
      : Math.min(served, input.learnedContextTokens ?? served);
  const hosting = input.baseUrl
    ? servesAsLocalStack(input.baseUrl, input.provider)
      ? "local"
      : "hosted"
    : undefined;
  return {
    ...(displayName ? { displayName } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(hosting ? { hosting } : {}),
    ...(loaded !== undefined ? { loaded } : {})
  };
}

/** The host's hands for `modelChoiceFactsResolver`: where each piece of evidence is held. */
export interface ModelChoiceEvidence {
  /** The endpoint a provider id talks to. */
  endpointOf(provider: string): string | undefined;
  /** The live listing held for that endpoint. */
  listingFor(baseUrl: string): readonly ListingRow[] | undefined;
  /** The window probed from that server for a model. */
  discoveredContextTokens(baseUrl: string, model: string): number | undefined;
  /** The serving descriptor recorded for a model on that endpoint. */
  descriptorOf(baseUrl: string, model: string): ServingModelDescriptor | undefined;
  /** The window learned from a rejected request. */
  learnedContextTokens(model: string): number | undefined;
}

/** `modelChoiceFacts` bound to the host's evidence: the `facts` of `buildModelChoices`. */
export function modelChoiceFactsResolver(
  evidence: ModelChoiceEvidence
): (ref: { provider: string; model: string }) => ModelChoiceFacts {
  return ({ provider, model }) => {
    const baseUrl = evidence.endpointOf(provider)?.trim() || undefined;
    return modelChoiceFacts({
      provider,
      model,
      baseUrl,
      descriptor: baseUrl ? evidence.descriptorOf(baseUrl, model) : undefined,
      listingRow: baseUrl
        ? evidence.listingFor(baseUrl)?.find((row) => row.id === model)
        : undefined,
      discoveredContextTokens: baseUrl
        ? evidence.discoveredContextTokens(baseUrl, model)
        : undefined,
      learnedContextTokens: evidence.learnedContextTokens(model)
    });
  };
}
