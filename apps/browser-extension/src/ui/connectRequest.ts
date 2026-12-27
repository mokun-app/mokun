import { relayProblem } from "../relayAddress";

import type { RelayProblem } from "../relayAddress";

export const SUPPORTED_PROTOCOL_VERSION = 2;
export const TOKEN_PROOF_PARAM = "tokenProof";

export type ConnectRequest = {
  relayUrl: string;
  clientName: string;
  tabGroup?: { title?: string; color?: string };
  background: boolean;
  tokenProof?: string;
};

export type RequestProblem = RelayProblem | { kind: "protocolTooNew" } | { kind: "protocolTooOld" };

function protocolProblem(version: string | null): RequestProblem | undefined {
  const parsed = parseInt(version ?? "", 10);
  const requested = isNaN(parsed) ? 1 : parsed;
  if (requested > SUPPORTED_PROTOCOL_VERSION) return { kind: "protocolTooNew" };
  if (requested < SUPPORTED_PROTOCOL_VERSION) return { kind: "protocolTooOld" };
}

function clientName(raw: string | null): string {
  try {
    const name = JSON.parse(raw || "{}").name;
    if (typeof name === "string" && name) return name;
  } catch {
    // A malformed client label falls back to the default name.
  }
  return "Mokun";
}

export function parseConnectRequest(
  search: string
): { request: ConnectRequest } | { problem: RequestProblem } {
  const params = new URLSearchParams(search);
  const relayUrl = params.get("mcpRelayUrl");
  const problem = relayProblem(relayUrl) ?? protocolProblem(params.get("protocolVersion"));
  if (problem) return { problem };
  const title = params.get("tabGroupTitle");
  const color = params.get("tabGroupColor");
  const tokenProof = params.get(TOKEN_PROOF_PARAM);
  return {
    request: {
      relayUrl: relayUrl!,
      clientName: clientName(params.get("client")),
      ...(params.get("tabGroup") === "false"
        ? {}
        : { tabGroup: { ...(title ? { title } : {}), ...(color ? { color } : {}) } }),
      background: params.get("background") === "true",
      ...(tokenProof ? { tokenProof } : {})
    }
  };
}
