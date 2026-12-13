import { hashEvidenceSubjects, hashEvidenceValue } from "./evidence/evidence-ledger.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import type { EvidenceOutcome } from "./evidence/types.js";
import type {
  AttachmentEvidenceOperation,
  AttachmentEvidenceTarget
} from "./attachment-evidence-policy.js";

export const ATTACHMENT_DERIVED_RESULT_CHECK_ID = "attachment_derived_result";
export const ATTACHMENT_MATERIALIZED_OUTPUT_CHECK_ID = "attachment_materialized_output";
export const ATTACHMENT_SOURCE_AVAILABILITY_CHECK_ID = "attachment_source_availability";
export const ATTACHMENT_SOURCE_CONSUMED_CHECK_ID = "attachment_source_consumed";

function attachmentSourceAvailabilityArgsHash(target: AttachmentEvidenceTarget): string {
  return hashEvidenceValue({
    kind: target.kind,
    representation: target.analysisRepresentation ?? "unavailable",
    disclosedUnitCount: target.disclosedUnitCount ?? null,
    totalUnitCount: target.totalUnitCount ?? null,
    visionState: target.visionState ?? "not_applicable"
  });
}

/** Seed direct DOC_CONTEXT/provider-pixel availability into the shared ledger. */
export function recordAttachmentSourceAvailability(
  ledger: EvidenceLedger,
  targets: readonly AttachmentEvidenceTarget[],
  epoch: string
): void {
  for (const target of targets) {
    if (!target.sourceHash || target.pathAvailable !== true) continue;
    const directlyAvailable =
      target.kind === "image"
        ? target.visionState === "available"
        : target.extractionOutcome === "complete" &&
          target.analysisRepresentation !== "unavailable" &&
          target.truncated === false;
    const outcome: EvidenceOutcome = directlyAvailable ? "pass" : "partial";
    ledger.append({
      checkId: ATTACHMENT_SOURCE_AVAILABILITY_CHECK_ID,
      checkVersion: "1",
      subject: [target.path],
      outcome,
      summary: directlyAvailable
        ? "Current attachment representation is directly available to the provider"
        : "Current attachment representation requires a deeper consumer",
      identity: {
        subjectHashes: { [target.path]: target.sourceHash },
        checkArgsHash: attachmentSourceAvailabilityArgsHash(target),
        epoch
      }
    });
  }
}

export async function hasFreshAttachmentSourceAvailability(options: {
  ledger: EvidenceLedger;
  target: AttachmentEvidenceTarget;
  epoch: string;
  workspaceRoot: string;
}): Promise<boolean> {
  const subjectHashes = await hashEvidenceSubjects(options.workspaceRoot, [options.target.path]);
  return options.ledger.hasFreshPass({
    checkIds: [ATTACHMENT_SOURCE_AVAILABILITY_CHECK_ID],
    subject: [options.target.path],
    identity: {
      subjectHashes,
      checkArgsHash: attachmentSourceAvailabilityArgsHash(options.target),
      epoch: options.epoch
    }
  });
}

export function attachmentSourceConsumedArgsHash(target: AttachmentEvidenceTarget): string {
  return hashEvidenceValue({ consumer: "workspace_read", kind: target.kind });
}

export async function hasFreshAttachmentSourceConsumption(options: {
  ledger: EvidenceLedger;
  target: AttachmentEvidenceTarget;
  epoch: string;
  workspaceRoot: string;
}): Promise<boolean> {
  const subjectHashes = await hashEvidenceSubjects(options.workspaceRoot, [options.target.path]);
  return options.ledger.hasFreshPass({
    checkIds: [ATTACHMENT_SOURCE_CONSUMED_CHECK_ID],
    subject: [options.target.path],
    identity: {
      subjectHashes,
      checkArgsHash: attachmentSourceConsumedArgsHash(options.target),
      epoch: options.epoch
    }
  });
}

export function attachmentAnalysisCheckArgsHash(
  operation: Extract<AttachmentEvidenceOperation, "inspect" | "compute" | "materialize">
): string {
  return hashEvidenceValue({ operation });
}

export function hasAttachmentAnalysisPass(options: {
  ledger: EvidenceLedger;
  path: string;
  epoch: string;
  requiredOperation?: Extract<AttachmentEvidenceOperation, "inspect" | "compute">;
}): boolean {
  const normalizedPath = normalizeAttachmentEvidencePath(options.path);
  const acceptedOperations =
    options.requiredOperation === "compute"
      ? (["compute"] as const)
      : (["inspect", "compute"] as const);
  return options.ledger
    .all()
    .some(
      (record) =>
        record.checkId === ATTACHMENT_DERIVED_RESULT_CHECK_ID &&
        record.outcome === "pass" &&
        record.identity.epoch === options.epoch &&
        record.subject.some(
          (subject) => normalizeAttachmentEvidencePath(subject) === normalizedPath
        ) &&
        acceptedOperations.some(
          (operation) =>
            record.identity.checkArgsHash === attachmentAnalysisCheckArgsHash(operation)
        )
    );
}

export function normalizeAttachmentEvidencePath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\.\//, "")
    .trim();
}
