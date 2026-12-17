import { stat } from "node:fs/promises";
import path from "node:path";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { isBootstrapStubFile } from "../../tools/stack-bootstrap/scaffold-fingerprint.js";
import type { DisplayPhrase } from "../presentation/types.js";
import type { HarnessMessageChannel } from "../orchestrator/harness-message-channel.js";
import {
  buildCreateOnExistingRecoveryMode,
  buildCreateTargetExistsRefusal,
  resolveCreateOnExistingDisposition
} from "../orchestrator/create-on-existing-policy.js";
import type { RecoveryModeState } from "../orchestrator/recovery-mode.js";
import { renderSteerNote } from "../orchestrator/recovery-mode.js";
import type { HarnessPolicyEngine, GuardEvaluationContext } from "./policy-engine.js";
import { resolveEffectiveGuardTier, type GuardEvidenceContext } from "../harness-strictness.js";
import { getGuardDefinition } from "./guard-registry.js";
import type { GuardDecision, GuardRemedy, GuardTier, GuardVerdict } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { renderBlockedRefusal, type PolicyRefusal } from "../steering-render.js";

export interface PolicyGuardSink {
  addToolMessage(toolCallId: string, content: string): void;
  addSystemMessage(content: string, channel: HarnessMessageChannel): void;
  emitToolCall(toolCall: ProviderToolCall): void;
  emitToolResult(toolCall: ProviderToolCall, output: string): void;
  recordGuardBlock?(toolCall: ProviderToolCall, reason: string, guardId?: string): void;
  recordGuardDecision?(toolCall: ProviderToolCall, decision: GuardDecision): void;
  addSteerNote?(toolCallId: string, note: string): void;
  /** An expand-only line for the call's tool card (display only, never model history). */
  addDisplayNote?(toolCallId: string, note: DisplayPhrase): void;
  addStructuredControl?(
    key: string,
    state: import("../orchestrator/phases/types.js").RunControlState,
    options?: import("../orchestrator/run-controls.js").RunControlOptions
  ): void;
}

export interface GuardMeta {
  guardId: string;
  subject: string;
  remedy?: GuardRemedy | undefined;
  evidenceKey?: string | undefined;
  strictnessOverride?: import("./types.js").StrictnessClass | undefined;
  /** Detector-owned evidence, merged into the central guard context. */
  evidence?: GuardEvidenceContext | undefined;
  /** When the caller already has a RecoveryMode, steer projects it — not the block string. */
  mode?: RecoveryModeState | undefined;
}

/**
 * Policy mode × verdict application.
 *
 * | Guard/effect | enforce | observe | off |
 * | Universal deny (path/sandbox/secret) | block | block + record | block |
 * | Permission / await_authorization | defer | defer + record | defer |
 * | recoverable_block | block | record; allow | no intervention |
 * | steer | emit; allow | record; allow | no intervention |
 *
 * `await_authorization` is never treated as allow.
 */
export type GuardPolicyAction = "allow" | "block" | "steer" | "await_authorization";

function isUniversalSafetyGuard(guardId: string): boolean {
  const definition = getGuardDefinition(guardId);
  // Universal guards are security controls even when their configured tier is
  // recoverable. They must fail closed when no engine is installed; otherwise a
  // sticky recoverable security guard can become an accidental allow path.
  return definition.strictnessClass === "universal";
}

export function resolveGuardPolicyAction(input: {
  verdict: GuardVerdict | null;
  guardId: string;
}): GuardPolicyAction {
  const definition = getGuardDefinition(input.guardId);
  const safety = isUniversalSafetyGuard(input.guardId);
  const verdict = input.verdict;

  if (!verdict) {
    if (safety && definition.tier === "deny") return "block";
    if (safety && definition.tier === "await_authorization") return "await_authorization";
    if (safety) return "block";
    return "allow";
  }
  if (verdict.kind === "pass") return "allow";
  if (verdict.kind === "await_authorization") return "await_authorization";
  if (verdict.kind === "deny") return "block";
  if (safety) return "block";
  if (verdict.kind === "steer") return "steer";
  return "block";
}

/**
 * The action a guard WOULD take for a batch-level steer that intercepts no
 * single call (floor-discovery / explore-exhaustion RecoveryMode arming).
 *
 * Side-effect free: no steer counting, no trace, no tool message — it only asks
 * the same registry + strictness question `applyPolicyGuard` answers, so a
 * RecoveryMode is armed only when the verdict acts (hosted `off` or a missing
 * engine answer `allow`).
 */
export function previewGuardPolicyAction(input: {
  guardId: string;
  policyEngine?: HarnessPolicyEngine;
  context?: GuardEvaluationContext;
}): GuardPolicyAction {
  if (!input.policyEngine) {
    return resolveGuardPolicyAction({
      verdict: null,
      guardId: input.guardId
    });
  }
  const tier = resolveEffectiveGuardTier({
    definition: getGuardDefinition(input.guardId),
    servingClass: input.context?.servingClass ?? "local_fragile",
    ...(input.context?.evidence ? { evidence: input.context.evidence } : {})
  });
  return resolveGuardPolicyAction({
    verdict: tier === null ? { kind: "pass" } : verdictShapeForTier(tier),
    guardId: input.guardId
  });
}

function verdictShapeForTier(tier: GuardTier): GuardVerdict {
  switch (tier) {
    case "deny":
      return { kind: "deny", reason: "" };
    case "await_authorization":
      return { kind: "await_authorization", request: { reason: "" } };
    case "steer":
      return { kind: "steer", note: "" };
    case "recoverable_block":
      return {
        kind: "recoverable_block",
        reason: "",
        remedy: { description: "", verifiable: () => true }
      };
  }
}

export function applyPolicyGuard(input: {
  sink: PolicyGuardSink;
  toolCall: ProviderToolCall;
  refusal: PolicyRefusal;
  policyEngine?: HarnessPolicyEngine;
  meta: GuardMeta;
  context?: GuardEvaluationContext;
  /** When present, the steer note is a projection of this mode — never `message`. */
  mode?: RecoveryModeState;
  onAction?: (action: GuardPolicyAction) => void;
}): boolean {
  const { sink, toolCall, refusal, policyEngine } = input;
  let verdict: GuardVerdict | null = null;
  if (policyEngine) {
    const meta = input.meta;
    const decision = policyEngine.evaluate({
      guardId: meta.guardId,
      subject: meta.subject,
      refusal,
      ...(meta.remedy ? { remedy: meta.remedy } : {}),
      ...(meta.evidenceKey ? { evidenceKey: meta.evidenceKey } : {}),
      ...(meta.strictnessOverride ? { strictnessOverride: meta.strictnessOverride } : {}),
      ...(input.context || meta.evidence
        ? {
            context: {
              ...(input.context ?? {}),
              ...(meta.evidence
                ? {
                    evidence: {
                      ...(input.context?.evidence ?? {}),
                      ...meta.evidence
                    }
                  }
                : {})
            }
          }
        : {})
    });
    sink.recordGuardDecision?.(toolCall, decision);
    verdict = decision.verdict;
  }
  const action = resolveGuardPolicyAction({
    verdict,
    guardId: input.meta.guardId
  });
  input.onAction?.(action);
  if (action === "steer") {
    const mode = input.mode ?? input.meta.mode;
    const steerNote = renderSteerNote({
      toolName: toolCall.function.name,
      ...(refusal.steer ? { steer: refusal.steer } : {}),
      ...(mode ? { mode } : {}),
      ...(input.meta.remedy?.description
        ? { remedyDescription: input.meta.remedy.description }
        : {})
    });
    sink.addSteerNote?.(toolCall.id, steerNote);
    return false;
  }
  if (action === "allow") return false;
  const message = renderBlockedRefusal(refusal);
  sink.recordGuardBlock?.(toolCall, message, input.meta.guardId);
  sink.emitToolCall(toolCall);
  sink.emitToolResult(toolCall, message);
  sink.addToolMessage(toolCall.id, message);
  return true;
}

/**
 * The refusal for an empty `workspace_create` over an existing non-stub file,
 * or undefined when the call may run (new file, stub, or non-empty payload).
 */
export async function createOverExistingRefusal(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  relativePath: string;
  /** Create payload size; parsed from the call when absent. */
  newContentChars?: number;
}): Promise<PolicyRefusal | undefined> {
  const existing = await statExistingFile(input.workspaceRoot, input.relativePath);
  if (!existing) return undefined;

  // An empty file holds nothing to wipe; otherwise only the bootstrap fingerprint is disposable.
  const isStub =
    existing.size === 0 || (await isBootstrapStubFile(input.workspaceRoot, input.relativePath));

  const newContentChars =
    typeof input.newContentChars === "number"
      ? input.newContentChars
      : parseCreateContentChars(input.toolCall.function.arguments);

  const disposition = resolveCreateOnExistingDisposition({
    newContentChars,
    isStubOrPlaceholder: isStub
  });

  // Host-upgrade: let workspace_create overwrite (create() already O_TRUNC).
  return disposition.action === "host_upgrade"
    ? undefined
    : buildCreateTargetExistsRefusal(input.relativePath);
}

export async function applyCreateExistingGuard(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  relativePath: string;
  sink: PolicyGuardSink;
  policyEngine: HarnessPolicyEngine;
  newContentChars?: number;
}): Promise<boolean> {
  const refusal = await createOverExistingRefusal(input);
  if (!refusal) return false;
  const mode = buildCreateOnExistingRecoveryMode(input.relativePath);
  const meta = {
    guardId: "workspace_create_existing",
    subject: input.relativePath,
    remedy: {
      description: "edit the existing file with workspace_replace after reading it",
      verifiable: () => true
    }
  };
  // Block trace and steer note are both projections of `mode`.
  const blocked = applyPolicyGuard({
    ...input,
    refusal,
    meta,
    mode
  });
  if (blocked) {
    input.sink.addStructuredControl?.("create-on-existing", { kind: "recovery-mode", mode });
  }
  return blocked;
}

function parseCreateContentChars(argumentsJson: string): number {
  try {
    const args = JSON.parse(argumentsJson) as { content?: unknown };
    return typeof args.content === "string" ? args.content.length : 0;
  } catch (error) {
    noteSuppressedError("pre-guard-policy.parseCreateContentChars", error, "probe");
    return 0;
  }
}

async function statExistingFile(
  workspaceRoot: string,
  relativePath: string
): Promise<{ size: number } | null> {
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(root, relativePath);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null;
  try {
    const st = await stat(target);
    return st.isFile() ? { size: st.size } : null;
  } catch (error) {
    noteSuppressedError("pre-guard-policy.statExistingFile", error, "probe");
    return null;
  }
}
