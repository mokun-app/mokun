import type { ProviderType } from "../../../provider/provider-types.js";

/**
 * The words of the runtime's own catalogs — provider descriptions
 * (`PROVIDER_REGISTRY`), connector card subtitles (`MCP_CONNECTOR_CATALOG`)
 * and the seeded shared chat project's summary. The English source stays where
 * the catalog is defined; a language's table is keyed by the catalog's ids and
 * `catalog-copy.test.ts` pins that it covers every one.
 */
export interface CatalogCopy {
  providers: Readonly<Record<ProviderType, string>>;
  /** Connector id → card subtitle. */
  connectors: Readonly<Record<string, string>>;
  /** Summary of the seeded shared chat project. */
  sharedChatSummary: string;
}
