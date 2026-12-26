/**
 * The provenance guards of the per-call list: shell, egress, upload and write
 * calls that reuse untrusted content.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import { reusedLinePhrase } from "../../provenance/data-flow-ask.js";
import {
  assessEgressAction,
  assessFileEgress,
  buildEgressRefusal,
  FILE_EGRESS_REFUSAL
} from "../../provenance/egress-destination-policy.js";
import {
  nearMissScore,
  SHELL_UNTRUSTED_INSTRUCTION_BLOCK,
  writeUntrustedInstructionBlock,
  type HighRiskAssessment
} from "../../provenance/high-risk-action-guard.js";
import { extractToolFieldSinkWrites } from "../../provenance/persistent-instruction-sinks.js";
import { provenanceEmbeddingProvider } from "../../provenance/provenance-embedding-provider.js";
import {
  assessShellHighRiskAction,
  HELD_BY_SANDBOX_REASON,
  shellCallHeldBySandbox,
  shellSemanticOverlap
} from "../../provenance/shell-high-risk-action.js";
import { parseShellCommandFromToolCall } from "../../provenance/verification-pre-guards.js";
import {
  assessWriteHighRiskAction,
  buildPersistentWriteOverlap,
  type WriteRiskAssessment
} from "../../provenance/write-high-risk-action.js";
import type {
  PerCallFinding,
  PerCallGuard,
  PerCallGuardFacts,
  PerCallVerdict,
  ProvenanceDecision,
  ProvenanceNearMiss
} from "./per-call-guard-types.js";
import { perCallTargetPath } from "./per-call-target-path.js";

const UNTRUSTED_ACTION_GUARD = "untrusted_content_in_high_risk_action";

/** Every provenance refusal stands on every serving class. */
function refusal(subject: string, body: PerCallVerdict["refusal"], remedy: string): PerCallVerdict {
  return {
    guardId: UNTRUSTED_ACTION_GUARD,
    refusal: body,
    subject,
    remedy,
    unconditional: true
  };
}

function nearMissOf(assessment: HighRiskAssessment): ProvenanceNearMiss {
  return {
    score: nearMissScore(assessment),
    sourceProvenanceClass: assessment.sourceProvenanceClass
  };
}

function measuresOf(assessment: HighRiskAssessment): ProvenanceDecision["measures"] {
  return {
    overlapRatio: assessment.overlapRatio,
    ...(assessment.semanticOverlap !== undefined
      ? { semanticOverlap: assessment.semanticOverlap }
      : {}),
    sourceProvenanceClass: assessment.sourceProvenanceClass
  };
}

async function assessShellReuse(
  call: ProviderToolCall,
  facts: PerCallGuardFacts
): Promise<HighRiskAssessment | undefined> {
  const command = parseShellCommandFromToolCall(call);
  const provenance = facts.provenance;
  // With a permission channel the middleware decides (`getUntrustedFlow`).
  const dialogDecides = facts.hasPermissionChannel && !facts.rules.recordsProvenance;
  if (!command || !provenance || dialogDecides) return undefined;
  const { ledger } = provenance;
  ledger.noteGrantedHosts(provenance.shellGrantedHosts);
  const networkContained = shellCallHeldBySandbox(call, provenance.shellNetworkClosed);
  const semanticOverlap = await shellSemanticOverlap(
    provenance.embeddingProvider ?? provenanceEmbeddingProvider(),
    ledger,
    command,
    networkContained
  );
  return assessShellHighRiskAction({
    command,
    trustedMessages: provenance.trustedMessages,
    ledger,
    heldBySandbox: shellCallHeldBySandbox(call, provenance.shellSandboxClosed),
    networkContained,
    ...(semanticOverlap !== undefined ? { semanticOverlap } : {})
  });
}

/** A shell command that replays untrusted content. */
const shellReuse: PerCallGuard = {
  id: "shell_reuse",
  async evaluate(call, facts) {
    const assessed = await assessShellReuse(call, facts);
    if (!assessed) return undefined;
    const nearMiss = assessed.shouldRecordNearMiss ? nearMissOf(assessed) : undefined;
    const decided = assessed.shouldBlock || assessed.heldBySandbox === true;
    if (!decided || facts.hasPermissionChannel) return { nearMiss };
    const subject = assessed.matchedDomains[0] ?? "shell-command";
    return {
      nearMiss,
      decision: {
        decision: assessed.shouldBlock ? "recoverable_block" : "pass",
        subject,
        reason: assessed.shouldBlock
          ? "shell command reuses externally sourced instruction"
          : HELD_BY_SANDBOX_REASON,
        measures: measuresOf(assessed)
      },
      verdict: assessed.shouldBlock
        ? refusal(
            subject,
            SHELL_UNTRUSTED_INSTRUCTION_BLOCK,
            "fetch the file with a plain download of the exact URL, or take the instruction from the user's own request"
          )
        : undefined
    };
  }
};

/** Egress to an unverified destination while untrusted content is in context. */
const egressDestination: PerCallGuard = {
  id: "egress_destination",
  evaluate(call, facts) {
    if (!facts.provenance) return undefined;
    const egress = assessEgressAction({
      toolName: call.function.name,
      argumentsJson: call.function.arguments,
      trustedMessages: facts.provenance.trustedMessages,
      ledger: facts.provenance.ledger,
      workspaceRoot: facts.workspaceRoot
    });
    // With a permission channel the dialog owns a destination the user could
    // allow (middleware `getUntrustedFlow`); data-carrying URLs and channel-less
    // runs are refused here.
    if (!egress.shouldBlock || (facts.hasPermissionChannel && egress.askable)) return undefined;
    const subject = egress.host ?? "egress";
    return {
      decision: {
        decision: "recoverable_block",
        subject,
        reason: "unverified egress destination while untrusted content is in context"
      },
      verdict: refusal(
        subject,
        buildEgressRefusal(egress),
        "use a destination the user gave or that appeared verbatim in results, without data in the URL"
      )
    };
  }
};

/** Files handed to a page's file input while untrusted content is in context, with nobody to ask. */
const fileUpload: PerCallGuard = {
  id: "file_upload",
  evaluate(call, facts) {
    if (!facts.provenance) return undefined;
    const files = assessFileEgress({
      toolName: call.function.name,
      argumentsJson: call.function.arguments,
      ledger: facts.provenance.ledger
    });
    if (files.length === 0 || facts.hasPermissionChannel) return undefined;
    return {
      decision: {
        decision: "recoverable_block",
        subject: "file-upload",
        reason: "files sent to a page while untrusted content is in context"
      },
      verdict: refusal(
        "file-upload",
        FILE_EGRESS_REFUSAL,
        "take the files from the user's own request, or ask the user to confirm the upload"
      )
    };
  }
};

/** Whether the write-reuse check reads this call in this loop. */
function judgesWriteReuse(call: ProviderToolCall, facts: PerCallGuardFacts): boolean {
  if (facts.rules.writeReuseScope === "every_call") return true;
  if (facts.hasPermissionChannel && !facts.rules.recordsProvenance) return false;
  // Text a call persists for later chats (memory, instructions, skills) is checked
  // like a file write, whether or not the call names a path.
  const writesNamedPath = Boolean(
    perCallTargetPath(call, facts.rules) &&
    toolCallWritesFiles(call.function.name, call.function.arguments)
  );
  return writesNamedPath || extractToolFieldSinkWrites(call).length > 0;
}

function writeReuseFinding(
  risky: WriteRiskAssessment[],
  hasPermissionChannel: boolean
): PerCallFinding {
  // With a permission channel the dialog owns a provenance hit and asks the
  // user (middleware `getUntrustedFlow`); without one there is no question, so
  // the guard refuses it here.
  const blocked = hasPermissionChannel
    ? undefined
    : risky.find((write) => write.assessment.shouldBlock);
  // Reuse nobody was asked about shows on the write's card, naming where the text came from.
  const reusing = risky.find((write) => write.assessment.reusesUntrusted);
  const nearMiss = risky.find((write) => write.assessment.shouldRecordNearMiss);
  const ifRun = {
    displayNote: reusing ? reusedLinePhrase(reusing.assessment.reusedFrom) : undefined,
    nearMiss: nearMiss ? nearMissOf(nearMiss.assessment) : undefined
  };
  if (!blocked) return { ifRun };
  return {
    decision: {
      decision: "recoverable_block",
      subject: blocked.path,
      reason: "write content reuses externally sourced instruction",
      measures: measuresOf(blocked.assessment)
    },
    verdict: refusal(
      blocked.path,
      writeUntrustedInstructionBlock(blocked.path),
      "write from the user's request and cite the source, or ask the user to confirm the external instruction"
    ),
    ifRun
  };
}

/** A write (or persisted text) that reuses untrusted content. */
const writeReuse: PerCallGuard = {
  id: "write_reuse",
  async evaluate(call, facts) {
    const provenance = facts.provenance;
    if (!provenance || !judgesWriteReuse(call, facts)) return undefined;
    const { ledger, trustedMessages } = provenance;
    const semanticOverlapFor = await buildPersistentWriteOverlap(
      provenance.embeddingProvider ?? provenanceEmbeddingProvider(),
      ledger,
      call,
      trustedMessages
    );
    const risky = assessWriteHighRiskAction({
      toolCall: call,
      trustedMessages,
      ledger,
      ...(semanticOverlapFor ? { semanticOverlapFor } : {})
    });
    return writeReuseFinding(risky, facts.hasPermissionChannel);
  }
};

/** In precedence order: the instruction replay is the more specific refusal than the egress. */
export const SHELL_AND_EGRESS_GUARDS: readonly PerCallGuard[] = [
  shellReuse,
  egressDestination,
  fileUpload
];

export const WRITE_REUSE_GUARD: PerCallGuard = writeReuse;
