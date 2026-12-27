/** What a runtime says about itself before the client attaches: protocol and features. */

import contract from "../../../../contracts/companion-protocol-version.json" with { type: "json" };

import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

export const PROTOCOL_VERSION: number = contract.protocolVersion;

export interface RuntimeHealth {
  /** The runtime keeps a focused chat per `x-mokun-view`, so switching here moves no other window. */
  views: boolean;
}

/** The rule and cases of `contracts/companion-protocol-version.json`. */
export function protocolOutcome(client: number, host: unknown): "connect" | "client" | "host" {
  if (typeof host !== "number" || !Number.isInteger(host) || host < 1 || host === client) {
    return "connect";
  }
  return host > client ? "client" : "host";
}

export function readHealth(body: unknown): RuntimeHealth {
  const health = isRecord(body) ? body : {};
  const outcome = protocolOutcome(PROTOCOL_VERSION, health.protocolVersion);
  if (outcome !== "connect") {
    const older = outcome === "client" ? "this terminal client" : "the running Mokun runtime";
    throw new Error(
      `The runtime speaks protocol ${String(health.protocolVersion)}, this client ${PROTOCOL_VERSION}. Update ${older}.`
    );
  }
  return { views: Array.isArray(health.features) && health.features.includes("views") };
}

export async function probeRuntime(endpoint: {
  port: number;
  token: string;
}): Promise<RuntimeHealth> {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}/health`, {
    headers: { "x-mokun-token": endpoint.token }
  });
  if (!response.ok) throw new Error(`runtime health check failed (HTTP ${response.status})`);
  return readHealth(await response.json());
}
