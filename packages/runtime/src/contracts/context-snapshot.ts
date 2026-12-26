/** Namespaced stable key, e.g. `mokun/env`. */
export type ContextSourceKey = string;

/** Last admitted serialized values keyed by ContextSourceKey. */
export interface ContextSnapshot {
  readonly values: Readonly<Record<ContextSourceKey, unknown>>;
}
