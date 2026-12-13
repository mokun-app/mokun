import { applyRendererOwnedWritePreGuard } from "../renderer-owned-write-policy.js";
import { applyPolicyGuard, previewGuardPolicyAction } from "../policy/pre-guard-policy.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import type { GuardEvaluationContext } from "../policy/policy-engine.js";
import { buildGuardEvidenceContext } from "../harness-strictness.js";
import { verifyThrashPreGuardStep } from "./verify-thrash-pre-guard.js";
import { verifyRepeatPreGuardStep } from "./verify-repeat-pre-guard.js";
import { perCallPipelineStep } from "./tool-call-per-call-guards.js";
import { modifiedReadLoopStep } from "./tool-call-pre-guards-read-loops.js";
import { tabularReadRedirectStep } from "./tool-call-pre-guards-tabular-read.js";
import { exploreBudgetStep } from "./tool-call-pre-guards-explore-budget.js";
import type {
  FilterRegularToolCallsOptions,
  GuardExecutionState,
  PreGuardStep
} from "./tool-call-pre-guards-types.js";
import { preToolUseBlockBody } from "../../hooks/project-hooks.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export type {
  FilterRegularToolCallsOptions,
  GuardExecutionState,
  ToolGuardSink
} from "./tool-call-pre-guards-types.js";

export interface FilterRegularToolCallsResult {
  regularCalls: ProviderToolCall[];
  shouldContinueLoop: boolean;
}

const recordWorkspaceReadPathsStep: PreGuardStep = (state) => {
  const { loopCtx } = state.options;
  for (const tc of state.regularCalls) {
    if (tc.function.name !== "workspace_read" && tc.function.name !== "run_analysis") continue;
    // Lenient parse: unparseable args yield `{}` and record nothing.
    const args = parseNormalizedToolArguments(tc.function.arguments);
    const listed: unknown[] = Array.isArray(args.paths) ? (args.paths as unknown[]) : [];
    const candidates: unknown[] = [args.path, args.file, ...listed];
    for (const p of candidates) {
      if (typeof p === "string" && p.trim()) loopCtx.filesReadThisSession.add(p.trim());
    }
  }
};

/**
 * Content writes by generic file tools onto renderer-owned files (Office
 * files, whiteboard specs). Implementation lives in
 * renderer-owned-write-policy.ts.
 */
const rendererOwnedWriteStep: PreGuardStep = (state) => {
  const result = applyRendererOwnedWritePreGuard({
    offeredToolNames: state.options.registryToolNames,
    regularCalls: state.regularCalls,
    guard: state.guard
  });
  state.regularCalls = result.regularCalls;
};

/**
 * The ordered guard sequence (the "engine + entries" shape): each
 * entry is one named guard step; adding a guard means adding a step here and
 * a tier in `policy/guard-registry.ts` — never new inline control flow.
 *
 * **Order encodes precedence: the most specific diagnosis owns the call.** The
 * read-loop guards name a concrete path and a concrete remedy ("you already
 * re-read `src/a.ts` after editing it — repair it"), while the discovery budget
 * speaks about strategy in general ("use a high-rung locate tool"). Running the
 * broad step first would let it empty the batch on turn 3 of a repeated `ls`,
 * so the specific guard never gets to speak and the model is told to go locate
 * something when its actual problem is re-reading a file it just wrote.
 * Since a step that rejects a batch stops the sequence, general-before-specific
 * silently suppresses every narrower guard behind it.
 *
 * `recordWorkspaceReadPathsStep` runs last so only survivors widen
 * `filesReadThisSession`.
 */
/**
 * User PreToolUse hooks own the first decision: a block is the user's own
 * rule (deny tier), and a rewritten input (`updatedInput`) must pass every
 * guard below exactly like a model-authored call.
 */
const preToolUseHookStep: PreGuardStep = async (state) => {
  const hook = state.options.preToolUseHook;
  if (!hook) return;
  const next: ProviderToolCall[] = [];
  for (const tc of state.regularCalls) {
    const outcome = await hook(tc);
    if (outcome.blocked) {
      state.guard(
        tc,
        { code: "pre_tool_use_hook", body: preToolUseBlockBody(tc.function.name, outcome.blocked) },
        {
          guardId: "pre_tool_use_hook",
          subject: tc.function.name
        }
      );
      continue;
    }
    next.push(outcome.call);
  }
  state.regularCalls = next;
};

const PRE_GUARD_SEQUENCE: readonly PreGuardStep[] = [
  preToolUseHookStep,
  // Attachment routing must own the first decision: generic ls-loop policy
  // otherwise charges/admitted discovery before the tabular airlock sees it.
  tabularReadRedirectStep,
  modifiedReadLoopStep,
  exploreBudgetStep,
  verifyThrashPreGuardStep,
  verifyRepeatPreGuardStep,
  rendererOwnedWriteStep,
  perCallPipelineStep,
  recordWorkspaceReadPathsStep
];

/**
 * The spine every step runs inside. It owns the three rules a step must never
 * re-implement:
 *
 * 1. **A blocked call cannot also run.** `guard` returning true wrote the call's
 *    `tool` message; the spine drops every blocked id after each step. A step
 *    that ignored the boolean (say, recording "steer" per call and discarding
 *    the verdict, then escalating to a block) would produce two tool messages
 *    for one `tool_call_id`; the spine makes that structurally impossible.
 * 2. **An emptied batch fails the turn once.** Steps only filter; the spine
 *    stops the sequence and records the failed turn exactly one time.
 * 3. **Counters reflect survivors.** Steps charge budgets for the batch they
 *    see and register a settlement; the spine settles with the calls that will
 *    actually execute. A batch rejected by a later guard never ran, so it must
 *    not have moved the budget it was measured against — and a partially
 *    rejected batch counts only its survivors (a blocked `workspace_create`
 *    beside a read is not "acting", and a dropped re-read is not a re-read).
 * 4. **Steering reflects survivors.** Steer-only steps stage their arming,
 *    controls and advisories with `commit`; the spine runs them after the
 *    settlements and only for a batch that executes. A rejected batch has zero
 *    steering side effects — no `explore_exhausted` arming or control for a
 *    batch whose counter is then rolled back.
 */
export async function runPreGuardSequence(
  state: GuardExecutionState & { readonly blockedIds: ReadonlySet<string> },
  settlements: Array<(survivors: readonly ProviderToolCall[]) => void>,
  steps: readonly PreGuardStep[] = PRE_GUARD_SEQUENCE,
  commits: Array<(survivors: readonly ProviderToolCall[]) => void> = []
): Promise<FilterRegularToolCallsResult> {
  const { spawnCallCount, sink } = state.options;
  let rejected = false;
  for (const step of steps) {
    await step(state);
    if (state.blockedIds.size > 0) {
      state.regularCalls = state.regularCalls.filter((tc) => !state.blockedIds.has(tc.id));
    }
    if (state.regularCalls.length === 0) {
      rejected = spawnCallCount === 0;
      break;
    }
  }
  const survivors = rejected ? [] : state.regularCalls;
  for (const settle of settlements) settle(survivors);
  if (!rejected) {
    for (const commit of commits) commit(survivors);
  }
  if (rejected) sink.recordTurnFailed();
  return { regularCalls: state.regularCalls, shouldContinueLoop: rejected };
}

/** Apply router/read/slice/append/rewrite guards before executing regular tool calls. */
export async function filterRegularToolCalls(
  options: FilterRegularToolCallsOptions,
  steps: readonly PreGuardStep[] = PRE_GUARD_SEQUENCE
): Promise<FilterRegularToolCallsResult> {
  // Without a shared engine the registry is still consulted — otherwise
  // demoted steer guards silently hard-block (governor collision class).
  const policyEngine = options.policyEngine ?? new HarnessPolicyEngine();
  const guardContext: GuardEvaluationContext = {
    servingClass: options.loopCtx.taskHarness.servingClass,
    evidence: buildGuardEvidenceContext({
      greenfieldMode: options.loopCtx.scaffold.greenfieldMode,
      stackBootstrapped: options.loopCtx.scaffold.stackBootstrapped,
      scaffoldEstablished: options.loopCtx.scaffold.scaffoldEstablished,
      occupancy: options.loopCtx.taskHarness.occupancy
    })
  };
  const blockedIds = new Set<string>();
  const settlements: Array<(survivors: readonly ProviderToolCall[]) => void> = [];
  const commits: Array<(survivors: readonly ProviderToolCall[]) => void> = [];
  const state: GuardExecutionState & { readonly blockedIds: ReadonlySet<string> } = {
    options,
    regularCalls: options.regularCalls,
    blockedIds,
    guard: (toolCall, refusal, meta) => {
      const blocked = applyPolicyGuard({
        sink: options.sink,
        toolCall,
        refusal,
        policyEngine,
        meta,
        context: guardContext,
        onAction: (action) => {
          state.lastGuardAction = action;
        }
      });
      if (blocked) blockedIds.add(toolCall.id);
      return blocked;
    },
    lastGuardAction: "allow",
    previewAction: (guardId) =>
      previewGuardPolicyAction({
        guardId,
        policyEngine,
        context: guardContext
      }),
    onSettle: (settle) => {
      settlements.push(settle);
    },
    commit: (effect) => {
      commits.push(effect);
    }
  };
  const result = await runPreGuardSequence(state, settlements, steps, commits);
  const survivors = new Set(result.regularCalls.map((call) => call.id));
  for (const call of options.regularCalls) {
    if (!survivors.has(call.id)) options.releasePreToolUse?.(call.id);
  }
  return result;
}
