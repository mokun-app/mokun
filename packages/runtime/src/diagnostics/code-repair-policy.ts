/**
 * Centralized thresholds for compiler-grounded code repair.
 */

/** Same diagnostic fingerprint on a path this many times → stall warning. */
export const INVALID_REPAIR_ATTEMPTS_BEFORE_STALL = 2;

/**
 * Keep in-memory best-known-good snapshots per file (per run).
 * @provenance cap
 */
export const MAX_BEST_CANDIDATE_BYTES = 512 * 1024;

/**
 * Max files tracked for best-candidate snapshots in one run.
 * @provenance cap
 */
export const MAX_BEST_CANDIDATE_FILES = 64;
