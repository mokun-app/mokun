/**
 * Every recovery budget of the agent loop and of a sub-agent run: its key, its
 * limit, its ceiling and what gives it back.
 *
 * Only this module makes a `RecoveryBudget`, so a spend site does not assemble a
 * key and a limit by hand. A fixed entry with `budgetKey` is one already.
 * A `keyPrefix` entry is one budget per subject (`forSubject`, per turn where
 * `per` says so). An entry with `limitFrom` takes its limit from there:
 * `withLimit`, `gateBudget` or `qaBudget`.
 */

import { subAgentRecoveryBudgets } from "./recovery-budgets-sub-agent.js";

/**
 * What a sub-agent turn did: made tool calls, ran a batch in which a call
 * succeeded, or ran an acting call.
 */
export type SubAgentProgressMark = "toolTurn" | "executedBatch" | "actingTurn";

export interface BudgetDeclaration {
  budgetKey?: string;
  keyPrefix?: string;
  limit?: number;
  /** A keyed entry counted per turn number; otherwise per name. */
  per?: "turn";
  /** Who resolves the limit of a run; `limit` is then the default. */
  limitFrom?: "servingClass" | "transportPolicy" | "host" | "gate" | "qaBranch";
  /** A second budget charged with the same attempt that nothing refunds. */
  ceiling?: { budgetKey: string; limit?: number };
  /** A successful tool batch resets it (in declaration order). */
  refundedByToolBatch?: true;
  /** A sub-agent run gives it back after a turn that did this. */
  refundedBySubAgent?: SubAgentProgressMark;
  openWorkStalledLimit?: number;
  absoluteLimit?: number;
  totalLimit?: number;
  singleSteerLimit?: number;
}

/** Stalled identical-blocker completion attempts before hard stop, per QA subject. @provenance cap */
const QA_STALLED_LIMIT = 2;
/** The outcome-aware Done branches: open_work, final_auto_verify, recovery_obligation. @provenance design */
const QA_GATE_BRANCH_COUNT = 3;
/**
 * Identical unparseable truncated writes of one path: one retry with chunked
 * recovery, then stop. Re-emitting the same oversized dump is a loop the host
 * must not feed.
 * @provenance cap
 */
const TRUNCATED_WRITE_LIMIT = 2;
/** Refused provider requests of one turn before the run stops. @provenance cap */
const PROVIDER_REJECTION_LIMIT = 2;

/** @provenance cap */
const MALFORMED_TOOL_JSON = { budgetKey: "malformed_tool_json", limit: 4 } as const;

const DECLARED = {
  /*
   * Given back by a tool batch: the windows of the recoveries that only count
   * turns in a row. Their ceilings stay charged.
   */

  /** Window and ceiling: `resolveReasoningOnlyRetryLimits` (serving class). */
  reasoningOnly: {
    budgetKey: "reasoning_only",
    limitFrom: "servingClass",
    ceiling: { budgetKey: "reasoning_only:ceiling" },
    refundedByToolBatch: true
  },
  /** @provenance cap */
  emptyResponse: { budgetKey: "empty_response", limit: 2, refundedByToolBatch: true },
  /**
   * Repetition cuts in a row (`host.maxStreamRepetitionRetries`). The ceiling
   * counts per submit: the window alone never refills, so separate spirals in a
   * long, productive submit add up even when every retry produced a valid tool
   * call. Twice the window keeps a model that spirals after every step finite.
   * @provenance cap
   */
  streamRepetition: {
    budgetKey: "stream_repetition",
    limitFrom: "host",
    limit: 3,
    ceiling: { budgetKey: "stream_repetition:ceiling", limit: 6 },
    refundedByToolBatch: true
  },
  /** Limit: `transportRecoveryLimit` (provider policy and error). */
  transportStream: {
    budgetKey: "transport_stream",
    limitFrom: "transportPolicy",
    refundedByToolBatch: true,
    refundedBySubAgent: "toolTurn"
  },

  /* Loop guards. */

  /** Submit-scoped loop recoveries (`host.maxLoopRecoveries`). @provenance cap */
  loopGlobal: { budgetKey: "loop_global", limit: 3, limitFrom: "host" },
  /**
   * Warn-threshold repeats of one identical call; the abort threshold
   * (`loop_global`) still bounds the class. @provenance cap
   */
  identicalToolCallWarn: { budgetKey: "identical_tool_call_warn", limit: 4 },
  /**
   * Steers after a live-state observation (poll / wait) kept returning the same
   * result; the signature ring still bounds the repeats behind them.
   * @provenance cap
   */
  observationStalled: { budgetKey: "observation_stalled", limit: 4 },
  /** The loop → `web_fetch` collection-mode switch is offered once per submit. @provenance cap */
  webCollectionSwitch: { budgetKey: "web_collection_switch", limit: 1 },
  /** Browser detours of a collectable URL sent back to `web_fetch`. @provenance cap */
  webCollectionDetour: { budgetKey: "web_collection_detour", limit: 2 },
  /** Tool-surface reranks after a stall. @provenance cap */
  toolRefresh: { budgetKey: "tool_refresh_global", limit: 4 },

  /* Tool batches. */

  /**
   * Submit-wide ceiling on ordinary all-failed batches. The consecutive streak
   * is adjacency-based ([fail, fail, success] resets it to zero forever), so
   * this counts every failing batch across the submit on its own key, without
   * burning `loop_global`'s router attempts. A batch that lands a successful
   * workspace change refunds it (`batchMadeWorkspaceProgress`): a red/fix/red
   * loop that keeps editing is working, not stuck. The ceiling, charged by the
   * same attempt and never refunded, bounds a fail/progress/fail loop. Limits:
   * `failing_batches` and `failing_batches_total` of `resolveHarnessBudgetLimit`.
   */
  failingBatches: {
    budgetKey: "loop_global:failures_total",
    limitFrom: "servingClass",
    ceiling: { budgetKey: "loop_global:failures_absolute" }
  },
  /** Wholesale-refused batches (pre-guard and execution). @provenance cap */
  refusedBatch: { budgetKey: "pre_guard_rejected_batch", limit: 16 },
  /**
   * Dead-MCP notices per server set before an all-infra-failed batch counts as
   * an ordinary failure. @provenance cap
   */
  mcpDown: { keyPrefix: "mcp_infrastructure_down", limit: 2 },
  /** The revert steer. Limit: `write_churn` of `resolveHarnessBudgetLimit`. */
  writeChurn: { budgetKey: "write_churn", limitFrom: "servingClass" },
  /** Steers per explored subject set, under a submit ceiling. @provenance cap */
  exploreExhaustedSteer: {
    keyPrefix: "explore_exhausted_steer",
    limit: 2,
    ceiling: { budgetKey: "explore_exhausted_steer:total", limit: 6 }
  },
  /** Whole-file reads of a bulk table redirected, per path and per submit. @provenance cap */
  tabularBulkRead: {
    keyPrefix: "tabular_bulk_read",
    limit: 1,
    ceiling: { budgetKey: "tabular_bulk_read:total", limit: 4 }
  },

  /* Model output. */

  /**
   * The model's tool call did not survive, whether Mokun's repair or the
   * provider's own parser found it: one budget, so alternating between the two
   * cannot loop.
   */
  malformedToolJson: MALFORMED_TOOL_JSON,
  /**
   * Cut calls and cut writes, per path or tool, under one submit ceiling (the
   * per-path key is fresh per path).
   * @provenance derived
   */
  truncatedWrite: {
    keyPrefix: "truncated_write",
    limit: TRUNCATED_WRITE_LIMIT,
    ceiling: { budgetKey: "truncated_write:ceiling", limit: TRUNCATED_WRITE_LIMIT * 3 }
  },
  /**
   * Continuations of one text answer the output limit cut. Each one is a full
   * completion, so this bounds a runaway answer, not a normal long one.
   * @provenance cap
   */
  truncatedAnswer: { budgetKey: "truncated_answer", limit: 3 },
  /** @provenance cap */
  steeringEcho: { budgetKey: "steering_echo", limit: 2 },
  /** @provenance cap */
  fabricatedToolResult: { budgetKey: "fabricated_tool_result", limit: 6 },
  /** @provenance cap */
  streamWritePath: { budgetKey: "stream_write_path", limit: 4 },
  /** @provenance cap */
  tabularReadRedirect: { budgetKey: "tabular_read_redirect", limit: 2 },

  /* Provider requests. */

  /** Shrink-and-retry of a request refused for its size. */
  providerPayload: { keyPrefix: "provider_payload", per: "turn", limit: PROVIDER_REJECTION_LIMIT },
  /** Retry under the output cap the provider named. */
  providerOutputCap: {
    keyPrefix: "provider_output_cap",
    per: "turn",
    limit: PROVIDER_REJECTION_LIMIT
  },
  /** Content-inspection refusals: the same ladder as payload pressure, another remedy. */
  providerContentInspection: {
    keyPrefix: "provider_content_inspection",
    per: "turn",
    limit: PROVIDER_REJECTION_LIMIT
  },
  /** @provenance cap */
  systemPlacement: { keyPrefix: "system_placement", limit: 1 },
  /** @provenance cap */
  visionServing: { keyPrefix: "vision_serving", limit: 1 },
  /** Per turn: a later turn may open another oversized picture. @provenance cap */
  imageTooLarge: { keyPrefix: "image_too_large", per: "turn", limit: 1 },

  /* Compaction. */

  /**
   * Compaction attempts per turn: one retry past a failed summary call, one
   * more for a shrunk keep window. @provenance design
   */
  compaction: { keyPrefix: "compaction", per: "turn", limit: 3 },
  /** @provenance cap */
  compactionPreflight: { keyPrefix: "compaction:preflight", per: "turn", limit: 2 },
  /** @provenance cap */
  compactionHardCut: { keyPrefix: "compaction:hard-cut", per: "turn", limit: 1 },

  /* Text-only answers and completion. */

  /**
   * The model narrated a required action without calling its tool. One steer,
   * then the answer is delivered: a heuristic interception fails open.
   * @provenance cap
   */
  textOnlyToolPlan: { budgetKey: "text_only_tool_plan", limit: 1 },
  /**
   * An unread attachment. Its own key, so the narrated-plan steer cannot
   * swallow it. @provenance cap
   */
  attachmentEvidenceUnread: { budgetKey: "attachment_evidence_unread", limit: 1 },
  /**
   * Discards per `discard_retry` final-turn gate (dead stream, XML remnant, …).
   * `singleSteerLimit` is for a gate that says its piece once.
   * @provenance cap
   */
  finalTurnGate: {
    keyPrefix: "final_turn_gate",
    limit: 3,
    limitFrom: "gate",
    singleSteerLimit: 1
  },
  /** Refusals of the project's Stop hook before they end the run. @provenance cap */
  stopHook: { budgetKey: "stop_hook", limit: 3 },
  /** @provenance cap */
  affectedTests: { budgetKey: "affected_tests", limit: 3 },
  /** The project compile floor. @provenance cap */
  projectCompile: { budgetKey: "stack_runnable_preflight", limit: 3 },
  /** A turn with a partially written deliverable. @provenance cap */
  deliverableFidelity: { budgetKey: "deliverable_fidelity", limit: 2 },
  /**
   * Done-gate nudges, per branch subject: the branches carry structurally
   * different blockers, so one shared key would make a branch switch look like
   * a stalled retry. `limit` counts stalled attempts.
   *
   * `openWorkStalledLimit`: one reminder per open-work fingerprint, then the
   * answer is delivered with the residual list; progress refunds it, so a run
   * that keeps closing items is never cut short.
   *
   * `absoluteLimit` includes progress resets and bounds "tiny improvement
   * forever" per subject, not globally: a run that hit each branch once and
   * repaired each one has nothing wrong.
   *
   * `totalLimit` backstops all subjects, sized so it binds only when every
   * branch is fighting.
   * @provenance cap
   */
  qaGate: {
    keyPrefix: "qa_global",
    limitFrom: "qaBranch",
    limit: QA_STALLED_LIMIT,
    openWorkStalledLimit: 1,
    absoluteLimit: 5,
    totalLimit: QA_GATE_BRANCH_COUNT * QA_STALLED_LIMIT
  },
  /** Rollbacks of one regressed subject. @provenance cap */
  rollback: { keyPrefix: "rollback", limit: 3 },

  ...subAgentRecoveryBudgets(MALFORMED_TOOL_JSON.limit)
} as const satisfies Record<string, BudgetDeclaration>;

type Declared = (typeof DECLARED)[keyof typeof DECLARED];
type KeyOf<T> = T extends { budgetKey: infer K extends string } ? K : never;
type CeilingKeyOf<T> = T extends { ceiling: { budgetKey: infer K extends string } } ? K : never;
type PrefixedKeyOf<T> = T extends { keyPrefix: infer P extends string }
  ? T extends { per: "turn" }
    ? `${P}:${number}`
    : `${P}:${string}`
  : never;

export type RecoveryBudgetKey = KeyOf<Declared> | CeilingKeyOf<Declared> | PrefixedKeyOf<Declared>;

declare const spendable: unique symbol;

/** A budget ready to spend. */
export interface RecoveryBudget {
  budgetKey: RecoveryBudgetKey;
  limit: number;
  ceiling?: { budgetKey: RecoveryBudgetKey; limit: number };
  readonly [spendable]: true;
}

type Spendable<T> = T extends { limitFrom: string }
  ? T
  : T extends { budgetKey: string; limit: number }
    ? T & RecoveryBudget
    : T;

export const RECOVERY_BUDGETS = DECLARED as {
  readonly [Name in keyof typeof DECLARED]: Spendable<(typeof DECLARED)[Name]>;
};

function mint(
  budgetKey: RecoveryBudgetKey,
  limit: number,
  ceiling?: RecoveryBudget["ceiling"]
): RecoveryBudget {
  return { budgetKey, limit, ...(ceiling ? { ceiling } : {}) } as RecoveryBudget;
}

/** The budget of one subject or turn of a keyed entry with a fixed limit. */
export function forSubject<
  const T extends {
    keyPrefix: string;
    limit: number;
    per?: "turn";
    limitFrom?: never;
    ceiling?: NonNullable<RecoveryBudget["ceiling"]>;
  }
>(budget: T, subject: T extends { per: "turn" } ? number : string): RecoveryBudget {
  return mint(`${budget.keyPrefix}:${subject}` as RecoveryBudgetKey, budget.limit, budget.ceiling);
}

/** A final-turn gate's budget; `limit` is what the gate declares for itself. */
export function gateBudget(
  gateId: string,
  limit: number = DECLARED.finalTurnGate.limit
): RecoveryBudget {
  return mint(`${DECLARED.finalTurnGate.keyPrefix}:${gateId}`, limit);
}

/** A done-gate branch's budget of stalled attempts. */
export function qaBudget(
  subject: string,
  stalledLimit: number = DECLARED.qaGate.limit
): RecoveryBudget {
  return mint(`${DECLARED.qaGate.keyPrefix}:${subject}`, stalledLimit);
}

/** Entries whose limit the site resolves from its serving class, provider policy or host. */
type ResolvedAtSite = Extract<
  Declared,
  { budgetKey: string; limitFrom: "servingClass" | "transportPolicy" | "host" }
>;

/** A ceiling declared without a limit takes the resolved one; no other entry takes a second number. */
type CeilingArgument<T> = T extends { ceiling: infer C }
  ? C extends { limit: number }
    ? []
    : [ceilingLimit: number]
  : [];

/** `budget` at the limits this run resolved. */
export function withLimit<T extends ResolvedAtSite>(
  budget: T,
  limit: number,
  ...[ceilingLimit]: CeilingArgument<T>
): RecoveryBudget {
  const { ceiling } = budget as { ceiling?: { budgetKey: RecoveryBudgetKey; limit?: number } };
  return mint(
    budget.budgetKey,
    limit,
    ceiling && {
      budgetKey: ceiling.budgetKey,
      limit: ceilingLimit ?? ceiling.limit!
    }
  );
}

/** The budgets a sub-agent run gives back after a turn that did `mark`. */
export function subAgentRefundKeys(mark: SubAgentProgressMark): RecoveryBudgetKey[] {
  return Object.values(DECLARED).flatMap((budget) =>
    "refundedBySubAgent" in budget && budget.refundedBySubAgent === mark ? [budget.budgetKey] : []
  );
}

/** The budgets a successful tool batch gives back, in declaration order. */
export function toolBatchRefundKeys(): RecoveryBudgetKey[] {
  return Object.values(DECLARED).flatMap((budget) =>
    "refundedByToolBatch" in budget ? [budget.budgetKey] : []
  );
}
