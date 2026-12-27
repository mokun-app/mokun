/**
 * Free text of this computer on its way to a phone (an error or a refusal
 * sentence): no location of the computer leaves. The one owner for every exit:
 * the action answer, the socket's error frame, the file routes, a refused
 * result and the agent rows' reasons.
 */
import type { ServerResponse } from "node:http";

import { ABSOLUTE_PATH_START, namesAbsolutePath } from "../agent/agent-runs/diagnostic-text.js";
import { isRecord } from "../utils/unknown-record.js";
import type { IpcClientIdentity } from "./companion-access.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";

/**
 * A reason a phone may read: no quoted or backticked span (where a command or
 * file name sits), and nothing from the first absolute location on: a folder
 * name may hold spaces, so where a path ends cannot be read from prose.
 */
const REASON_REDACTIONS: readonly RegExp[] = [
  /`[^`]*`/gu,
  /"[^"]*"/gu,
  /'[^']*[\\/][^']*'/gu,
  new RegExp(`${ABSOLUTE_PATH_START.source}.*`, "gsu")
];

export function redactReasonForCompanion(reason: string): string {
  return REASON_REDACTIONS.reduce((text, pattern) => text.replace(pattern, () => "…"), reason);
}

/** A sentence as written unless it names a location. */
export const companionErrorText = (text: string): string =>
  namesAbsolutePath(text) ? redactReasonForCompanion(text) : text;

const companionResponses = new WeakSet<ServerResponse>();

export function markCompanionResponse(res: ServerResponse): void {
  companionResponses.add(res);
}

/**
 * What a route gives this caller: a paired phone is a companion on any listener, and every
 * caller is one on the loopback listener the phone proxy forwards to. A companion's response
 * is marked, so every error writer words it for the phone (`errorTextFor`).
 */
export function callerTierOf(
  res: ServerResponse,
  identity: IpcClientIdentity,
  listenerTier: IpcClientAuthTier
): IpcClientAuthTier {
  const tier = identity.kind === "device" ? "companion" : listenerTier;
  if (tier === "companion") markCompanionResponse(res);
  return tier;
}

export function errorTextFor(res: ServerResponse, text: string): string {
  return companionResponses.has(res) ? companionErrorText(text) : text;
}

/** The sentences of a refused answer; its `code` stays, and so does a `reason` that names no location. */
export function redactRefusalForCompanion(result: unknown): unknown {
  if (!isRecord(result) || (result.success !== false && result.ok !== false)) return result;
  const redacted: Record<string, unknown> = {};
  for (const key of ["error", "reason"]) {
    const text = result[key];
    if (typeof text === "string" && namesAbsolutePath(text)) {
      redacted[key] = redactReasonForCompanion(text);
    }
  }
  return Object.keys(redacted).length > 0 ? { ...result, ...redacted } : result;
}
