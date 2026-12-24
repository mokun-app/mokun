/**
 * Context-Source Registry + Context Epoch — shared types.
 *
 * Distinct from history-compaction "model-bridge epochs"
 * (`MODEL_BRIDGE_EPOCH_TURNS`). This plane owns ambient baseline identity
 * (env, date, mode, …).
 */

/** Namespaced stable key, e.g. `mokun/env`. */
export type ContextSourceKey = string;

/** Sentinel when a source cannot load; distinct from a loaded empty/absent value. */
export const UNAVAILABLE: unique symbol = Symbol.for("mokun.context-epoch.unavailable");
export type Unavailable = typeof UNAVAILABLE;

export type LoadResult<T> = T | Unavailable;

export function isUnavailable(value: unknown): value is Unavailable {
  return value === UNAVAILABLE;
}

export type ContextPlacement = "baseline" | "history" | "chat";

/**
 * Typed ambient fact producer. Renderers are pure; `load` may I/O.
 * Equality defaults to JSON round-trip of `serialize` unless `equal` is set.
 */
export interface ContextSource<T> {
  readonly key: ContextSourceKey;
  /** When true, initialize/replace fail if this source returns UNAVAILABLE. */
  readonly required?: boolean;
  /**
   * `baseline` (default): contributes to EpochBaseline / msg0 region.
   * `history`: ContextUpdateNotice only — never the system-prompt prefix
   * (skill catalog).
   * `chat`: a history source whose value belongs to this one chat or its day. It
   * is told in a notice of its own after the shared one, so everything before it
   * is the same in every chat (`NoticeHeadTraits.perChat`). Hard-stop: the date
   * must not return to the prefix.
   */
  readonly placement?: ContextPlacement;
  readonly serialize: (value: T) => unknown;
  readonly deserialize: (json: unknown) => T;
  load(): LoadResult<T> | Promise<LoadResult<T>>;
  /** First admission / Epoch baseline contribution. */
  renderBaseline(value: T): string;
  /** Mid-Epoch change; prefer stating the newly effective full value. */
  renderUpdate(previous: T, current: T): string;
  equal?(a: T, b: T): boolean;
}

/** Last admitted serialized values keyed by ContextSourceKey. */
export interface ContextSnapshot {
  readonly values: Readonly<Record<ContextSourceKey, unknown>>;
}

export type InitializeResult =
  | { tag: "Ready"; baseline: string; snapshot: ContextSnapshot }
  | { tag: "InitializationBlocked"; missingKeys: ContextSourceKey[] };

export type ReconcileResult =
  | {
      tag: "Unchanged";
      baseline: string;
      snapshot: ContextSnapshot;
    }
  | {
      tag: "Updated";
      baseline: string;
      snapshot: ContextSnapshot;
      /** ContextUpdateNotice bodies (pre–control-wrap): the shared one, then this chat's own. */
      notices: string[];
    };

export type ReplaceResult =
  | {
      tag: "ReplacementReady";
      baseline: string;
      snapshot: ContextSnapshot;
    }
  | {
      tag: "ReplacementBlocked";
      missingKeys: ContextSourceKey[];
      baseline: string;
      snapshot: ContextSnapshot;
    };

/** Joiner for multi-source baseline sections and update notices. */
export const CONTEXT_EPOCH_JOIN = "\n\n";
