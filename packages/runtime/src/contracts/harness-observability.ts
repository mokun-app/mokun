/** Session-scoped harness counters for the GUI Reliability page. */
export interface HarnessObservabilitySnapshot {
  normalizations: number;
  fidelityWarnings: number;
  verdictsAllow: number;
  verdictsSteer: number;
  verdictsRecoverableBlock: number;
  verdictsDeny: number;
  demotions: number;
  rollbacks: number;
  recoveryEvents: number;
  evidenceRecords: number;
}
