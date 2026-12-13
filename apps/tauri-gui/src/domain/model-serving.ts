/**
 * Where a model is served (`getModelServingSlots`): local, remote or unknown,
 * the parallel decode slots its server reports and the runtime's verdicts
 * (`warn`, `gated`; false from a runtime that sends none). Re-exported by
 * `domain/agents.ts`, whose routes it belongs to.
 */

import { isRecord } from "./is-record.js";

export type ServingLocality = "local" | "remote" | "unknown";

export interface ModelServingView {
  locality: ServingLocality;
  /** Parallel decode slots the server reports; null when it does not say. */
  slots: number | null;
  /** The runtime's verdict: show the single-slot note (a background run slows running chats). */
  warn: boolean;
  /** Unattended runs of an agent on this model wait their turn while another run or a chat uses the server. */
  gated: boolean;
}

/** A `getModelServingSlots` result; null for a malformed payload. */
export function readModelServing(result: unknown): ModelServingView | null {
  if (!isRecord(result)) return null;
  const locality = result.locality;
  if (locality !== "local" && locality !== "remote" && locality !== "unknown") return null;
  const slots =
    typeof result.slots === "number" && Number.isInteger(result.slots) && result.slots > 0
      ? result.slots
      : null;
  return { locality, slots, warn: result.warn === true, gated: result.gated === true };
}
