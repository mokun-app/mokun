/**
 * Pure initialize / reconcile / replace for the Context Epoch plane.
 * No orchestrator, history, or gateway imports.
 */

import type { ContextSourceRegistry } from "./registry.js";
import { valuesEqual } from "./source.js";
import {
  CONTEXT_EPOCH_JOIN,
  isUnavailable,
  UNAVAILABLE,
  type ContextSnapshot,
  type ContextSource,
  type ContextSourceKey,
  type InitializeResult,
  type LoadResult,
  type ReconcileResult,
  type ReplaceResult
} from "./types.js";

async function loadAll(
  registry: ContextSourceRegistry
): Promise<Map<ContextSourceKey, LoadResult<unknown>>> {
  const loaded = new Map<ContextSourceKey, LoadResult<unknown>>();
  for (const source of registry.ordered()) {
    loaded.set(source.key, await source.load());
  }
  return loaded;
}

function missingRequired(
  registry: ContextSourceRegistry,
  loaded: Map<ContextSourceKey, LoadResult<unknown>>
): ContextSourceKey[] {
  const missing: ContextSourceKey[] = [];
  for (const source of registry.ordered()) {
    if (!source.required) continue;
    if (isUnavailable(loaded.get(source.key))) missing.push(source.key);
  }
  return missing;
}

function joinSections(parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(CONTEXT_EPOCH_JOIN);
}

function isBaselineSource(source: ContextSource<unknown>): boolean {
  return (source.placement ?? "baseline") === "baseline";
}

/** The values the baseline text carries; every other value was only told in history. */
export function baselineSnapshot(
  registry: ContextSourceRegistry,
  snapshot: ContextSnapshot
): ContextSnapshot {
  const values: Record<ContextSourceKey, unknown> = {};
  for (const source of registry.ordered()) {
    if (isBaselineSource(source) && source.key in snapshot.values) {
      values[source.key] = snapshot.values[source.key];
    }
  }
  return { values };
}

function buildBaseline(
  registry: ContextSourceRegistry,
  values: Readonly<Record<ContextSourceKey, unknown>>
): string {
  const parts: string[] = [];
  for (const source of registry.ordered()) {
    if (!isBaselineSource(source)) continue;
    if (!(source.key in values)) continue;
    const value = source.deserialize(values[source.key]);
    parts.push(source.renderBaseline(value));
  }
  return joinSections(parts);
}

/**
 * First Epoch admission. Required sources must load; optional UNAVAILABLE
 * sources are omitted from baseline + snapshot.
 * History and chat sources are deferred to reconcile (notice-only; never msg0).
 */
export async function initializeContextEpoch(
  registry: ContextSourceRegistry
): Promise<InitializeResult> {
  const loaded = await loadAll(registry);
  const missing = missingRequired(registry, loaded);
  if (missing.length > 0) {
    return { tag: "InitializationBlocked", missingKeys: missing };
  }

  const values: Record<ContextSourceKey, unknown> = {};
  for (const source of registry.ordered()) {
    if (!isBaselineSource(source)) continue;
    const result = loaded.get(source.key);
    if (result === undefined || isUnavailable(result)) continue;
    values[source.key] = source.serialize(result);
  }
  const snapshot: ContextSnapshot = { values };
  return {
    tag: "Ready",
    snapshot,
    baseline: buildBaseline(registry, values)
  };
}

export interface ReconcileOptions {
  /** Immutable EpochBaseline string — never rewritten mid-Epoch. */
  readonly baseline: string;
}

/**
 * Mid-Epoch reconcile at a Safe Provider-Turn Boundary.
 * UNAVAILABLE keeps the prior admitted value (stale-while-revalidate).
 * Baseline string is unchanged mid-Epoch — only the snapshot + notice advance.
 */
export async function reconcileContextEpoch(
  registry: ContextSourceRegistry,
  snapshot: ContextSnapshot,
  options: ReconcileOptions
): Promise<ReconcileResult> {
  const loaded = await loadAll(registry);
  const nextValues: Record<ContextSourceKey, unknown> = { ...snapshot.values };
  const shared: string[] = [];
  const ownToChat: string[] = [];
  const registryKeys = new Set(registry.keys());

  // Drop snapshot keys whose source left the registry.
  for (const key of Object.keys(nextValues)) {
    if (registryKeys.has(key)) continue;
    delete nextValues[key];
  }

  for (const source of registry.ordered()) {
    const result = loaded.get(source.key) ?? UNAVAILABLE;
    const hadPrior = source.key in snapshot.values;

    if (isUnavailable(result)) {
      // Stale-while-revalidate: keep prior admitted value when present.
      continue;
    }

    const noticeParts = source.placement === "chat" ? ownToChat : shared;
    const serialized = source.serialize(result);
    if (!hadPrior) {
      nextValues[source.key] = serialized;
      noticeParts.push(source.renderBaseline(result));
      continue;
    }

    const previous = source.deserialize(snapshot.values[source.key]);
    if (valuesEqual(source, previous, result)) {
      nextValues[source.key] = serialized;
      continue;
    }

    nextValues[source.key] = serialized;
    noticeParts.push(source.renderUpdate(previous, result));
  }

  const nextSnapshot: ContextSnapshot = { values: nextValues };
  const notices = [joinSections(shared), joinSections(ownToChat)].filter(Boolean);

  if (notices.length === 0) {
    return {
      tag: "Unchanged",
      baseline: options.baseline,
      // Snapshot may still advance when orphan keys were dropped silently.
      snapshot: nextSnapshot
    };
  }

  return {
    tag: "Updated",
    baseline: options.baseline,
    snapshot: nextSnapshot,
    notices
  };
}

/**
 * Open a new Context Epoch (compaction / explicit reset).
 * Does not emit a redundant notice that merely repeats the new baseline.
 */
export async function replaceContextEpoch(
  registry: ContextSourceRegistry,
  previous: { readonly baseline: string; readonly snapshot: ContextSnapshot }
): Promise<ReplaceResult> {
  const loaded = await loadAll(registry);
  const missing = missingRequired(registry, loaded);
  if (missing.length > 0) {
    return {
      tag: "ReplacementBlocked",
      missingKeys: missing,
      baseline: previous.baseline,
      snapshot: previous.snapshot
    };
  }

  const values: Record<ContextSourceKey, unknown> = {};
  for (const source of registry.ordered()) {
    if (!isBaselineSource(source)) continue;
    const result = loaded.get(source.key);
    if (result === undefined || isUnavailable(result)) continue;
    values[source.key] = source.serialize(result);
  }
  const snapshot: ContextSnapshot = { values };
  return {
    tag: "ReplacementReady",
    snapshot,
    baseline: buildBaseline(registry, values)
  };
}

export function createEmptyContextSnapshot(): ContextSnapshot {
  return { values: {} };
}
