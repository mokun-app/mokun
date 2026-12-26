/**
 * The connector catalog's data: one recipe per vendor-hosted remote MCP
 * server (`connector-catalog.ts` turns each into a catalog entry). Kept apart
 * from the catalog's types and logic so the list can grow.
 */

import { BUSINESS_CONNECTORS } from "./connector-specs-business.js";
import { CREATIVE_CONNECTORS } from "./connector-specs-creative.js";
import { DEVELOPER_CONNECTORS } from "./connector-specs-developer.js";
import { WORK_CONNECTORS } from "./connector-specs-work.js";

export type RemoteSpec = {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  vendor: string;
  url: string;
  systemImage: string;
  docsUrl: string;
};

/**
 * Vendor-hosted Streamable HTTP MCP. Each URL 401s on unauthenticated initialize
 * or on the first authenticated request after it (stateless 2026 servers such as
 * Apify answer discovery anonymously) — either starts OAuth; a new entry also
 * needs an authorization server that registers Mokun's loopback client (DCR)
 * and serves the authorize page for it.
 */
export const REMOTE_CONNECTORS: readonly RemoteSpec[] = [
  ...WORK_CONNECTORS,
  ...BUSINESS_CONNECTORS,
  ...DEVELOPER_CONNECTORS,
  ...CREATIVE_CONNECTORS
];
