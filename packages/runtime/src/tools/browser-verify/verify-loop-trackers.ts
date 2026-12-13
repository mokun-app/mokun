/**
 * Verify-loop brakes for failures: how often a target failed within a
 * window. Window-based: editing code and re-verifying is fine; the counters
 * only bite on rapid back-to-back runs. Repeated passes are the
 * `verify_repeat_cached` pre-guard's job (it sees writes; this module does not).
 */

import type { BrowserVerifyRunResult, VerifyDiagnosis } from "./types.js";

/** Same assertion/root-cause signature — stop editing product code for the verifier. */
const ASSERT_FIXATION_LIMIT = 3;
/** Any failures on the same target in-window — hard cap thrashing even when args change. */
export const VERIFY_FAIL_ATTEMPT_CAP = 5; // @provenance cap
const REPEAT_VERIFY_WINDOW_MS = 15 * 60 * 1000;
// FAILURE trackers: (1) identical signature fixation (2) total fail attempts.
// Assertion-only fails often have no diagnosis.root_cause — signature must
// still cover failed evaluate labels so the brake fires.
const recentVerifyFailures = new Map<
  string,
  { signature: string; count: number; firstAt: number }
>();
const recentVerifyFailAttempts = new Map<string, { count: number; firstAt: number }>();

function trackVerifyFailure(key: string, signature: string): number {
  const now = Date.now();
  const entry = recentVerifyFailures.get(key);
  if (!entry || entry.signature !== signature || now - entry.firstAt > REPEAT_VERIFY_WINDOW_MS) {
    recentVerifyFailures.set(key, { signature, count: 1, firstAt: now });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

function trackVerifyFailAttempt(key: string): number {
  const now = Date.now();
  const entry = recentVerifyFailAttempts.get(key);
  if (!entry || now - entry.firstAt > REPEAT_VERIFY_WINDOW_MS) {
    recentVerifyFailAttempts.set(key, { count: 1, firstAt: now });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

/**
 * A passing run drops the failure signature and the attempt count: the
 * premise behind FIXATION / LOOP CAP is gone. Without this a
 * fail → pass → fail inside one window would count the NEXT failure as the
 * third instantly, and a pass would never thaw the brake.
 */
export function clearVerifyFailures(key: string): void {
  recentVerifyFailures.delete(key);
  recentVerifyFailAttempts.delete(key);
}

/** Pre-guard peek — fail attempts on the same html path within the verify window. */
export function peekVerifyFailAttemptCount(workspaceRoot: string, htmlPath: string): number {
  const key = `${workspaceRoot}::${htmlPath}`;
  const entry = recentVerifyFailAttempts.get(key);
  if (!entry || Date.now() - entry.firstAt > REPEAT_VERIFY_WINDOW_MS) return 0;
  return entry.count;
}

/** Test hook — clears in-memory verify loop trackers. */
export function resetBrowserVerifyLoopTrackers(): void {
  recentVerifyFailures.clear();
  recentVerifyFailAttempts.clear();
}

function failedEvaluateSignature(
  evaluateResults: Array<{ success?: boolean; label?: string; expression?: string }> | undefined
): string {
  const failed = (evaluateResults ?? [])
    .filter((item) => item.success === false)
    .map((item) => (item.label ?? item.expression ?? "assert").slice(0, 80))
    .sort();
  return failed.length > 0 ? `assert:${failed.join("|")}` : "";
}

export interface VerifyFailureAssessment {
  rootCause: VerifyDiagnosis["root_cause"];
  rootSource: string | undefined;
  assertSig: string;
  failureSignature: string;
  failureCount: number;
  failAttemptCount: number;
  assertFixating: boolean;
  thrashing: boolean;
  fixating: boolean;
}

/**
 * Failure brake: the signature covers the console root cause OR failed assert
 * labels (assertion-only fails carry no root cause), and the attempt cap
 * catches a model that keeps tweaking args without converging. Infrastructure
 * failures never count.
 */
export function assessVerifyFailure(
  result: BrowserVerifyRunResult,
  verifyKey: string,
  infraUnavailable: boolean
): VerifyFailureAssessment {
  const rootCause = result.diagnosis?.root_cause;
  const rootSource = rootCause?.source;
  const assertSig = failedEvaluateSignature(result.evaluate_results);
  const failureSignature = (rootCause?.message ?? assertSig ?? result.error ?? "").slice(0, 160);
  const failureCount =
    result.success || !failureSignature || infraUnavailable
      ? 0
      : trackVerifyFailure(verifyKey, failureSignature);
  const failAttemptCount =
    result.success || infraUnavailable ? 0 : trackVerifyFailAttempt(verifyKey);
  const assertFixating = failureCount >= ASSERT_FIXATION_LIMIT;
  const thrashing = failAttemptCount >= VERIFY_FAIL_ATTEMPT_CAP;
  return {
    rootCause,
    rootSource,
    assertSig,
    failureSignature,
    failureCount,
    failAttemptCount,
    assertFixating,
    thrashing,
    fixating: assertFixating || thrashing
  };
}
