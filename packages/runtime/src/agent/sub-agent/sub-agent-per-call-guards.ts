/**
 * Per-call guards for sub-agent tool execution: the shared ordered list
 * (`turn/tool-call/per-call-guards.ts`), applied through
 * {@link resolveSubAgentGuardBlocksExecution}. A sub-agent has no steer channel
 * and no policy sink, so only a refusal of a finding reaches it.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import path from "node:path";
import { resolveSubAgentGuardBlocksExecution } from "../policy/harness-strictness.js";
import type { SlicePlanState } from "../workplan/slice-orchestrator.js";
import type { SkillWorkspacePolicy } from "../../skills/skill-workspace-policy.js";
import type { SubAgentParentBrief, SubAgentParentHarness, SubAgentType } from "./types.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  SUB_AGENT_LOOP_RULES,
  type PerCallGuardFacts
} from "../turn/tool-call/per-call-guard-types.js";
import { PER_CALL_GUARDS } from "../turn/tool-call/per-call-guards.js";

export interface SubAgentGuardContext {
  harness: SubAgentParentHarness;
  workspaceRoot: string;
  agentType: SubAgentType;
  skillWorkspacePolicy?: SkillWorkspacePolicy;
  readRoots?: string[];
  slicePlanState?: SlicePlanState | null;
  /** Parent's live provenance ledger and trusted-message snapshot. */
  untrustedContentLedger?: UntrustedContentLedger;
  trustedMessages?: ProviderMessage[];
  /** The OS sandbox is closed for un-escalated shell commands: a provenance hit on one is held. */
  shellSandboxClosed?: boolean;
  /** The OS sandbox is active with its network closed: a yes may cover later contained commands. */
  shellNetworkClosed?: boolean;
  /** The chat's working folder. */
  workingFolder?: string;
  /** Hosts the user opened for the parent's shell. */
  shellGrantedHosts?: readonly string[];
  /** Provider for the semantic provenance check (defaults to the shared local model). */
  embeddingProvider?: EmbeddingProvider;
  /**
   * The parent has a permission dialog and sub-agent calls run through its
   * middleware: the `ask`-tier cases are left to it, as in the parent loop.
   */
  hasPermissionChannel?: true;
  /** Parent guard facts are missing — scope-class guards fail closed on writes. */
  guardFactsUnavailable?: true;
}

/**
 * Harness snapshot used when no parent brief exists (a brief builder that threw
 * — the spawn turn builds the brief even for unparseable spawn args, and the
 * builder never lets a support excerpt fail it). What this default covers is
 * narrow on purpose: the universal guards whose facts come from the call and
 * the workspace (`path_boundary`) still fail CLOSED. The scope
 * guards whose facts only the parent has — skill package/artifact/deliverable,
 * single-file scope, provenance — cannot be reconstructed here; that is why the
 * brief's guard facts are built infallibly rather than defaulted.
 */
export const SAFE_DEFAULT_SUB_AGENT_HARNESS: SubAgentParentHarness = {
  servingClass: "local_fragile",
  greenfieldMode: false,
  stackBootstrapped: false,
  scaffoldEstablished: false,
  bootstrapRecovery: "off"
};

/**
 * Brief for a spawn whose parent brief could not be built: universal guards run
 * on the safe-default harness, and the scope guards that need parent facts fail
 * closed (`guardFactsUnavailable`).
 */
export function buildUnavailableParentBrief(): SubAgentParentBrief {
  return { harness: SAFE_DEFAULT_SUB_AGENT_HARNESS, guardFactsUnavailable: true };
}

/** Guard context for one sub-agent call — always resolvable, never skipped. */
export function resolveSubAgentGuardContext(input: {
  parentBrief?: SubAgentParentBrief | undefined;
  cwd?: string | undefined;
  agentType: SubAgentType;
}): SubAgentGuardContext {
  const brief = input.parentBrief;
  return {
    harness: brief?.harness ?? SAFE_DEFAULT_SUB_AGENT_HARNESS,
    workspaceRoot: path.resolve(input.cwd ?? process.cwd()),
    agentType: input.agentType,
    ...(brief?.guardFactsUnavailable ? { guardFactsUnavailable: true as const } : {}),
    ...(brief?.hasPermissionChannel ? { hasPermissionChannel: true as const } : {}),
    ...(brief?.skillWorkspacePolicy ? { skillWorkspacePolicy: brief.skillWorkspacePolicy } : {}),
    ...(brief?.readRoots ? { readRoots: brief.readRoots } : {}),
    ...(brief?.slicePlanState !== undefined ? { slicePlanState: brief.slicePlanState } : {}),
    ...(brief?.provenance
      ? {
          untrustedContentLedger: brief.provenance.ledger,
          trustedMessages: brief.provenance.trustedMessages,
          ...(brief.provenance.shellSandboxClosed ? { shellSandboxClosed: true } : {}),
          ...(brief.provenance.shellNetworkClosed ? { shellNetworkClosed: true } : {}),
          ...(brief.provenance.workingFolder
            ? { workingFolder: brief.provenance.workingFolder }
            : {}),
          ...(brief.provenance.shellGrantedHosts
            ? { shellGrantedHosts: brief.provenance.shellGrantedHosts }
            : {})
        }
      : {})
  };
}

/** A block names the guard that refused (absent only for the fail-closed missing-facts refusal). */
export type SubAgentGuardResult =
  { blocked: true; message: string; guardId?: string } | { blocked: false };

function subAgentGuardFacts(ctx: SubAgentGuardContext): PerCallGuardFacts {
  return {
    rules: SUB_AGENT_LOOP_RULES,
    workspaceRoot: ctx.workspaceRoot,
    hasPermissionChannel: ctx.hasPermissionChannel === true,
    ...(ctx.untrustedContentLedger
      ? {
          provenance: {
            ledger: ctx.untrustedContentLedger,
            trustedMessages: ctx.trustedMessages ?? [],
            shellSandboxClosed: ctx.shellSandboxClosed === true,
            shellNetworkClosed: ctx.shellNetworkClosed === true,
            shellGrantedHosts: ctx.shellGrantedHosts ?? [],
            embeddingProvider: ctx.embeddingProvider,
            workingFolder: ctx.workingFolder
          }
        }
      : {}),
    skillWorkspacePolicy: ctx.skillWorkspacePolicy,
    readPrefixes: () => ctx.readRoots ?? [],
    checksCreateOverExisting: true,
    guardFactsUnavailable: ctx.guardFactsUnavailable
  };
}

export async function applySubAgentPerCallGuard(
  toolCall: ProviderToolCall,
  ctx: SubAgentGuardContext
): Promise<SubAgentGuardResult> {
  const facts = subAgentGuardFacts(ctx);
  for (const guard of PER_CALL_GUARDS) {
    const verdict = (await guard.evaluate(toolCall, facts))?.verdict;
    if (!verdict) continue;
    const blocks =
      verdict.unconditional ||
      resolveSubAgentGuardBlocksExecution(verdict.guardId, ctx.harness.servingClass);
    if (!blocks) continue;
    const message = renderBlockedRefusal(verdict.refusal);
    return verdict.unnamed
      ? { blocked: true, message }
      : { blocked: true, message, guardId: verdict.guardId };
  }
  return { blocked: false };
}
