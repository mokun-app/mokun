/**
 * Recovery budget recording and deliverable fidelity tracking.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import {
  forSubject,
  RECOVERY_BUDGETS,
  type RecoveryBudget,
  type RecoveryBudgetKey
} from "../../turn/run/recovery-budgets.js";
import type { ToolOutcomePresentation } from "../../airlock/types.js";
import { resolveObservedWritePaths } from "../../../tools/tool-effects.js";
import { splitDualChannelTrailer } from "../../airlock/dual-channel.js";
import {
  evaluateQaBlockerProgress,
  resolveQaNudgeAllowance,
  type VerificationBlockerFingerprint
} from "../../verification-enablement.js";
import { recordIntervention } from "../../policy/intervention-telemetry.js";
import type { RecoveryCeiling, RecoveryEvent, RecoveryScope } from "./recovery-engine.js";
import type { OrchestratorHost } from "../phases/types.js";
import type { RunHandleHost } from "../host-run-state.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

export type RecoveryFacadeHost = Pick<OrchestratorHost, "id" | "recoveryEngine"> &
  SubmitInputHost<"traceSubmitId"> &
  RunHandleHost<"activeRecoverySubmitId">;

/** One attempt as a caller hands it in: the key is a declared budget's. */
export type RecoveryAttempt = Omit<
  RecoveryEvent,
  "attempt" | "allowed" | "limit" | "scopeId" | "budgetKey"
> & { budgetKey: RecoveryBudgetKey };

/** What happened; the budget names the key and the limits. */
export type RecoveryIncident = Pick<
  RecoveryEvent,
  "kind" | "subject" | "causeCode" | "cause" | "remedy" | "countOnly"
>;

/** Spend one attempt of a declared budget (`RECOVERY_BUDGETS`) for this submit. */
export function spendRecovery(
  host: Pick<OrchestratorHost, "recordRecovery">,
  budget: RecoveryBudget,
  incident: RecoveryIncident
): RecoveryEvent {
  const input = { ...incident, budgetKey: budget.budgetKey, scope: "submit" as const };
  return budget.ceiling
    ? host.recordRecovery(input, budget.limit, budget.ceiling)
    : host.recordRecovery(input, budget.limit);
}

function submitScopeId(host: RecoveryFacadeHost): string {
  return host.run.activeRecoverySubmitId || host.submitInput.traceSubmitId || "unscoped";
}

/**
 * Spend a finite recovery budget. `ceiling` adds an absolute submit budget that
 * nothing refunds (see `RecoveryCeiling`); both are charged by ONE attempt that
 * publishes ONE recovery event.
 */
export function recordRecovery(
  host: RecoveryFacadeHost,
  input: RecoveryAttempt,
  limit: number,
  ceiling?: RecoveryCeiling
): RecoveryEvent {
  const scopeId = input.scope === "session" ? host.id : submitScopeId(host);
  return host.recoveryEngine.attempt({ ...input, scopeId }, limit, ceiling);
}

export function recoveryCount(
  host: RecoveryFacadeHost,
  budgetKey: RecoveryBudgetKey,
  scope: RecoveryScope
): number {
  const scopeId = scope === "session" ? host.id : submitScopeId(host);
  return host.recoveryEngine.count(budgetKey, scope, scopeId);
}

/** Budget key for one done-gate branch (`RECOVERY_BUDGETS.qaGate`). */
function qaBudgetKey(subject: string): RecoveryBudgetKey {
  return forSubject(RECOVERY_BUDGETS.qaGate, subject).budgetKey;
}

/**
 * Flat-counting QA nudge. Internal to `recordOutcomeAwareQaNudge`, which is the
 * only entry point: every done-gate branch spends its budget through the same
 * fingerprint check, or a repaired blocker gets punished exactly like a stalled
 * one.
 */
function recordQaNudge(
  host: RecoveryFacadeHost,
  subject: string,
  cause: string,
  limit: number = RECOVERY_BUDGETS.qaGate.limit
): RecoveryEvent {
  return recordRecovery(
    host,
    {
      kind: "verify_nudge",
      subject,
      causeCode: "verification_incomplete",
      budgetKey: qaBudgetKey(subject),
      cause,
      remedy: "run the missing or failed verification and repair before completion",
      scope: "submit"
    },
    limit
  );
}

/**
 * Outcome-aware QA nudge: identical blockers burn the stalled budget; shrinking
 * blockers reset it. Absolute attempts still cap infinite micro-progress loops.
 */
export function recordOutcomeAwareQaNudge(
  host: RecoveryFacadeHost,
  options: {
    subject: string;
    cause: string;
    fingerprint: VerificationBlockerFingerprint;
    loopCtx: {
      qaBlockerFingerprints: Map<string, VerificationBlockerFingerprint>;
      qaNudgeAbsoluteCounts: Map<string, number>;
    };
    stalledLimit?: number;
    absoluteLimit?: number;
  }
): RecoveryEvent {
  recordIntervention();
  // Progress is measured WITHIN a blocker family. Across families the two
  // fingerprints have different units, so comparing them would produce both
  // false "improved" (refunding a stalled budget) and false "regressed"
  // (punishing a repair). A subject seen for the first time is `"first"`.
  const progress = evaluateQaBlockerProgress(
    options.loopCtx.qaBlockerFingerprints.get(options.subject) ?? null,
    options.fingerprint
  );
  const absoluteAfter = (options.loopCtx.qaNudgeAbsoluteCounts.get(options.subject) ?? 0) + 1;
  options.loopCtx.qaNudgeAbsoluteCounts.set(options.subject, absoluteAfter);

  if (progress === "improved") {
    resetSubmitRecoveryBudget(host, qaBudgetKey(options.subject));
  }

  options.loopCtx.qaBlockerFingerprints.set(options.subject, options.fingerprint);

  // Stalled budget per family too: "first" is not special in
  // `resolveQaNudgeAllowance`, so a shared counter would let three DIFFERENT
  // branches firing once each exhaust the two-nudge limit, one level below the
  // absolute cap. The cross-family backstop below keeps the total bounded.
  const stalledBefore = host.recoveryEngine.count(
    qaBudgetKey(options.subject),
    "submit",
    submitScopeId(host)
  );
  let totalAfter = 0;
  for (const count of options.loopCtx.qaNudgeAbsoluteCounts.values()) totalAfter += count;
  const stalledLimit = options.stalledLimit ?? RECOVERY_BUDGETS.qaGate.limit;
  const allowance = resolveQaNudgeAllowance({
    progress,
    stalledAttemptsAfterThis: progress === "improved" ? 1 : stalledBefore + 1,
    absoluteAttemptsAfterThis: absoluteAfter,
    totalAttemptsAfterThis: totalAfter,
    stalledLimit,
    ...(options.absoluteLimit !== undefined ? { absoluteLimit: options.absoluteLimit } : {})
  });

  if (!allowance.allowed) {
    return host.recoveryEngine.publishDeniedDecision({
      kind: "verify_nudge",
      subject: options.subject,
      causeCode: "verification_incomplete",
      budgetKey: qaBudgetKey(options.subject),
      cause: options.cause,
      remedy: "run the missing or failed verification and repair before completion",
      scope: "submit",
      scopeId: submitScopeId(host),
      attempt: absoluteAfter,
      allowed: false,
      limit: stalledLimit
    });
  }

  return recordQaNudge(host, options.subject, options.cause, stalledLimit);
}

export function resetSubmitRecoveryBudget(
  host: RecoveryFacadeHost,
  budgetKey: RecoveryBudgetKey
): void {
  host.recoveryEngine.resetBudget(budgetKey, "submit", submitScopeId(host));
}

function isDeliverableProducer(toolName: string): boolean {
  return (
    toolName === "create_document" ||
    toolName === "create_spreadsheet" ||
    toolName === "create_presentation" ||
    toolName.includes("artifact")
  );
}

/** Files this call wrote (spec sidecars are bookkeeping, not the deliverable). */
function deliverableFilesWritten(
  toolName: string,
  canonicalArguments: string | undefined,
  resultContent: string | undefined
): string[] {
  if (!resultContent) return [];
  const body = splitDualChannelTrailer(resultContent).body;
  return resolveObservedWritePaths({
    toolName,
    argumentsJson: canonicalArguments ?? "{}",
    resultContent: body
  }).filter((written) => !written.endsWith(".spec.json"));
}

export function recordDeliverableFidelity(
  host: Pick<OrchestratorHost, "unresolvedPartialDeliverables">,
  toolName: string,
  outcome: ToolOutcomePresentation,
  canonicalArguments?: string,
  resultContent?: string
): void {
  const written = deliverableFilesWritten(toolName, canonicalArguments, resultContent);
  /**
   * A follow-up write to the same FILE is the exit the tool result names
   * ("raise the omitted items in a follow-up call"): `edit_document` on it, or
   * create_* append/patch. Keyed by the arguments alone, only a re-run of the
   * same create call could clear the block, so the harness would push a full
   * re-create that overwrites the model's repair. A write that
   * changed nothing (identity replace, failed ops) is not `ok` and does not count.
   */
  if (outcome.status === "ok" && written.length > 0) {
    let cleared = false;
    for (const key of [...host.unresolvedPartialDeliverables.keys()]) {
      if (written.includes(key.slice(key.indexOf(":") + 1))) {
        host.unresolvedPartialDeliverables.delete(key);
        cleared = true;
      }
    }
    if (cleared) return;
  }
  if (!isDeliverableProducer(toolName)) return;
  let path = written[0] ?? toolName;
  if (!written[0]) {
    const args = parseNormalizedToolArguments(canonicalArguments ?? "", { toolName });
    path = asScalarString(args.path ?? args.title, toolName);
  }
  const key = `${toolName}:${path}`;
  if (outcome.status === "ok_partial") {
    host.unresolvedPartialDeliverables.set(key, outcome);
    return;
  }
  if (outcome.status !== "ok") return;
  if (host.unresolvedPartialDeliverables.delete(key)) return;

  /**
   * The promised exit has to be reachable even when the model takes it
   * literally.
   *
   * `buildDeliverableFidelityRecoveryMode` tells the model to re-run the tool
   * "with CORRECTED canonical input" — and corrected input can change the very
   * value this key is built from: `path` is optional on `create_artifact`, so
   * the key is frequently a model-chosen `title`. A corrected title mints a new
   * key, the old entry never clears, and done-branch 0 would block until its
   * budget of 2 runs out and the run is stopped. The promised exit must equal
   * the enforced exit.
   *
   * Cleared only when it is UNAMBIGUOUS: exactly one target of this tool is
   * outstanding, so a success from that tool can only be the re-run the harness
   * asked for. With several targets open the per-target rule stands — clearing
   * the wrong one there would genuinely weaken the gate.
   *
   * The residual risk is deliberate and bounded: a partial deliverable can slip
   * past branch 0 if the model produces a DIFFERENT deliverable with the same
   * tool and no other is outstanding. Branch 0 is a fidelity check on one tool
   * result, not a completeness check on the task — branches 1-5 (open work,
   * auto-verify, strict done, catch-up, QA fixes) still run. An unresolvable
   * block that ends the run with a stop text is the worse failure.
   */
  const openForTool = [...host.unresolvedPartialDeliverables.keys()].filter((entry) =>
    entry.startsWith(`${toolName}:`)
  );
  if (openForTool.length === 1) {
    host.unresolvedPartialDeliverables.delete(openForTool[0]!);
  }
}

export function authorizeRollbackRecovery(
  host: RecoveryFacadeHost,
  input: { subject: string; cause: string; remedy: string }
): boolean {
  const budget = forSubject(RECOVERY_BUDGETS.rollback, input.subject);
  return recordRecovery(
    host,
    {
      kind: "rollback",
      subject: input.subject,
      causeCode: "diagnostic_regression",
      budgetKey: budget.budgetKey,
      cause: input.cause,
      remedy: input.remedy,
      scope: "submit"
    },
    budget.limit
  ).allowed;
}
