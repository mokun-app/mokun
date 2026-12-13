/**
 * Workplan build-phase note vocabulary — progress projection classifies plan
 * steps by these notes.
 */

/**
 * Notes that historically meant foundation/implementation is still in flight.
 */
export const BUILD_PHASE_NOTES = new Set([
  "foundation",
  "build",
  "structure",
  "data",
  "backend",
  "frontend",
  "deps"
]);

/** Notes that mean the step is verify/acceptance, not build. */
export const VERIFY_PHASE_NOTES = new Set(["verify"]);
