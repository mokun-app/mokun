import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { buildCreateOnExistingRecoveryMode } from "../turn/write/create-on-existing-policy.js";
import type { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { type PolicyGuardSink, applyPolicyGuard } from "../policy/pre-guard-policy.js";
import type { ToolGuardSink } from "./tool-call/tool-call-pre-guards-types.js";
import type { PolicyRefusal } from "../policy/steering-render.js";
import { createOverExistingRefusal } from "../turn/write/create-on-existing-guard.js";

export async function applyCreateExistingGuard(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  relativePath: string;
  sink: PolicyGuardSink & Partial<Pick<ToolGuardSink, "addStructuredControl">>;
  policyEngine: HarnessPolicyEngine;
  newContentChars?: number;
  /** The per-call guard list already judged the call; absent, it is judged here. */
  refusal?: PolicyRefusal;
}): Promise<boolean> {
  const refusal = input.refusal ?? (await createOverExistingRefusal(input));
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
