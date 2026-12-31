/** Bounded tool outcome metadata (status + fidelity notes). */

import { isRecord } from "./is-record.js";

export interface ToolOutcomeView {
  status?: string;
  fidelity?: {
    dropped: Array<{ what: string; why: string }>;
  };
}

export function readToolOutcome(value: unknown): ToolOutcomeView | undefined {
  if (!isRecord(value)) return undefined;
  const outcome: ToolOutcomeView = {};
  if (typeof value.status === "string" && value.status.length > 0) outcome.status = value.status;
  if (isRecord(value.fidelity) && Array.isArray(value.fidelity.dropped)) {
    const dropped: Array<{ what: string; why: string }> = [];
    for (const entry of value.fidelity.dropped) {
      if (isRecord(entry) && typeof entry.what === "string" && typeof entry.why === "string") {
        dropped.push({ what: entry.what, why: entry.why });
      }
    }
    outcome.fidelity = { dropped };
  }
  return outcome.status !== undefined || outcome.fidelity !== undefined ? outcome : undefined;
}
