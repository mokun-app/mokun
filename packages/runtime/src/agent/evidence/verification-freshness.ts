/**
 * Whether a verification result on record still holds for the files as they are
 * now: fresh passes, waivers and unrun-test partials.
 */

import {
  hashEvidenceSubjects,
  hashEvidenceValue,
  hashesMatchForSubjects,
  type EvidenceLedger
} from "./evidence-ledger.js";
import { VERIFICATION_EPOCH, verificationCheckSpec } from "./verification-evidence.js";

interface FreshVerificationOptions {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  checkId: string;
  subjects: string[];
  epoch?: string;
}

export async function hasFreshVerificationPass(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  return hasFreshPassWithHashes(
    options,
    subject,
    await hashEvidenceSubjects(options.workspaceRoot, subject)
  );
}

function hasFreshPassWithHashes(
  options: FreshVerificationOptions,
  subject: string[],
  subjectHashes: Record<string, string>
): boolean {
  return options.ledger.hasFreshPass({
    checkIds: [options.checkId],
    subject,
    identity: {
      subjectHashes,
      checkArgsHash: hashEvidenceValue(verificationCheckSpec(options.checkId).args),
      epoch: options.epoch ?? VERIFICATION_EPOCH
    }
  });
}

/**
 * Whether the newest run of the check over these files, as they are now, came
 * out partial for no other reason than tests that cannot run here.
 */
export async function hasFreshUnrunTestsOnly(options: FreshVerificationOptions): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  const hashes = await hashEvidenceSubjects(options.workspaceRoot, subject);
  const epoch = options.epoch ?? VERIFICATION_EPOCH;
  const latest = options.ledger
    .all()
    .filter(
      (record) =>
        record.checkId === options.checkId &&
        record.identity.epoch === epoch &&
        subject.every((file) => record.subject.includes(file)) &&
        hashesMatchForSubjects(record.identity.subjectHashes, hashes, subject)
    )
    .at(-1);
  return latest?.unrunTestsOnly === true;
}

/** Pass or infrastructure skip — both remove the check from the subtractive planner. */
export async function hasFreshVerificationSatisfied(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  const subjectHashes = await hashEvidenceSubjects(options.workspaceRoot, subject);
  return (
    hasFreshPassWithHashes(options, subject, subjectHashes) ||
    hasFreshSkipWithHashes(options, subject, subjectHashes)
  );
}

export async function hasFreshVerificationSkip(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  return hasFreshSkipWithHashes(
    options,
    subject,
    await hashEvidenceSubjects(options.workspaceRoot, subject)
  );
}

function hasFreshSkipWithHashes(
  options: FreshVerificationOptions,
  subject: string[],
  subjectHashes: Record<string, string>
): boolean {
  const checkArgsHash = hashEvidenceValue(verificationCheckSpec(options.checkId).args);
  const epoch = options.epoch ?? VERIFICATION_EPOCH;
  return options.ledger.all().some((record) => {
    if (record.outcome !== "skip" || record.checkId !== options.checkId) return false;
    if (!subject.every((path) => record.subject.includes(path))) return false;
    if (record.identity.epoch !== epoch) return false;
    if (record.identity.checkArgsHash !== checkArgsHash) return false;
    // Same narrowing as `hasFreshPass` — a skip about A survives a write to B.
    // Kept in sync deliberately: an infra waiver that expires for unrelated
    // reasons produces a blocker without a finding.
    return hashesMatchForSubjects(record.identity.subjectHashes, subjectHashes, subject);
  });
}

/** Browser/behavioral verify waived because Chromium/Playwright is unavailable. */
export async function isBrowserVerifyInfrastructureWaived(options: {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  subjects: string[];
}): Promise<boolean> {
  const browserSkip = await hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "workspace_browser_verify",
    subjects: options.subjects
  });
  if (browserSkip) return true;
  return hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "behavioral_verify",
    subjects: options.subjects
  });
}
