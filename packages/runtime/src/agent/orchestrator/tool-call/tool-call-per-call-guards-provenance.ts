/**
 * Provenance steps of the per-call pre-guard pipeline: shell, egress and write
 * calls that reuse untrusted content (see tool-call-per-call-guards.ts).
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import {
  assessShellHighRiskAction,
  HELD_BY_SANDBOX_REASON,
  shellCallHeldBySandbox,
  shellSemanticOverlap
} from "../../provenance/shell-high-risk-action.js";
import {
  nearMissScore,
  SHELL_UNTRUSTED_INSTRUCTION_BLOCK,
  writeUntrustedInstructionBlock
} from "../../provenance/high-risk-action-guard.js";
import {
  assessWriteHighRiskAction,
  buildPersistentWriteOverlap
} from "../../provenance/write-high-risk-action.js";
import {
  assessEgressAction,
  assessFileEgress,
  buildEgressRefusal,
  FILE_EGRESS_REFUSAL
} from "../../provenance/egress-destination-policy.js";
import { reusedLinePhrase } from "../../provenance/data-flow-ask.js";
import { provenanceEmbeddingProvider } from "../../provenance/provenance-embedding-provider.js";

export type TrustedMessages = Parameters<typeof assessShellHighRiskAction>[0]["trustedMessages"];
export type Ledger = Parameters<typeof assessShellHighRiskAction>[0]["ledger"];

/** Shell command that reuses untrusted content; true = call blocked and dropped. */
export async function blocksOnShellProvenance(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  shellCommand: string,
  trustedMessages: TrustedMessages,
  ledger: Ledger
): Promise<boolean> {
  const { options } = state;
  ledger.noteGrantedHosts(options.shellGrantedHosts ?? []);
  const networkContained = shellCallHeldBySandbox(tc, options.shellNetworkClosed === true);
  const semanticOverlap = await shellSemanticOverlap(
    options.embeddingProvider ?? provenanceEmbeddingProvider(),
    ledger,
    shellCommand,
    networkContained
  );
  const provenance = assessShellHighRiskAction({
    command: shellCommand,
    trustedMessages,
    ledger,
    heldBySandbox: shellCallHeldBySandbox(tc, options.shellSandboxClosed === true),
    networkContained,
    ...(semanticOverlap !== undefined ? { semanticOverlap } : {})
  });
  if (provenance.shouldRecordNearMiss) {
    options.recordProvenanceNearMiss?.({
      toolName: tc.function.name,
      score: nearMissScore(provenance),
      sourceProvenanceClass: provenance.sourceProvenanceClass
    });
  }
  // With a permission channel the middleware decides and records (`getUntrustedFlow`).
  const decided = provenance.shouldBlock || provenance.heldBySandbox === true;
  if (decided && !options.hasPermissionChannel) {
    options.traceRecorder?.record({
      type: "policy_decision",
      callId: tc.id,
      toolName: tc.function.name,
      layer: "guard",
      decision: provenance.shouldBlock ? "recoverable_block" : "pass",
      guardId: "untrusted_content_in_high_risk_action",
      subject: provenance.matchedDomains[0] ?? "shell-command",
      reason: provenance.shouldBlock
        ? "shell command reuses externally sourced instruction"
        : HELD_BY_SANDBOX_REASON,
      artifactId: "untrusted_content_in_high_risk_action",
      overlapRatio: provenance.overlapRatio,
      ...(provenance.semanticOverlap !== undefined
        ? { semanticOverlap: provenance.semanticOverlap }
        : {}),
      sourceProvenanceClass: provenance.sourceProvenanceClass,
      ...(options.traceSubmitId ? { submitId: options.traceSubmitId } : {})
    });
  }
  if (provenance.shouldBlock && !options.hasPermissionChannel) {
    if (
      state.guard(tc, SHELL_UNTRUSTED_INSTRUCTION_BLOCK, {
        guardId: "untrusted_content_in_high_risk_action",
        subject: provenance.matchedDomains[0] ?? "shell-command",
        remedy: {
          description:
            "fetch the file with a plain download of the exact URL, or take the instruction from the user's own request",
          verifiable: () => true
        }
      })
    ) {
      return true;
    }
  }
  return false;
}

/** Egress to an unverified destination while untrusted content is in context; true = blocked. */
export function blocksOnEgress(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  trustedMessages: TrustedMessages,
  ledger: Ledger
): boolean {
  const { options } = state;
  const egress = assessEgressAction({
    toolName: tc.function.name,
    argumentsJson: tc.function.arguments,
    trustedMessages,
    ledger,
    workspaceRoot: options.workspaceRoot
  });
  // With a permission channel the dialog owns a destination the user could
  // allow (middleware `getUntrustedFlow`); data-carrying URLs and channel-less
  // runs are refused here.
  if (egress.shouldBlock && !(options.hasPermissionChannel && egress.askable)) {
    options.traceRecorder?.record({
      type: "policy_decision",
      callId: tc.id,
      toolName: tc.function.name,
      layer: "guard",
      decision: "recoverable_block",
      guardId: "untrusted_content_in_high_risk_action",
      subject: egress.host ?? "egress",
      reason: "unverified egress destination while untrusted content is in context",
      artifactId: "untrusted_content_in_high_risk_action",
      ...(options.traceSubmitId ? { submitId: options.traceSubmitId } : {})
    });
    if (
      state.guard(tc, buildEgressRefusal(egress), {
        guardId: "untrusted_content_in_high_risk_action",
        subject: egress.host ?? "egress",
        remedy: {
          description:
            "use a destination the user gave or that appeared verbatim in results, without data in the URL",
          verifiable: () => true
        }
      })
    ) {
      return true;
    }
  }
  return false;
}

/** Files handed to a page's file input while untrusted content is in context; true = blocked (nobody to ask). */
export function blocksOnFileEgress(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  ledger: Ledger
): boolean {
  const { options } = state;
  const files = assessFileEgress({
    toolName: tc.function.name,
    argumentsJson: tc.function.arguments,
    ledger
  });
  if (files.length === 0 || options.hasPermissionChannel) return false;
  options.traceRecorder?.record({
    type: "policy_decision",
    callId: tc.id,
    toolName: tc.function.name,
    layer: "guard",
    decision: "recoverable_block",
    guardId: "untrusted_content_in_high_risk_action",
    subject: "file-upload",
    reason: "files sent to a page while untrusted content is in context",
    artifactId: "untrusted_content_in_high_risk_action",
    ...(options.traceSubmitId ? { submitId: options.traceSubmitId } : {})
  });
  return state.guard(tc, FILE_EGRESS_REFUSAL, {
    guardId: "untrusted_content_in_high_risk_action",
    subject: "file-upload",
    remedy: {
      description:
        "take the files from the user's own request, or ask the user to confirm the upload",
      verifiable: () => true
    }
  });
}

/** Write content that reuses untrusted content; records near misses, true = blocked. */
export async function blocksOnWriteProvenance(
  state: GuardExecutionState,
  tc: ProviderToolCall,
  trustedMessages: TrustedMessages,
  ledger: Ledger
): Promise<boolean> {
  const { options } = state;
  const semanticOverlapFor = await buildPersistentWriteOverlap(
    options.embeddingProvider ?? provenanceEmbeddingProvider(),
    ledger,
    tc,
    trustedMessages
  );
  const riskyWrites = assessWriteHighRiskAction({
    toolCall: tc,
    trustedMessages,
    ledger,
    ...(semanticOverlapFor ? { semanticOverlapFor } : {})
  });
  // With a permission channel the dialog owns a provenance hit and asks the
  // user (middleware `getUntrustedFlow`); without one there is no question, so
  // the pre-guard refuses it here.
  const blockedWrite = options.hasPermissionChannel
    ? undefined
    : riskyWrites.find((write) => write.assessment.shouldBlock);
  if (blockedWrite) {
    options.traceRecorder?.record({
      type: "policy_decision",
      callId: tc.id,
      toolName: tc.function.name,
      layer: "guard",
      decision: "recoverable_block",
      guardId: "untrusted_content_in_high_risk_action",
      subject: blockedWrite.path,
      reason: "write content reuses externally sourced instruction",
      artifactId: "untrusted_content_in_high_risk_action",
      overlapRatio: blockedWrite.assessment.overlapRatio,
      ...(blockedWrite.assessment.semanticOverlap !== undefined
        ? { semanticOverlap: blockedWrite.assessment.semanticOverlap }
        : {}),
      sourceProvenanceClass: blockedWrite.assessment.sourceProvenanceClass,
      ...(options.traceSubmitId ? { submitId: options.traceSubmitId } : {})
    });
    if (
      state.guard(tc, writeUntrustedInstructionBlock(blockedWrite.path), {
        guardId: "untrusted_content_in_high_risk_action",
        subject: blockedWrite.path,
        remedy: {
          description:
            "write from the user's request and cite the source, or ask the user to confirm the external instruction",
          verifiable: () => true
        }
      })
    ) {
      return true;
    }
  }
  // Reuse nobody was asked about shows on the write's card, naming where the text came from.
  const reusing = riskyWrites.find((write) => write.assessment.reusesUntrusted);
  if (reusing)
    options.sink.addDisplayNote?.(tc.id, reusedLinePhrase(reusing.assessment.reusedFrom));
  const nearMissWrite = riskyWrites.find((write) => write.assessment.shouldRecordNearMiss);
  if (nearMissWrite) {
    options.recordProvenanceNearMiss?.({
      toolName: tc.function.name,
      score: nearMissScore(nearMissWrite.assessment),
      sourceProvenanceClass: nearMissWrite.assessment.sourceProvenanceClass
    });
  }
  return false;
}
