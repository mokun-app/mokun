/**
 * The Providers pane's list as the runtime decides it: which providers are
 * set up, in the order they were added, and whether each one's credential
 * works. Pure; the host supplies the facts (keys, the catalog's last answer,
 * the plan sign-in) and ships the rows in the state snapshot
 * (`connectedProviders`).
 */

import type { AppSettings } from "./app-settings.js";
import { type ProviderType } from "../models/provider-types.js";
import { PROVIDER_REGISTRY, isLocalProvider } from "../models/provider-registry.js";
import {
  enabledModelsForPicker,
  listCustomProviderSlots,
  resolveCustomSlot
} from "./provider-catalog-settings.js";
import {
  customProviderWireId,
  isCustomProviderId,
  LEGACY_CUSTOM_SLOT_ID
} from "../models/custom-provider-id.js";
import { isSelfHostedProviderUrl } from "../models/provider-url-utils.js";
import { defaultProviderId } from "../models/role-provider-policy.js";

export type ConnectedProviderKind = "local" | "apiKey" | "plan" | "custom";
export type ProviderCredential = "ok" | "missing" | "rejected" | "expired" | "notRequired";
/** Why a checked model cannot be picked right now; it stays checked. */
export type ModelChoicePause = "needsKey" | "keyRejected" | "signInExpired";

/** One provider in the Providers list. */
export interface ConnectedProviderRow {
  /** Wire id, the same as `listProviders` and `providerCatalogStatus`. */
  provider: string;
  /** Registry name or a custom slot's own name. */
  label: string;
  kind: ConnectedProviderKind;
  /** Checked models of this provider. */
  enabledModelCount: number;
  credential: ProviderCredential;
  /** The provider chats run on; at most one row has it. */
  isLive: boolean;
  /** Served from this machine, the LAN or a tailnet rather than a hosted API. */
  selfHosted: boolean;
}

/** The ChatGPT plan sign-in as the credential sees it; `unknown` until the session file was read. */
export type PlanCredential = "ok" | "missing" | "expired" | "unknown";

/** What the host knows about credentials; every lookup is sync and never touches the network. */
export interface CredentialEvidence {
  /** The key the settings hold for a provider, empty when none. */
  keyOf(provider: string): string;
  /** The provider's last listing was turned away with HTTP 401/403. */
  rejected(provider: string): boolean;
  plan(): PlanCredential;
  /** The host has announced keys that have not arrived yet: a missing key is not known to be missing. */
  keysPending: boolean;
}

function isRegistered(provider: string): provider is ProviderType {
  return Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, provider);
}

export function providerKindOf(provider: string): ConnectedProviderKind {
  if (isCustomProviderId(provider)) return "custom";
  if (isLocalProvider(provider)) return "local";
  if (isRegistered(provider) && PROVIDER_REGISTRY[provider].signIn) return "plan";
  return "apiKey";
}

/**
 * Whether the provider's credential works. A hosted provider needs its key; a
 * local server or custom endpoint runs keyless and only a key it turned away
 * counts against it — a keyless endpoint that answers 401 somewhere still
 * serves chats, so its models are never paused for it.
 */
export function providerCredential(
  provider: string,
  evidence: CredentialEvidence
): ProviderCredential {
  const kind = providerKindOf(provider);
  if (kind === "plan") {
    const plan = evidence.plan();
    return plan === "unknown" ? "ok" : plan === "expired" ? "expired" : plan;
  }
  const hasKey = evidence.keyOf(provider).trim().length > 0;
  const rejected = evidence.rejected(provider);
  if (kind === "apiKey") {
    if (!hasKey) return evidence.keysPending ? "ok" : "missing";
    return rejected ? "rejected" : "ok";
  }
  return hasKey && rejected ? "rejected" : "notRequired";
}

/** The pause a credential puts on the provider's checked models; none when it works. */
export function pauseOf(credential: ProviderCredential): ModelChoicePause | undefined {
  switch (credential) {
    case "missing":
      return "needsKey";
    case "rejected":
      return "keyRejected";
    case "expired":
      return "signInExpired";
    default:
      return undefined;
  }
}

/** The base URL a user typed for a local server; empty while it sits on the registry default. */
function explicitBaseUrl(settings: AppSettings, provider: string): string {
  const keyed = settings.providerBaseUrls?.[provider]?.trim() ?? "";
  if (keyed) return keyed;
  if (provider === "ollama") return settings.ollamaBaseUrl?.trim() ?? "";
  if (provider === "lmstudio") return settings.lmStudioBaseUrl?.trim() ?? "";
  return "";
}

function customIsSetUp(settings: AppSettings, provider: string): boolean {
  const slot = resolveCustomSlot(settings, provider);
  if (!slot) return false;
  return slot.id !== LEGACY_CUSTOM_SLOT_ID || slot.baseUrl.length > 0 || Boolean(slot.apiKey);
}

/** The legacy `custom` slot with no address, no key and no checked model: nothing the user did. */
function isUntouchedLegacySlot(settings: AppSettings, provider: string): boolean {
  if (!isCustomProviderId(provider) || customIsSetUp(settings, provider)) return false;
  if (resolveCustomSlot(settings, provider)?.id !== LEGACY_CUSTOM_SLOT_ID) return false;
  return !enabledModelsForPicker(settings).some((entry) => entry.provider === provider);
}

/**
 * Providers that are set up, in the order a fresh list would show them:
 * providers of the checked models as the picker orders them, then custom slots, then every other provider with a key, a typed local
 * address or a plan sign-in.
 */
export function configuredProviders(
  settings: AppSettings,
  evidence: Pick<CredentialEvidence, "keyOf" | "plan">
): string[] {
  const found = new Set<string>();
  for (const { provider } of enabledModelsForPicker(settings)) found.add(provider);
  for (const slot of listCustomProviderSlots(settings)) {
    const id = customProviderWireId(slot.id);
    if (customIsSetUp(settings, id)) found.add(id);
  }
  for (const id of Object.keys(PROVIDER_REGISTRY)) {
    if (id === "custom" || found.has(id)) continue;
    const kind = providerKindOf(id);
    const planned =
      kind === "plan" && evidence.plan() !== "missing" && evidence.plan() !== "unknown";
    const keyed = kind === "apiKey" && evidence.keyOf(id).trim().length > 0;
    const typed = kind === "local" && explicitBaseUrl(settings, id).length > 0;
    if (planned || keyed || typed) found.add(id);
  }
  return [...found];
}

/** A provider id the list may hold: a registry provider or an existing custom slot. */
function isListable(settings: AppSettings, provider: string): boolean {
  if (isCustomProviderId(provider)) return resolveCustomSlot(settings, provider) !== undefined;
  return isRegistered(provider);
}

/**
 * The list order after a settings save. Providers stay where they were; a
 * provider that is no longer set up leaves unless the client still lists it
 * (a provider just added, before its key); `requested` entries and newly set-up
 * providers append in that order. The legacy `custom` slot every fresh install
 * carries is the exception: clients echo the whole order on every save, so an
 * untouched one that is already listed cannot tell "just added" from "never
 * removed" and leaves; it is kept only on the save that adds it.
 */
export function reconcileProviderOrder(
  settings: AppSettings,
  args: {
    previous: readonly string[] | undefined;
    /** The order the saving client sent; only its additions count. */
    requested: readonly string[] | undefined;
    configured: readonly string[];
  }
): string[] {
  const configured = new Set(args.configured);
  const requested = new Set(args.requested ?? []);
  const order: string[] = [];
  const listed = new Set((args.previous ?? []).map((id) => id.trim()));
  const keep = (id: string, wanted: boolean): void => {
    const provider = id.trim();
    if (!provider || order.includes(provider) || !wanted) return;
    if (listed.has(provider) && isUntouchedLegacySlot(settings, provider)) return;
    if (isListable(settings, provider)) order.push(provider);
  };
  for (const id of args.previous ?? []) keep(id, configured.has(id.trim()) || requested.has(id));
  for (const id of args.requested ?? []) keep(id, true);
  for (const id of args.configured) keep(id, true);
  return order;
}

/** Display name of a provider wire id: a custom slot's own name, else the registry's (the id as last resort). */
export function providerLabelOf(settings: AppSettings, provider: string): string {
  const slot = listCustomProviderSlots(settings).find(
    (candidate) => customProviderWireId(candidate.id) === provider
  );
  if (slot) return slot.name.trim() || "Custom";
  if (isCustomProviderId(provider)) return "Custom";
  return isRegistered(provider) ? PROVIDER_REGISTRY[provider].name : provider;
}

/** A local server always; any other provider by the endpoint it is pointed at. */
export function isSelfHostedProvider(provider: string, endpoint: string): boolean {
  if (providerKindOf(provider) === "local") return true;
  return endpoint.trim().length > 0 && isSelfHostedProviderUrl(endpoint);
}

/**
 * The rows of the Providers list. The persisted `providerOrder` leads; a
 * provider that is set up but not yet in it follows, so a list is never
 * missing a provider because a save has not run.
 */
export function buildConnectedProviders(
  settings: AppSettings,
  evidence: CredentialEvidence,
  endpointOf: (provider: string) => string
): ConnectedProviderRow[] {
  const configured = configuredProviders(settings, evidence);
  const order = reconcileProviderOrder(settings, {
    previous: settings.providerOrder,
    requested: settings.providerOrder,
    configured
  });
  const counts = new Map<string, number>();
  for (const { provider } of enabledModelsForPicker(settings)) {
    counts.set(provider, (counts.get(provider) ?? 0) + 1);
  }
  const live = defaultProviderId(settings);
  return order.map((provider) => ({
    provider,
    label: providerLabelOf(settings, provider),
    kind: providerKindOf(provider),
    enabledModelCount: counts.get(provider) ?? 0,
    credential: providerCredential(provider, evidence),
    isLive: provider === live,
    selfHosted: isSelfHostedProvider(provider, endpointOf(provider))
  }));
}
