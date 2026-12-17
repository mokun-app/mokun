/**
 * Per-call guards for sub-agent tool execution.
 *
 * Mirrors the parent loop's guard classes via {@link resolveSubAgentGuardBlocksExecution}
 * — no second guard plane.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import path from "node:path";
import { toolCallWritesFiles } from "../../tools/tool-effects.js";
import {
  buildSubAgentGuardEvidence,
  resolveSubAgentGuardBlocksExecution
} from "../harness-strictness.js";
import {
  boundaryRefusal,
  evaluateReadBoundary,
  evaluateWriteCallBoundary,
  externalReadPaths
} from "../policy/path-boundary-policy.js";
import { parseShellCommandFromToolCall } from "../orchestrator/verification-pre-guards.js";
import { parseToolPath } from "../orchestrator/tool-call-parsing.js";
import type { SlicePlanState } from "../slice-orchestrator.js";
import {
  resolveSkillToolRefusal,
  type SkillWorkspacePolicy
} from "../../skills/skill-workspace-policy.js";
import { skillWriteScopeRefusal } from "../orchestrator/skill-write-scope.js";
import { rendererOwnedWriteRefusalForCall } from "../renderer-owned-write-policy.js";
import { createOverExistingRefusal } from "../policy/pre-guard-policy.js";
import { toWorkspaceRelativePath } from "../../tools/workspace-path-resolve.js";
import type { SubAgentParentBrief, SubAgentParentHarness, SubAgentType } from "./types.js";
import {
  assessShellHighRiskAction,
  shellCallHeldBySandbox,
  shellSemanticOverlap
} from "../provenance/shell-high-risk-action.js";
import {
  assessWriteHighRiskAction,
  buildPersistentWriteOverlap,
  SHELL_UNTRUSTED_INSTRUCTION_BLOCK,
  writeUntrustedInstructionBlock
} from "../provenance/high-risk-action-guard.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import {
  assessEgressAction,
  assessFileEgress,
  buildEgressRefusal,
  FILE_EGRESS_REFUSAL
} from "../provenance/egress-destination-policy.js";
import { renderBlockedRefusal, type PolicyRefusal } from "../steering-render.js";
import { extractToolFieldSinkWrites } from "../provenance/persistent-instruction-sinks.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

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

export const PARENT_GUARD_FACTS_UNAVAILABLE_MESSAGE = renderBlockedRefusal({
  code: "write_scope_unknown",
  body:
    "The parent's write scope (skill/deliverable/single-file " +
    "scope, provenance) could not be established for this sub-agent, so file writes are refused. " +
    "Report what you found and what should be written back to the parent instead."
});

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
          ...(brief.provenance.shellGrantedHosts
            ? { shellGrantedHosts: brief.provenance.shellGrantedHosts }
            : {})
        }
      : {})
  };
}

function guardEvidence(ctx: SubAgentGuardContext): ReturnType<typeof buildSubAgentGuardEvidence> {
  return buildSubAgentGuardEvidence({
    greenfieldMode: ctx.harness.greenfieldMode,
    stackBootstrapped: ctx.harness.stackBootstrapped,
    scaffoldEstablished: ctx.harness.scaffoldEstablished,
    ...(ctx.harness.occupancy !== undefined ? { occupancy: ctx.harness.occupancy } : {})
  });
}

function shouldBlockGuard(guardId: string, ctx: SubAgentGuardContext): boolean {
  return resolveSubAgentGuardBlocksExecution(guardId, ctx.harness.servingClass, guardEvidence(ctx));
}

/** A block names the guard that refused (absent only for the fail-closed missing-facts refusal). */
export type SubAgentGuardResult =
  | { blocked: true; message: string; guardId?: string }
  | { blocked: false };

function refuse(guardId: string, refusal: PolicyRefusal): SubAgentGuardResult {
  return { blocked: true, message: renderBlockedRefusal(refusal), guardId };
}

const UNTRUSTED_ACTION_GUARD = "untrusted_content_in_high_risk_action";

/** A write (or persisted text) that reuses untrusted content: refused when no dialog can ask. */
async function refuseUntrustedWrite(
  toolCall: ProviderToolCall,
  ctx: SubAgentGuardContext,
  writesFiles: boolean
): Promise<SubAgentGuardResult | undefined> {
  const ledger = ctx.untrustedContentLedger;
  if (
    !ledger ||
    ctx.hasPermissionChannel ||
    !(writesFiles || extractToolFieldSinkWrites(toolCall).length > 0)
  ) {
    return undefined;
  }
  const semanticOverlapFor = await buildPersistentWriteOverlap(
    ctx.embeddingProvider ?? provenanceEmbeddingProvider(),
    ledger,
    toolCall,
    ctx.trustedMessages ?? []
  );
  const [blockedWrite] = assessWriteHighRiskAction({
    toolCall,
    trustedMessages: ctx.trustedMessages ?? [],
    ledger,
    ...(semanticOverlapFor ? { semanticOverlapFor } : {})
  }).filter((write) => write.assessment.shouldBlock);
  return blockedWrite
    ? refuse(UNTRUSTED_ACTION_GUARD, writeUntrustedInstructionBlock(blockedWrite.path))
    : undefined;
}

export async function applySubAgentPerCallGuard(
  toolCall: ProviderToolCall,
  ctx: SubAgentGuardContext
): Promise<SubAgentGuardResult> {
  const shellCommand = parseShellCommandFromToolCall(toolCall);
  const skillPolicy = ctx.skillWorkspacePolicy;
  const targetPath = parseToolPath(toolCall.function.arguments);
  // Per-call effects (TOOL_EFFECTS resolveCall): `web_fetch mode:"collect"`
  // writes, a plain fetch does not — the name alone cannot say which.
  const callWritesFiles = toolCallWritesFiles(toolCall.function.name, toolCall.function.arguments);

  const skillRefusal = resolveSkillToolRefusal(
    toolCall.function.name,
    skillPolicy,
    toolCall.function.arguments
  );
  if (skillRefusal && shouldBlockGuard(skillRefusal.guardId, ctx)) {
    return refuse(skillRefusal.guardId, skillRefusal.refusal);
  }

  if (shellCommand) {
    if (ctx.untrustedContentLedger && !ctx.hasPermissionChannel) {
      ctx.untrustedContentLedger.noteGrantedHosts(ctx.shellGrantedHosts ?? []);
      const networkContained = shellCallHeldBySandbox(toolCall, ctx.shellNetworkClosed === true);
      const semanticOverlap = await shellSemanticOverlap(
        ctx.embeddingProvider ?? provenanceEmbeddingProvider(),
        ctx.untrustedContentLedger,
        shellCommand,
        networkContained
      );
      const provenance = assessShellHighRiskAction({
        command: shellCommand,
        trustedMessages: ctx.trustedMessages ?? [],
        ledger: ctx.untrustedContentLedger,
        heldBySandbox: shellCallHeldBySandbox(toolCall, ctx.shellSandboxClosed === true),
        networkContained,
        ...(semanticOverlap !== undefined ? { semanticOverlap } : {})
      });
      if (provenance.shouldBlock) {
        return refuse(UNTRUSTED_ACTION_GUARD, SHELL_UNTRUSTED_INSTRUCTION_BLOCK);
      }
    }
  }

  // Egress after the instruction-replay check: the more specific refusal wins.
  if (ctx.untrustedContentLedger) {
    const egress = assessEgressAction({
      toolName: toolCall.function.name,
      argumentsJson: toolCall.function.arguments,
      trustedMessages: ctx.trustedMessages ?? [],
      ledger: ctx.untrustedContentLedger,
      workspaceRoot: ctx.workspaceRoot
    });
    // With a dialog the middleware asks for a destination the user could allow;
    // data-carrying URLs and channel-less runs are refused here.
    if (egress.shouldBlock && !(ctx.hasPermissionChannel && egress.askable)) {
      return refuse(UNTRUSTED_ACTION_GUARD, buildEgressRefusal(egress));
    }
    const uploads = assessFileEgress({
      toolName: toolCall.function.name,
      argumentsJson: toolCall.function.arguments,
      ledger: ctx.untrustedContentLedger
    });
    if (uploads.length > 0 && !ctx.hasPermissionChannel) {
      return refuse(UNTRUSTED_ACTION_GUARD, FILE_EGRESS_REFUSAL);
    }
  }

  if (ctx.guardFactsUnavailable && callWritesFiles) {
    return { blocked: true, message: PARENT_GUARD_FACTS_UNAVAILABLE_MESSAGE };
  }

  // Text a call persists for later chats (memory, instructions, skills) is checked
  // like a file write, whether or not the call names a path.
  const untrustedWrite = await refuseUntrustedWrite(
    toolCall,
    ctx,
    Boolean(targetPath && callWritesFiles)
  );
  if (untrustedWrite) return untrustedWrite;

  const writeBoundary = callWritesFiles
    ? evaluateWriteCallBoundary({
        toolName: toolCall.function.name,
        args: toolCall.function.arguments,
        workspaceRoot: ctx.workspaceRoot
      })
    : undefined;
  if (writeBoundary) {
    const boundary = writeBoundary;
    // A `deny` is ours; an `ask` is the middleware's dialog when one exists.
    const owned =
      boundary.decision === "deny" || (boundary.decision === "ask" && !ctx.hasPermissionChannel);
    if (shouldBlockGuard("path_boundary", ctx) && owned) {
      return refuse("path_boundary", boundaryRefusal(boundary));
    }
  }

  // A read outside the declared folders is the middleware's dialog when one
  // exists; without one it is refused (the parent can ask and run it itself).
  const readPaths = externalReadPaths(toolCall.function.name, toolCall.function.arguments);
  if (readPaths.length > 0 && !ctx.hasPermissionChannel && shouldBlockGuard("path_boundary", ctx)) {
    const boundary = evaluateReadBoundary({
      paths: readPaths,
      toolName: toolCall.function.name,
      workspaceRoot: ctx.workspaceRoot,
      ...(ctx.readRoots ? { allowedPathPrefixes: ctx.readRoots } : {})
    });
    if (boundary.decision !== "allow") {
      return refuse("path_boundary", boundaryRefusal(boundary));
    }
  }

  // A generic file write onto a spec-owned file, or an empty create over an
  // existing one, is refused as in the parent (both guards are universal).
  if (callWritesFiles) {
    const owned = rendererOwnedWriteRefusalForCall(toolCall, new Set());
    if (owned && shouldBlockGuard("renderer_owned_write", ctx)) {
      return refuse("renderer_owned_write", owned.refusal);
    }
    if (toolCall.function.name === "workspace_create" && targetPath) {
      const refusal = await createOverExistingRefusal({
        workspaceRoot: ctx.workspaceRoot,
        toolCall,
        relativePath: toWorkspaceRelativePath(targetPath, ctx.workspaceRoot)
      });
      if (refusal && shouldBlockGuard("workspace_create_existing", ctx)) {
        return refuse("workspace_create_existing", refusal);
      }
    }
  }

  // Skill scopes are write boundaries — reads (`read_skill_file`, workspace
  // reads of the package) are never refused here, same rule as the parent.
  if (callWritesFiles) {
    const refusal = skillWriteScopeRefusal(
      toolCall.function.name,
      toolCall.function.arguments,
      skillPolicy,
      (guardId) => shouldBlockGuard(guardId, ctx)
    );
    if (refusal) return refuse(refusal.guardId, refusal.refusal);
  }

  // Slice scope is steer-only (no write firewall) in the parent; a sub-agent has
  // no steer channel, so it must not turn the same signal into a hard block.

  return { blocked: false };
}
