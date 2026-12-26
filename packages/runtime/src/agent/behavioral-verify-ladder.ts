/**
 * Done-evidence ladder for interactive HTML — smoke + fixation waiver can
 * satisfy behavioral verify when auto-recipe thrash would otherwise block Done.
 *
 * **Policy:** this ladder waives *repeat* browser-verify thrash at Done —
 * it does not mandate browser verification for every HTML change. Browser done
 * evidence is required only when `requiresBrowserVerificationForDone()` is true
 * (bug report, quality pass, slice acceptance, user browser/test phrasing).
 *
 * Extends the evidence plane; does not invent a second done-gate.
 */

import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import {
  hasFreshVerificationPass,
  hasFreshVerificationSkip,
  isBrowserVerifyInfrastructureWaived
} from "./evidence/verification-freshness.js";

/**
 * Interactive-page done ladder:
 * 1. behavioral_verify pass, or
 * 2. browser infra waived, or
 * 3. web smoke pass + fixation/loop-cap skip on browser/behavioral verify
 */
export async function isBehavioralDoneEvidenceSatisfied(options: {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  /** Prefer changed web files; fall back to all changed subjects. */
  subjects: string[];
  webSubjects?: string[];
}): Promise<boolean> {
  const subjects =
    options.webSubjects && options.webSubjects.length > 0 ? options.webSubjects : options.subjects;

  if (
    await hasFreshVerificationPass({
      ledger: options.ledger,
      workspaceRoot: options.workspaceRoot,
      checkId: "behavioral_verify",
      subjects
    })
  ) {
    return true;
  }

  if (
    await isBrowserVerifyInfrastructureWaived({
      ledger: options.ledger,
      workspaceRoot: options.workspaceRoot,
      subjects: options.subjects
    })
  ) {
    return true;
  }

  const smokeOk = await hasFreshVerificationPass({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "workspace_web_smoke",
    subjects
  });
  if (!smokeOk) return false;

  const browserFixationSkip = await hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "workspace_browser_verify",
    subjects
  });
  if (browserFixationSkip) return true;

  return hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "behavioral_verify",
    subjects
  });
}
