/**
 * Checked models a live provider listing proves gone — the runtime's
 * full-snapshot `unavailableModels` refs. The pickers hide them; the setting
 * itself is untouched. A decode that tolerates older runtimes (absent field)
 * and malformed entries.
 */

import { isRecord } from "./is-record.js";

export interface UnavailableModelRef {
  provider: string;
  model: string;
}

export function readUnavailableModels(value: unknown): UnavailableModelRef[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    isRecord(entry) &&
    typeof entry.provider === "string" &&
    entry.provider.length > 0 &&
    typeof entry.model === "string" &&
    entry.model.length > 0
      ? [{ provider: entry.provider, model: entry.model }]
      : []
  );
}

/** One entry of the runtime's chat-picker list: a checked model with its provider's display name. */
export const MODEL_PAUSE_REASONS = ["needsKey", "keyRejected", "signInExpired"] as const;

/** Why a checked model cannot be chosen right now: its provider has no working credential. */
export type ModelPauseReason = (typeof MODEL_PAUSE_REASONS)[number];

export interface ModelChoiceRef extends UnavailableModelRef {
  providerLabel: string;
  /** Optional facts the runtime knows (absent from older runtimes): a readable name, the served context window, "local" | "hosted", and whether the provider's listing says it is loaded. */
  displayName?: string;
  contextTokens?: number;
  hosting?: "local" | "hosted";
  loaded?: boolean;
  /** Present while the provider's credential is missing, rejected or expired: shown greyed, not selectable. */
  paused?: ModelPauseReason;
}

/** The runtime's `modelChoices`; null when the field is absent (an older runtime). */
export function readModelChoices(value: unknown): ModelChoiceRef[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) =>
    isRecord(entry) &&
    typeof entry.provider === "string" &&
    entry.provider.length > 0 &&
    typeof entry.model === "string" &&
    entry.model.length > 0
      ? [
          {
            provider: entry.provider,
            model: entry.model,
            providerLabel:
              typeof entry.providerLabel === "string" && entry.providerLabel.length > 0
                ? entry.providerLabel
                : entry.provider,
            ...(typeof entry.displayName === "string" && entry.displayName.trim().length > 0
              ? { displayName: entry.displayName.trim() }
              : {}),
            ...(typeof entry.contextTokens === "number" && entry.contextTokens > 0
              ? { contextTokens: entry.contextTokens }
              : {}),
            ...(entry.hosting === "local" || entry.hosting === "hosted"
              ? { hosting: entry.hosting }
              : {}),
            ...(typeof entry.loaded === "boolean" ? { loaded: entry.loaded } : {}),
            ...((MODEL_PAUSE_REASONS as readonly unknown[]).includes(entry.paused)
              ? { paused: entry.paused as ModelPauseReason }
              : {})
          }
        ]
      : []
  );
}
