/**
 * Provider rows as the runtime lists them: wire entry validation, the wording of
 * its declared setup fields and notes, and the extra-slot naming rule. Shared
 * by the provider view and its tests; no React here.
 */

import { uiText } from "../../i18n/ui-text.js";

const LEGACY_CUSTOM_SLOT_ID = "default";

/** One field of a provider's setup form, declared by the runtime (`ProviderInfo.credentialFields`). */
export interface ProviderField {
  kind: string;
  /** Settings field, `map:<settings map>:<provider id>` or `slot:<provider id>:<field>`. */
  setting: string;
  placeholder: string;
  optional?: true;
  secret?: true;
}

export interface ProviderEntry {
  id: string;
  name: string;
  description: string;
  isLocal: boolean;
  requiresApiKey: boolean;
  defaultBaseUrl: string;
  docsUrl?: string;
  isActive: boolean;
  /** Catalog provider: key in `providerApiKeys[id]`, base URL in `providerBaseUrls[id]` (runtime-owned). */
  keyedCredentials?: boolean;
  /** Signs in with an account (no API key, no base URL); `chatgpt-plan` = the user's ChatGPT subscription. */
  signIn?: "chatgpt-plan";
  /** Official alternative endpoints (regions, plans) offered for the base URL. */
  baseUrlChoices?: Array<{ label: string; baseUrl: string }>;
  /** The setup form, in the order it is shown; absent for sign-in and own-engine rows. */
  credentialFields?: ProviderField[];
  /** Id of an explanatory note about the provider. */
  providerNotice?: string;
}

/**
 * Where a key is issued: a hosted provider's page. A local server has no key and its catalog `docsUrl` is the
 * product's home page, and a sign-in provider has no key at all, so neither offers one (Swift `keyPageUrl`).
 */
export function keyPageUrl(
  entry: Pick<ProviderEntry, "isLocal" | "docsUrl" | "signIn"> | undefined
): string | undefined {
  if (!entry || entry.isLocal || entry.signIn) return undefined;
  return entry.docsUrl;
}

export function readProviderEntry(value: unknown): ProviderEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.name !== "string" || typeof record.description !== "string") return null;
  if (typeof record.isLocal !== "boolean") return null;
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    isLocal: record.isLocal,
    requiresApiKey: record.requiresApiKey === true,
    defaultBaseUrl: typeof record.defaultBaseUrl === "string" ? record.defaultBaseUrl : "",
    ...(typeof record.docsUrl === "string" ? { docsUrl: record.docsUrl } : {}),
    isActive: record.isActive === true,
    ...(record.keyedCredentials === true ? { keyedCredentials: true } : {}),
    ...(record.signIn === "chatgpt-plan" ? { signIn: "chatgpt-plan" as const } : {}),
    ...(Array.isArray(record.baseUrlChoices)
      ? { baseUrlChoices: record.baseUrlChoices.flatMap(readBaseUrlChoice) }
      : {}),
    ...(Array.isArray(record.credentialFields)
      ? { credentialFields: record.credentialFields.flatMap(readProviderField) }
      : {}),
    ...(typeof record.providerNotice === "string" ? { providerNotice: record.providerNotice } : {})
  };
}

function readProviderField(value: unknown): ProviderField[] {
  if (typeof value !== "object" || value === null) return [];
  const { kind, setting, placeholder, optional, secret } = value as Record<string, unknown>;
  if (typeof kind !== "string" || typeof setting !== "string") return [];
  return [
    {
      kind,
      setting,
      placeholder: typeof placeholder === "string" ? placeholder : "",
      ...(optional === true ? { optional } : {}),
      ...(secret === true ? { secret } : {})
    }
  ];
}

function readBaseUrlChoice(value: unknown): Array<{ label: string; baseUrl: string }> {
  if (typeof value !== "object" || value === null) return [];
  const { label, baseUrl } = value as Record<string, unknown>;
  return typeof label === "string" && typeof baseUrl === "string" ? [{ label, baseUrl }] : [];
}

/** Settings key of a catalog provider's base URL override (`map:<settings map>:<provider id>`). */
export function keyedBaseUrlFieldKey(providerId: string): string {
  return `map:providerBaseUrls:${providerId}`;
}

/** Swift `CustomProviderSlot.nextExtraDisplayName` — extras start at "Custom 2". */
export function nextExtraDisplayName(slots: Array<Record<string, unknown>>): string {
  const extras = slots.filter(
    (slot) => String(slot.id ?? "") !== LEGACY_CUSTOM_SLOT_ID && String(slot.id ?? "").length > 0
  );
  const taken = new Set(
    extras.map((slot) =>
      typeof slot.name === "string" && slot.name.trim().length > 0 ? slot.name.trim() : "Custom"
    )
  );
  let n = extras.length + 2;
  let candidate = `Custom ${n}`;
  while (taken.has(candidate)) {
    n += 1;
    candidate = `Custom ${n}`;
  }
  return candidate;
}

/** The runtime's fields that hold no secret: each is one editable settings value. */
export function addressFields(
  entry: Pick<ProviderEntry, "credentialFields"> | undefined
): ProviderField[] {
  return (entry?.credentialFields ?? []).filter((field) => !field.secret);
}

/** Label of a declared field; an unknown kind reads as itself (Swift `ProviderFieldText.label`). */
export function fieldLabel(field: Pick<ProviderField, "kind" | "optional">): string {
  switch (field.kind) {
    case "apiKey":
      return uiText(field.optional ? "providers.fields.apiKeyOptional" : "providers.fields.apiKey");
    case "baseUrl":
      return uiText(
        field.optional ? "providers.fields.baseUrlOptional" : "providers.fields.baseUrl"
      );
    case "endpoint":
      return uiText("providers.fields.endpoint");
    case "deployments":
      return uiText("providers.fields.deployments");
    case "providerOrder":
      return uiText("providers.fields.providerOrder");
    default:
      return field.kind;
  }
}

/** The note under a provider's last connection field. */
export function connectionNote(notice: string | undefined): string | undefined {
  if (notice === "openrouter_provider_order") return uiText("providerPane.note.providerOrder");
  if (notice === "azure_deployment_names") return uiText("providers.settings.azureHint");
  return undefined;
}

/** The note that guards a provider's models. */
export function modelsNote(notice: string | undefined): string | null {
  return notice === "opencodego_models" ? uiText("providers.settings.opencodegoNotice") : null;
}
