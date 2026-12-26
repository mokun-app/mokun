/**
 * What one phase of the loop reads from the orchestrator and no other phase
 * does. The members every phase may reach are in `OrchestratorHost`
 * (`types.ts`); a phase names these through its own interface, so another
 * phase cannot pick them up.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../../../models/types.js";
import type { ToolMiddleware } from "../../tool-middleware.js";
import type { SubAgentResultCompactor } from "../sub-agent-results.js";
import type { RecoveryEvent } from "../recovery/recovery-engine.js";
import type { AgentOrchestratorConfig } from "../types.js";

/** Read while a request is assembled. */
export interface AssemblePhaseHost {
  readonly enableThinking: boolean;
}

/** Read while a turn streams and its gates run. */
export interface StreamPhaseHost {
  readonly maxStreamRepetitionRetries: number;
}

/** Read while a batch of tool calls is guarded, run and recorded. */
export interface ExecutePhaseHost {
  readonly subAgentResultCompactor: SubAgentResultCompactor;
  readonly _filesCreatedBySubAgents: Set<string>;
  readonly forkSkillCall: AgentOrchestratorConfig["forkSkillCall"];
  readonly resolveAttachments: AgentOrchestratorConfig["resolveAttachments"];
  maybeRedirectWebCollectionDetour(input: {
    webIntent: import("../../task-harness/task-harness-types.js").SubmitWebIntent;
    toolCalls: ProviderToolCall[];
    webCollectionAlreadyRan: boolean;
    dynamicBrowserRecommended: boolean;
    usesStaticWebFetch: boolean;
    discardTurn: () => void;
  }): RecoveryEvent | null;
  readonly hookRunner: AgentOrchestratorConfig["hookRunner"];
  readonly middlewares: ToolMiddleware[];
  /** The chat's shell grants: a widened sandbox is not the closed one a provenance hit may rest on. */
  readonly sessionShellGrants: AgentOrchestratorConfig["sessionShellGrants"];
  readonly maxLoopRecoveries: number;
  invokeLoopRecovery(
    stuckOn: string,
    loopDescription: string | undefined,
    activeRole: ModelRole
  ): Promise<string>;
  /** A permission controller is wired, so `ask` verdicts can reach a human. */
  readonly hasPermissionChannel: boolean;
  readonly getReadRoots: (() => string[]) | undefined;
}

/** Read while a turn without tool calls is checked for completion. */
export interface FinalizePhaseHost {
  readonly finalQaGateMode: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  recordOutcomeAwareQaNudge(options: {
    subject: string;
    cause: string;
    fingerprint: import("../../verification-enablement.js").VerificationBlockerFingerprint;
    loopCtx: {
      qaBlockerFingerprints: Map<
        string,
        import("../../verification-enablement.js").VerificationBlockerFingerprint
      >;
      qaNudgeAbsoluteCounts: Map<string, number>;
    };
    stalledLimit?: number;
    absoluteLimit?: number;
  }): RecoveryEvent;
}

/** Read by the submit entry and the turn loop itself. */
export interface RunLoopPhaseHost {
  readonly maxTurns: number;
  sessionSuccessfulToolchainInstall: boolean;
  readonly embedTexts: AgentOrchestratorConfig["embedTexts"];
  beginSpineSubmit(): void;
}
