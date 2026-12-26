/** How a resolved wire policy changes the fields of one outgoing request. */

import type { RemoteWirePolicy } from "./remote-wire-policy.js";

/**
 * Loopback keeps `required`. Hosted policies that disallow it coerce to `auto`
 * unless thinking is explicitly off (forced-tool still works on Fast).
 * `none` / `auto` / undefined pass through unchanged.
 */
export function coerceWireToolChoice(
  toolChoice: "auto" | "none" | "required" | undefined,
  policy: RemoteWirePolicy | null,
  options?: { enableThinking?: boolean }
): "auto" | "none" | "required" | undefined {
  if (toolChoice !== "required") return toolChoice;
  if (policy === null || policy.allowToolChoiceRequired) return toolChoice;
  // Explicit no-think turns may keep required — Dashscope only rejects the
  // combo while thinking mode is active.
  if (options?.enableThinking === false) return toolChoice;
  return "auto";
}

/** Move each present `source` field to its `target` name; an already-set target wins. */
export function renameWireFields(
  payload: Record<string, unknown>,
  renames: Readonly<Record<string, string>>
): void {
  for (const [source, target] of Object.entries(renames)) {
    if (payload[source] === undefined || payload[target] !== undefined) continue;
    payload[target] = payload[source];
    delete payload[source];
  }
}

/** Apply only mappings declared by the resolved capability row. */
export function applyWireParameterMappings(
  payload: Record<string, unknown>,
  policy: RemoteWirePolicy
): void {
  renameWireFields(payload, policy.parameterMappings);
}
