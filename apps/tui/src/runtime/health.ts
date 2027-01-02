/** What a runtime says about itself: protocol and features (`ensure`'s ready line, `/health`). */

import contract from "../../../../contracts/companion-protocol-version.json" with { type: "json" };

import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

export const PROTOCOL_VERSION: number = contract.protocolVersion;

export interface RuntimeHealth {
  /** The runtime keeps a focused chat per `x-mokun-view`, so switching here moves no other window. */
  views: boolean;
  /** `ok`, `missing`, `rejected`, `expired` or `notRequired`; absent from a runtime that says none. */
  modelCredential?: string;
}

const CREDENTIAL_NOTICES: ReadonlyMap<string, string> = new Map([
  ["missing", "No key for this model yet. Run /connect to add one."],
  ["rejected", "The model key was rejected. Run /connect to set it again."],
  ["expired", "The model sign-in has expired. Run /connect to sign in again."]
]);

/** What the start says about the model key; null when nothing is wrong with it. */
export function credentialNotice(credential: string | undefined): string | null {
  return (credential && CREDENTIAL_NOTICES.get(credential)) || null;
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
  const credential = health.modelCredential;
  return {
    views: Array.isArray(health.features) && health.features.includes("views"),
    ...(typeof credential === "string" ? { modelCredential: credential } : {})
  };
}

/**
 * What goes on once this client has left, by name; none from a runtime that does not say. The
 * programs in the user's own terminals hold no runtime, so they are not among it.
 */
export function readRunning(body: unknown): string[] {
  const running = isRecord(body) && Array.isArray(body.running) ? body.running : [];
  return running
    .filter(isRecord)
    .filter(({ kind }) => kind !== "terminal")
    .map(({ name }) => (typeof name === "string" && name ? name : "an untitled chat"));
}
