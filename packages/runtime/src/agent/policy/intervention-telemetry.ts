/**
 * Interventions-per-100-turns metric.
 */

let interventionCount = 0;
let turnCount = 0;
let discardCount = 0;
let silentDiscardCount = 0;
let visibleDiscardCount = 0;
const byGuardId = new Map<string, number>();

export function recordIntervention(options?: { guardId?: string }): void {
  interventionCount += 1;
  if (options?.guardId) {
    byGuardId.set(options.guardId, (byGuardId.get(options.guardId) ?? 0) + 1);
  }
}

export function recordDiscard(options: { silent: boolean; code?: string }): void {
  discardCount += 1;
  if (options.silent) silentDiscardCount += 1;
  else visibleDiscardCount += 1;
}

export function recordHarnessTurn(): void {
  turnCount += 1;
}

export function resetInterventionTelemetry(): void {
  interventionCount = 0;
  turnCount = 0;
  discardCount = 0;
  silentDiscardCount = 0;
  visibleDiscardCount = 0;
  byGuardId.clear();
}

export function interventionsPer100Turns(): number {
  if (turnCount === 0) return 0;
  return (interventionCount / turnCount) * 100;
}

export function interventionTelemetrySnapshot(): {
  interventions: number;
  turns: number;
  per100: number;
  discards: number;
  silentDiscards: number;
  visibleDiscards: number;
  byGuardId: Record<string, number>;
} {
  return {
    interventions: interventionCount,
    turns: turnCount,
    per100: interventionsPer100Turns(),
    discards: discardCount,
    silentDiscards: silentDiscardCount,
    visibleDiscards: visibleDiscardCount,
    byGuardId: Object.fromEntries(byGuardId.entries())
  };
}
