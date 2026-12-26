/**
 * What a per-call guard reads (the facts of one loop) and what it returns.
 * The ordered list is `per-call-guards.ts`; each loop applies the findings.
 */

import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import type { EmbeddingProvider } from "../../../embeddings/embedding-provider.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../../provider/openai-compatible-gateway.js";
import type { SkillWorkspacePolicy } from "../../../skills/skill-workspace-policy.js";
import type { PolicyRefusal } from "../../policy/steering-render.js";
import type { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import type { ProvenanceClass } from "../../provenance/types.js";

/**
 * Which guards a loop runs differently, by kind of loop. The loops also differ
 * in the facts they can fill (`PerCallGuardFacts`) and in how they apply a
 * verdict: a sub-agent asks the serving class whether a guard blocks.
 */
export interface PerCallLoopRules {
  /**
   * The loop writes provenance trace rows, near misses and card notes, so a
   * reuse check runs even when the permission dialog is the one that decides.
   */
  readonly recordsProvenance: boolean;
  /** Which calls the write-reuse check reads. */
  readonly writeReuseScope: "every_call" | "path_writes_and_field_sinks";
  /**
   * The single path a call is judged by: its first declared write subject when
   * it writes files, or only its `path` argument.
   */
  readonly targetPathFrom: "write_subjects" | "path_argument";
  /** The loop has no separate step for writes onto renderer-owned files. */
  readonly checksRendererOwnedWrites: boolean;
}

export const PARENT_LOOP_RULES: PerCallLoopRules = {
  recordsProvenance: true,
  writeReuseScope: "every_call",
  targetPathFrom: "write_subjects",
  checksRendererOwnedWrites: false
};

export const SUB_AGENT_LOOP_RULES: PerCallLoopRules = {
  recordsProvenance: false,
  writeReuseScope: "path_writes_and_field_sinks",
  targetPathFrom: "path_argument",
  checksRendererOwnedWrites: true
};

/** The untrusted-content facts; without them no provenance guard runs. */
export interface PerCallProvenanceFacts {
  readonly ledger: UntrustedContentLedger;
  readonly trustedMessages: ProviderMessage[];
  readonly shellSandboxClosed: boolean;
  readonly shellNetworkClosed: boolean;
  readonly shellGrantedHosts: readonly string[];
  /** Absent: the shared local model (`provenance-embedding-provider.ts`). */
  readonly embeddingProvider?: EmbeddingProvider | undefined;
}

export interface PerCallGuardFacts {
  readonly rules: PerCallLoopRules;
  readonly workspaceRoot: string;
  /** A permission dialog exists, so an `ask` verdict can be asked. */
  readonly hasPermissionChannel: boolean;
  readonly provenance?: PerCallProvenanceFacts | undefined;
  readonly skillWorkspacePolicy?: SkillWorkspacePolicy | undefined;
  /** Folders beside the workspace that may be written. */
  readonly writePrefixes?: string[] | undefined;
  /** Folders beside the workspace that may be read without a question. */
  readonly readPrefixes: () => string[];
  /** An empty create over an existing file is judged. */
  readonly checksCreateOverExisting: boolean;
  /** The parent's write scope is unknown: every file write is refused. */
  readonly guardFactsUnavailable?: boolean | undefined;
}

export interface PerCallVerdict {
  readonly guardId: string;
  readonly refusal: PolicyRefusal;
  readonly subject: string;
  /** What the model can do instead; without one the policy engine cannot hold a recoverable block. */
  readonly remedy?: string;
  /** Blocking also arms the recovery mode of this kind, where the loop has one. */
  readonly arms?: "create_on_existing";
  /** The refusal stands whatever the serving class says about the guard. */
  readonly unconditional?: true;
  /**
   * The refusal of missing parent facts is no guard's own: a sub-agent's block
   * result carries no guard id, `guardId` names the boundary it stands in for.
   */
  readonly unnamed?: true;
}

export interface ProvenanceNearMiss {
  readonly score: number;
  readonly sourceProvenanceClass: ProvenanceClass;
}

/** The trace row of a provenance decision, without the call and guard fields. */
export interface ProvenanceDecision {
  readonly decision: "recoverable_block" | "pass";
  readonly subject: string;
  readonly reason: string;
  readonly measures?:
    | {
        readonly overlapRatio: number;
        readonly semanticOverlap?: number;
        readonly sourceProvenanceClass: ProvenanceClass;
      }
    | undefined;
}

/**
 * What one guard found about one call. A consumer applies the fields in this
 * order: `nearMiss`, `decision`, `verdict`; `ifRun` and `guidance` only when
 * the verdict did not block.
 */
export interface PerCallFinding {
  readonly nearMiss?: ProvenanceNearMiss | undefined;
  readonly decision?: ProvenanceDecision | undefined;
  readonly verdict?: PerCallVerdict | undefined;
  readonly ifRun?: {
    readonly displayNote?: DisplayPhrase | undefined;
    readonly nearMiss?: ProvenanceNearMiss | undefined;
  };
  /** A caveat of an allowed call, for the model. */
  readonly guidance?: PolicyRefusal | undefined;
}

export interface PerCallGuard {
  readonly id: string;
  evaluate(
    call: ProviderToolCall,
    facts: PerCallGuardFacts
  ): PerCallFinding | undefined | Promise<PerCallFinding | undefined>;
}
