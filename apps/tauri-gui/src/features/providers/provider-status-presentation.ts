/**
 * Copy for a provider's catalog reachability row (provider header and list,
 * composer indicator). Pure; the row is the runtime's.
 */

import {
  unreachableDefaultRow,
  type ProviderCatalogStatusRow
} from "../../domain/provider-catalog-status.js";
import { relativeOpened } from "../welcome/WelcomeRecentSpaceRow.js";
import { uiText } from "../../i18n/ui-text.js";

/** Status text for a row; `now` / `locale` exist for deterministic tests. */
export function providerStatusLabel(
  row: ProviderCatalogStatusRow,
  now: number = Date.now(),
  locale?: string
): string {
  const when =
    row.catalogFetchedAt === null ? null : relativeOpened(row.catalogFetchedAt, now, locale);
  switch (row.state) {
    case "ok":
    case "stale":
      return uiText("providers.status.ok");
    case "unreachable":
      return when === null
        ? uiText("providers.status.unreachable")
        : uiText("providers.status.unreachableWithList", { when });
    case "unchecked":
      return uiText("providers.status.unchecked");
    case "notSetUp":
      return uiText("providerPane.status.notSetUp");
  }
}

/** Banner headline / composer tooltip lead: "Default provider X is offline". */
export function unreachableTitle(providerName: string): string {
  return uiText("providers.banner.title", { name: providerName });
}

/** Headline plus the last error, when the runtime reported one. */
export function unreachableDetail(row: ProviderCatalogStatusRow, providerName: string): string {
  const title = unreachableTitle(providerName);
  return row.lastError === null
    ? title
    : uiText("providers.banner.withError", { title, error: row.lastError });
}

/** The composer pill's warning: set only while the default provider is offline. */
export function providerWarningText(
  rows: ReadonlyArray<ProviderCatalogStatusRow>
): string | undefined {
  const row = unreachableDefaultRow(rows);
  return row ? unreachableDetail(row, row.provider) : undefined;
}

/** The provider the pill's warning is about: the unreachable default provider, when there is one. */
export function providerWarningProvider(
  rows: ReadonlyArray<ProviderCatalogStatusRow>
): string | undefined {
  return unreachableDefaultRow(rows)?.provider;
}
