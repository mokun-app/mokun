/**
 * The runtime's `connectedProviders` snapshot field: the providers that are set
 * up, in the order they were added. A decode that tolerates older runtimes
 * (absent field → null) and malformed rows (dropped).
 */

import { isRecord } from "./is-record.js";

export const CONNECTED_PROVIDER_KINDS = ["local", "apiKey", "plan", "custom"] as const;
export const PROVIDER_CREDENTIAL_STATES = [
  "ok",
  "missing",
  "rejected",
  "expired",
  "notRequired"
] as const;

export type ConnectedProviderKind = (typeof CONNECTED_PROVIDER_KINDS)[number];
export type ProviderCredentialState = (typeof PROVIDER_CREDENTIAL_STATES)[number];

export interface ConnectedProviderRow {
  provider: string;
  label: string;
  kind: ConnectedProviderKind;
  /** Checked models of this provider. */
  enabledModelCount: number;
  credential: ProviderCredentialState;
  /** The provider the chats run on; at most one row. */
  isLive: boolean;
  /** A local server, or an endpoint on loopback, the LAN or a tailnet. */
  selfHosted: boolean;
}

function readRow(value: unknown): ConnectedProviderRow | null {
  if (!isRecord(value)) return null;
  const { provider, label, kind, credential } = value;
  if (typeof provider !== "string" || provider.length === 0) return null;
  if (!(CONNECTED_PROVIDER_KINDS as readonly unknown[]).includes(kind)) return null;
  const count = value.enabledModelCount;
  return {
    provider,
    label: typeof label === "string" && label.length > 0 ? label : provider,
    kind: kind as ConnectedProviderKind,
    enabledModelCount:
      typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    credential: (PROVIDER_CREDENTIAL_STATES as readonly unknown[]).includes(credential)
      ? (credential as ProviderCredentialState)
      : "ok",
    isLive: value.isLive === true,
    selfHosted: value.selfHosted === true
  };
}

/** The snapshot field; null when absent or not a list (an older runtime), bad rows dropped. */
export function readConnectedProviders(value: unknown): ConnectedProviderRow[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => {
    const row = readRow(entry);
    return row ? [row] : [];
  });
}
