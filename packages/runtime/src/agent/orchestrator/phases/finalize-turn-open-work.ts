/**
 * The structural-yield gate of the completion gates: open work todos and
 * unfinished slices get one reminder, then the answer is delivered with the
 * residual list. The final verification tier accepts its unchecked parts the
 * same way (`acceptOpenWork`).
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { presentChangedFiles } from "../../harness-auto-verify.js";
import { listOpenTodos } from "../../todo-completion-gate.js";
import { isVerifyKind } from "../../../tools/todo.js";
import { classifyStructuralPlanOpenWork } from "../../plan-completion.js";
import { hasFreshUnrunTestsOnly } from "../../evidence/verification-freshness.js";
import { canAdvanceSlice, getActiveSlice } from "../../workplan/slice-orchestrator.js";
import { unverifiedSteps } from "../../workplan/tool.js";
import {
  decideOpenWorkYield,
  type OpenWorkAcceptCause,
  formatOpenWorkAcceptedNote,
  fingerprintOpenWork,
  unverifiedOpenWorkItem
} from "../../done-arbitration.js";
import { buildOpenWorkRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl } from "../run-controls.js";
import type { RecoveryEvent } from "../../turn/run/recovery-engine.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import { completeTurn, retryAfterRecovery } from "./complete-turn.js";
import {
  noFinalVerificationOptOut,
  requiresFinalVerificationTier,
  verificationOptOut
} from "./completion-verification.js";
import type { CompletionGateOptions } from "./finalize-turn-qa-gate.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

/**
 * Code mode: text-only Done gets one reminder while structured obligations
 * remain (open work todos for the active epoch, or unfinished slice/plan work),
 * then the answer is delivered with the residual list.
 * Peers (Claude Code / Codex / OpenCode) end on "no tool calls"; Mokun adds
 * this plan/todo state gate so a partial-slice summary cannot end the run.
 * Human yield uses `request_user_input` (tool), not prose.
 */
export function shouldEnforceStructuralYieldGate(
  host: Pick<OrchestratorHost, "responseMode">,
  loopCtx: TurnContext["loopCtx"]
): boolean {
  return host.responseMode === "code" && loopCtx.shouldEnforceFinalQaGate();
}

type OpenWorkItem = {
  status: string;
  content: string;
  kind?: import("../../../tools/todo.js").TodoKind;
  missingChecks?: string[];
};

/**
 * Slices left behind while their tests could not run: named as unverified in
 * the delivered note, never a reason for another turn. `settledLast`: the last
 * slice is one of them and the tree is still the one that run saw, so it is not
 * also unfinished work.
 */
export async function unverifiedSliceWork(
  workspaceRoot: string,
  loopCtx: TurnContext["loopCtx"],
  changedFiles: string[]
): Promise<{ items: OpenWorkItem[]; settledLast: boolean }> {
  const state = loopCtx.plan.slicePlanState;
  if (!state) return { items: [], settledLast: false };
  const steps = await unverifiedSteps(loopCtx.workplanScope);
  const active = getActiveSlice(state);
  const settledLast =
    !canAdvanceSlice(state) &&
    steps.some((step) => step.id === active?.id) &&
    (await hasFreshUnrunTestsOnly({
      ledger: loopCtx.evidenceLedger,
      workspaceRoot,
      checkId: "workspace_verify_project",
      subjects: changedFiles
    }));
  return {
    items: steps.map((step) =>
      unverifiedOpenWorkItem("workspace_verify_project", `Slice: ${step.title}`)
    ),
    settledLast
  };
}

async function collectStructuralOpenWork(
  host: Pick<OrchestratorHost, "registry" | "workspaceRoot"> &
    OwnerCallbacksHost<"getActiveTodoObligationEpochId" | "getTodos">,
  loopCtx: TurnContext["loopCtx"],
  evidenceMayArrive: boolean
): Promise<{
  items: OpenWorkItem[];
  unverified: OpenWorkItem[];
  reconciliationAvailable: boolean;
  evidencePending: boolean;
}> {
  const epochId = host.owner.getActiveTodoObligationEpochId?.() ?? null;
  const todos = listOpenTodos(host.owner.getTodos?.(), "work", epochId);
  const verifyTodos = listOpenTodos(host.owner.getTodos?.(), "verify", epochId);
  const changedFiles = presentChangedFiles(host.workspaceRoot, [
    ...loopCtx.files.filesModifiedThisSession.keys()
  ]);
  const registryToolNames = host.registry.all().map((tool) => tool.name);

  let planItems: Awaited<ReturnType<typeof classifyStructuralPlanOpenWork>>["openWork"] = [];
  let planReconciliationAvailable = false;
  let evidencePending = false;
  let unverified: OpenWorkItem[] = [];
  if (loopCtx.evidenceLedger && loopCtx.plan.slicePlanState) {
    const classification = await classifyStructuralPlanOpenWork({
      workspaceRoot: host.workspaceRoot,
      changedFiles,
      evidenceLedger: loopCtx.evidenceLedger,
      slicePlanState: loopCtx.plan.slicePlanState,
      registryToolNames,
      evidenceMayArrive,
      ...(loopCtx.requirementStore ? { requirementStore: loopCtx.requirementStore } : {})
    });
    const marked = await unverifiedSliceWork(host.workspaceRoot, loopCtx, changedFiles);
    unverified = marked.items;
    planItems = marked.settledLast ? [] : classification.openWork;
    planReconciliationAvailable = classification.reconciliationAvailable;
    evidencePending = classification.evidencePending === true;
  }

  const seen = new Set<string>();
  const merged: OpenWorkItem[] = [];
  for (const item of [...todos, ...verifyTodos, ...planItems]) {
    const key = item.content.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push({
      status: item.status,
      content: item.content,
      ...("kind" in item && item.kind ? { kind: item.kind } : {}),
      ...("missingChecks" in item && item.missingChecks
        ? { missingChecks: item.missingChecks }
        : {})
    });
  }
  return {
    items: merged,
    unverified,
    reconciliationAvailable:
      planReconciliationAvailable &&
      todos.length === 0 &&
      verifyTodos.length === 0 &&
      merged.length > 0,
    evidencePending
  };
}

/** Successful ask-mode completion may carry a structured residual-work note. */
export function composeAnswerWithNote(assistantText: string, note: string): string {
  const answer = assistantText.trim();
  if (!answer) return note;
  return `${answer}\n\n---\n\n${note}`;
}

type StructuralOpenWork = Awaited<ReturnType<typeof collectStructuralOpenWork>>;

type StructuralYieldResult =
  | TurnOutcome
  | { kind: "yield_passed"; acceptedNote: string | undefined; evidencePending: boolean };

function yieldPassed(acceptedNote?: string, evidencePending = false): StructuralYieldResult {
  return { kind: "yield_passed", acceptedNote, evidencePending };
}

/**
 * Open todos / unfinished slices: one reminder, then the answer is delivered with the residual list.
 * A steer that authorized Done delivers it at once.
 * `evidenceMayArrive`: the final verification tier runs after this gate, so a
 * last slice that only lacks its check evidence passes with `evidencePending`
 * and the caller asks again once the tier has run.
 */
export async function runStructuralYieldGate(
  options: CompletionGateOptions,
  evidenceMayArrive: boolean
): Promise<StructuralYieldResult> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  const enforced =
    shouldEnforceStructuralYieldGate(host, loopCtx) && !loopCtx.steering.openWorkAccepted;
  if (!enforced) return yieldPassed();
  host.transitionTurn("verifying", "qa_gate");
  const structuralOpenWork = await collectStructuralOpenWork(host, loopCtx, evidenceMayArrive);
  const openWork = structuralOpenWork.items;
  const { unverified, evidencePending } = structuralOpenWork;
  // With nothing left to do, the unverified slices are only reported: once, and
  // after the final tier where that may still add to them.
  const listed = [...openWork, ...unverified];
  if (listed.length === 0 || (openWork.length === 0 && evidencePending)) {
    return yieldPassed(undefined, evidencePending);
  }
  // The user already got this exact residual list with an earlier answer and
  // wrote again: a multi-request job (checkpoints, a soak) answers each request
  // while its plan stays open. Repeating the reminder and the list on every
  // request adds a model call and nothing the user does not know.
  if (host.history.hasSystemNotice(formatOpenWorkAcceptedNote(listed))) return yieldPassed();
  if (openWork.length === 0) return acceptOpenWork(options, listed, "accept_budget_spent");
  const steer = decideOpenWorkYield({
    actClass: loopCtx.taskHarness.actClass,
    mode: loopCtx.activeRecoveryMode
  });
  if (steer === "accept_steer") return acceptOpenWork(options, listed, steer);
  const openContents = openWork.map((todo) => todo.content);
  const openWorkRecovery = host.recordOutcomeAwareQaNudge({
    subject: "open_work",
    cause: openContents.join("; "),
    fingerprint: fingerprintOpenWork(openContents),
    loopCtx,
    stalledLimit: RECOVERY_BUDGETS.qaGate.openWorkStalledLimit
  });
  if (!openWorkRecovery.allowed) return acceptOpenWork(options, listed, "accept_budget_spent");
  return deferForOpenWork(options, structuralOpenWork, openWorkRecovery);
}

/**
 * Deliver with the residual list: a steer already authorized Done, or the one
 * reminder was spent. Open work is reported, never a blocked stop.
 */
export function acceptOpenWork(
  options: CompletionGateOptions,
  openWork: StructuralOpenWork["items"],
  cause: OpenWorkAcceptCause
): StructuralYieldResult {
  const { host, tctx, discardCurrentAssistantTurn, assistantText } = options;
  const { loopCtx } = tctx;
  const note = formatOpenWorkAcceptedNote(openWork);
  loopCtx.steering.holdOpenWorkNote(note);
  const deliverable = loopCtx.output.lastSubstantialDeliverable;
  const outputBefore = loopCtx.output.totalOutput;
  discardCurrentAssistantTurn(undefined, { recommitted: true });
  // Exact-match once: an unchanged list at the next checkpoint adds nothing.
  host.history.addSystemNoticeOnce(note);
  loopCtx.steering.markOpenWorkAccepted();
  const steered = cause === "accept_steer";
  if (!requiresFinalVerificationTier(host, loopCtx)) {
    return completeTurn(host, tctx, {
      content: composeAnswerWithNote(assistantText, note),
      appendToOutput: false,
      restoreCounters: {
        totalOutput: outputBefore,
        lastSubstantialDeliverable: deliverable
      },
      transition: "completing",
      reason: steered ? "open_work_accepted_by_steer" : "open_work_accepted_budget_spent",
      verification: verificationOptOut(noFinalVerificationOptOut(host.responseMode))
    });
  }
  // Hold the answer and note until final verification completes: emitting
  // here would let a later failed check withdraw an already-ended turn.
  loopCtx.output.restore({ totalOutput: outputBefore, lastSubstantialDeliverable: deliverable });
  return yieldPassed(note);
}

function deferForOpenWork(
  options: CompletionGateOptions,
  structuralOpenWork: StructuralOpenWork,
  openWorkRecovery: RecoveryEvent
): TurnOutcome {
  const { host, discardCurrentAssistantTurn } = options;
  discardCurrentAssistantTurn("open_work_incomplete");
  const mode = buildOpenWorkRecoveryMode(
    structuralOpenWork.items.map((todo) => todo.content),
    {
      reconciliationAvailable: structuralOpenWork.reconciliationAvailable,
      verifyTodosOpen: structuralOpenWork.items.some(
        (todo) => todo.kind !== undefined && isVerifyKind(todo.kind)
      ),
      missingChecks: [
        ...new Set(structuralOpenWork.items.flatMap((todo) => todo.missingChecks ?? []))
      ]
    }
  );
  setStructuredRunControl(host, "open-work", { kind: "recovery-mode", mode }, { oneShot: true });
  return retryAfterRecovery(openWorkRecovery);
}
