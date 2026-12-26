import type { ModelRole } from "../../models/types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import {
  resolveModelRuntimeProfile,
  type ModelRuntimeProfile
} from "../../models/model-runtime-profile.js";
import {
  isPrecisionEditFailure,
  replaceLoopRecoveryHint
} from "../../tools/workspace-write/edit-guidance.js";
import {
  buildWarmSideCall,
  looksLikeInBandToolCall,
  type WarmTurnSurface
} from "../side-call/warm-side-call.js";
import type { ModelSelectionResult } from "../sub-agent.js";
import type { RunHandleState } from "./host-run-state.js";
import type { ToolSurfaceState } from "./host-tool-surface-state.js";
import { toolWritesFiles } from "../../tools/tool-effects.js";
import { NO_MUTATE_STALL_REMEDY_TEXT } from "../policy/recovery/recovery-mode.js";

export interface RunLoopRecoveryOptions {
  stuckOn: string;
  loopDescription?: string;
  activeRole: ModelRole;
  recentHistory: ProviderMessage[];
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  resolveEditFormat: (role: ModelRole) => Promise<ModelRuntimeProfile["preferredEditFormat"]>;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  /**
   * Surface of the live turn's request. When given — and the router resolves to
   * the same model — the diagnosis runs as an APPEND-TURN on the live
   * conversation instead of a side request with its own system prompt
   * (mechanism in `agent/side-call/warm-side-call.ts`).
   *
   * This analyst is the most perverse of the utility families: it fires exactly
   * when the agent is already struggling, and on a single-slot server its cold
   * prefill also evicts the main conversation — so the next turn is slow too.
   * Cold, it runs at `cache_n = 0`; as an append-turn it reuses the live
   * prefix.
   */
  warmSurface?: WarmTurnSurface | undefined;
  /**
   * User cancel. On a single-slot server an unaborted diagnosis stream holds
   * the slot, so cancel would otherwise wait for the whole side generation.
   */
  abortSignal?: AbortSignal | undefined;
}

/** True when the stuck pattern is observe/verify-only (no workspace file writes). */
export function isNoMutateStuckPattern(stuckOn: string): boolean {
  const names = stuckOn
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) return false;
  return names.every((name) => !toolWritesFiles(name));
}

/**
 * The history shows the agent working with a skill package. The router is a
 * free model call and names tools from its own knowledge; for a package file it
 * would prescribe a re-typed `workspace_create`, the path `to` exists to avoid.
 */
function touchedSkillPackage(history: readonly ProviderMessage[]): boolean {
  return history.some((message) =>
    message.tool_calls?.some((call) => call.function.name === "read_skill_file")
  );
}

const SKILL_PACKAGE_COPY_HINT =
  "The skill package is read-only. A package file or folder reaches the workspace only through `read_skill_file` with `path` and `to` (byte for byte, any size) — never cp, a script or a re-typed create. Edit the copy afterwards.";

/** Run a single router inference call to diagnose a stuck agent loop. */
export async function runLoopRecovery(options: RunLoopRecoveryOptions): Promise<string> {
  const {
    stuckOn,
    loopDescription,
    activeRole,
    recentHistory,
    modelForRole,
    resolveEditFormat,
    gateway
  } = options;

  const isReplaceFail = isPrecisionEditFailure(stuckOn);
  const noMutateStall = isNoMutateStuckPattern(stuckOn);
  const editFormat = await resolveEditFormat(activeRole);
  const RECOVERY_SYSTEM = [
    "You are a senior engineering lead reviewing an AI coding agent that got stuck in a loop.",
    "Analyze the conversation history and answer concisely (≤200 words):",
    "1. What was the agent trying to accomplish?",
    `2. Why did it keep repeating this loop (${stuckOn})?`,
    "3. What should it do NEXT — name the exact tool(s) and a concrete different approach.",
    loopDescription ? `Loop signal: ${loopDescription}` : "",
    isReplaceFail ? replaceLoopRecoveryHint(editFormat) : "",
    touchedSkillPackage(recentHistory) ? SKILL_PACKAGE_COPY_HINT : "",
    noMutateStall
      ? "CRITICAL: this is a no-mutate stall. Do NOT prescribe another read, find, grep, or typecheck. Prescribe an edit tool or a final Done answer."
      : "",
    "Do NOT repeat the failed approach. Be specific and direct."
  ]
    .filter(Boolean)
    .join(" ");

  const question = `The agent triggered loop recovery for "${stuckOn}". ${loopDescription ?? "Diagnose the root cause and prescribe the next action."}`;

  try {
    // The analyst runs on the live model: it is an append-turn on the warm
    // prefix, and one model per warm prefix is the KV rule.
    const analystModel = await modelForRole(activeRole);
    // The whole analyst brief travels in the last message: at the end of the
    // prompt its size is cache-neutral, while a second system prompt at
    // position 0 breaks the prefix outright.
    const { request } = buildWarmSideCall({
      brief: `${RECOVERY_SYSTEM}\n\n${question}`,
      ...(options.warmSurface ? { surface: options.warmSurface } : {}),
      isolated: {
        modelId: analystModel.modelId,
        enableThinking: true,
        messages: [
          { role: "system", content: RECOVERY_SYSTEM },
          ...recentHistory,
          { role: "user", content: question }
        ]
      }
    });
    const stream = gateway.streamChatCompletion(request, undefined, options.abortSignal);

    let text = "";
    for await (const chunk of stream) {
      if (options.abortSignal?.aborted) break;
      const content = chunk.choices[0]?.delta?.content;
      if (content) text += content;
      if (chunk.choices[0]?.finish_reason) break;
    }
    const diagnosis = text.trim();
    // The warm form re-serves the live tool block, and `tool_choice: "none"`
    // only stops the native path. A tool-call blob is not a diagnosis — quoting
    // it back at the model as guidance would deepen the loop it is stuck in.
    if (!diagnosis || looksLikeInBandToolCall(diagnosis)) {
      return noMutateStall
        ? NO_MUTATE_STALL_REMEDY_TEXT
        : "Router provided no diagnosis. Do not re-read. Edit a known defect or emit the final answer.";
    }
    return noMutateStall ? `${diagnosis}\n\n${NO_MUTATE_STALL_REMEDY_TEXT}` : diagnosis;
  } catch (error) {
    console.warn("[loop_recovery] Router diagnosis failed; using deterministic fallback.", error);
    return noMutateStall
      ? NO_MUTATE_STALL_REMEDY_TEXT
      : `Loop recovery call failed. Do not retry ${stuckOn} with the same arguments. Edit a known path or give the final answer — do not re-read to stall.`;
  }
}

export interface InvokeOrchestratorLoopRecoveryHost {
  readonly history: { getHistory(): ProviderMessage[] };
  readonly toolSurface: Pick<ToolSurfaceState, "lastLiveTurnSurface">;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  modelProfileCache: Map<string, ModelRuntimeProfile>;
  gatewayForRole: ((role: ModelRole) => ProviderGateway | OpenAICompatibleGateway) | undefined;
  readonly gateway: ProviderGateway | OpenAICompatibleGateway;
  /** The live run's controller — its signal cancels the diagnosis stream. */
  readonly run: Pick<RunHandleState, "abortController">;
}

/** Orchestrator host wrapper around {@link runLoopRecovery}. */
export async function invokeOrchestratorLoopRecovery(
  host: InvokeOrchestratorLoopRecoveryHost,
  stuckOn: string,
  loopDescription: string | undefined,
  activeRole: ModelRole
): Promise<string> {
  return runLoopRecovery({
    stuckOn,
    ...(loopDescription ? { loopDescription } : {}),
    activeRole,
    recentHistory: host.history.getHistory().slice(-12),
    // Append-turn on the request this turn actually sent — the recorded
    // surface carries the live tool block and template kwargs, so no caller
    // has to thread them down. See `agent/side-call/warm-side-call.ts`.
    ...(host.toolSurface.lastLiveTurnSurface
      ? { warmSurface: host.toolSurface.lastLiveTurnSurface }
      : {}),
    modelForRole: (role) => host.modelForRole(role),
    resolveEditFormat: (role) =>
      resolveEditFormatForRole(role, (r) => host.modelForRole(r), host.modelProfileCache),
    gateway: host.gatewayForRole?.(activeRole) ?? host.gateway,
    abortSignal: host.run.abortController?.signal
  });
}

/** Resolve edit format for a role using an optional profile cache. */
export async function resolveEditFormatForRole(
  role: ModelRole,
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>,
  profileCache: Map<string, ModelRuntimeProfile>
): Promise<ModelRuntimeProfile["preferredEditFormat"]> {
  const activeModel = (await modelForRole(role)).modelId;
  return (
    profileCache.get(activeModel)?.preferredEditFormat ??
    resolveModelRuntimeProfile(activeModel).preferredEditFormat
  );
}
