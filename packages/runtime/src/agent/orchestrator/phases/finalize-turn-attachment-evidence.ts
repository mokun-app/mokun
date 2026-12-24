/**
 * Attachment evidence at the final answer: a file in uploads/ that the answer
 * analyses without ever reading it is a fidelity bug. Targets are seeded once
 * per submit; the check names the ones neither the attached context, vision
 * nor a tool read covered.
 */

import { attachmentTargetCoveredInHistory } from "../../attachment-evidence-directive.js";
import {
  hasAttachmentAnalysisPass,
  hasFreshAttachmentSourceAvailability,
  hasFreshAttachmentSourceConsumption,
  parseAttachmentEvidenceTargetsFromControls
} from "../../attachment-evidence-policy.js";
import type { AttachmentEvidenceTarget } from "../../attachment-evidence-policy.js";
import { isTabularAttachmentDocument } from "../../document-attachment-context.js";
import { messageContentText } from "../../../provider/openai-provider-types.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { OrchestratorHost } from "./types.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

type TargetHost = Pick<OrchestratorHost, "activeRunControls"> &
  SubmitInputHost<"attachmentEvidenceTargets">;

/** Loop-owned targets first, then the host's, then those parsed from the live controls. */
function currentAttachmentTargets(
  host: TargetHost,
  loopCtx: Pick<LoopTurnContext, "attachmentEvidenceTargets">
): readonly AttachmentEvidenceTarget[] {
  if (loopCtx.attachmentEvidenceTargets.length > 0) return loopCtx.attachmentEvidenceTargets;
  if (host.submitInput.attachmentEvidenceTargets.length > 0)
    return host.submitInput.attachmentEvidenceTargets;
  return parseAttachmentEvidenceTargetsFromControls(host.activeRunControls.values());
}

/** Seeds the submit's evidence / analysis paths the first time a final answer is judged. */
export function seedAttachmentEvidence(
  host: TargetHost,
  loopCtx: Pick<
    LoopTurnContext,
    "attachmentEvidencePaths" | "attachmentEvidenceTargets" | "seedAttachmentPaths"
  >
): void {
  if (loopCtx.attachmentEvidencePaths.length > 0) return;
  loopCtx.seedAttachmentPaths(currentAttachmentTargets(host, loopCtx));
}

/** Targets known by path only (no typed record) are documents; spreadsheets are analysis-ready. */
function targetsFromPaths(paths: readonly string[]): AttachmentEvidenceTarget[] {
  return paths.map((p) => ({
    path: p,
    filename: p.split("/").pop() ?? p,
    kind: "document" as const,
    ...(isTabularAttachmentDocument({ filename: p.split("/").pop() ?? p })
      ? { analysisReady: true }
      : {})
  }));
}

/** Attachments this answer never read, in the order the submit declared them. */
export async function findUnreadAttachmentTargets(
  host: Pick<OrchestratorHost, "activeRunControls" | "history" | "workspaceRoot"> &
    SubmitInputHost<"attachmentEvidenceTargets" | "traceSubmitId">,
  loopCtx: Pick<
    LoopTurnContext,
    "attachmentEvidenceTargets" | "attachmentEvidencePaths" | "evidenceLedger"
  >
): Promise<AttachmentEvidenceTarget[]> {
  const targets = currentAttachmentTargets(host, loopCtx);
  const effectiveTargets: readonly AttachmentEvidenceTarget[] =
    targets.length > 0 ? targets : targetsFromPaths(loopCtx.attachmentEvidencePaths);
  const historyTexts = host.history.getHistory().map((m) => messageContentText(m.content));
  const availability = await Promise.all(
    effectiveTargets.map(async (target) => ({
      target,
      fresh: await hasFreshAttachmentSourceAvailability({
        ledger: loopCtx.evidenceLedger,
        target,
        epoch: host.submitInput.traceSubmitId,
        workspaceRoot: host.workspaceRoot
      }),
      consumed: await hasFreshAttachmentSourceConsumption({
        ledger: loopCtx.evidenceLedger,
        target,
        epoch: host.submitInput.traceSubmitId,
        workspaceRoot: host.workspaceRoot
      })
    }))
  );
  return (
    availability
      // History fallback keeps legacy sessions functional until their next
      // canonical submit projection seeds typed source-availability evidence.
      .filter(
        ({ target, fresh, consumed }) =>
          !fresh && !consumed && !attachmentTargetCoveredInHistory(target, historyTexts)
      )
      .map(({ target }) => target)
      .filter(
        (target) =>
          !hasAttachmentAnalysisPass({
            ledger: loopCtx.evidenceLedger,
            path: target.path,
            epoch: host.submitInput.traceSubmitId
          })
      )
  );
}
