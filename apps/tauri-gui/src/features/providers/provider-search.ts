/**
 * Settings search results that name a provider: typing "anthropic" or "open"
 * lists the connected providers by name, and the result lands on that
 * provider's page. Pure; the settings search index owns the static rows.
 */

import type { SettingsSearchHit } from "../settings/settings-search-index.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ProviderName {
  id: string;
  name: string;
}

export function providerSearchHits(
  query: string,
  providers: ReadonlyArray<ProviderName>
): SettingsSearchHit[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  return providers
    .filter((provider) => tokens.every((token) => provider.name.toLowerCase().includes(token)))
    .map((provider) => ({
      id: `providers.provider:${provider.id}`,
      category: "providers" as const,
      title: provider.name,
      subtitle: uiText("providerPane.list.label"),
      target: { kind: "provider" as const, providerId: provider.id }
    }));
}
