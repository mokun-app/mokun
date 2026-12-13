/**
 * Cumulative **meter** for one user submit — telemetry only, never a leash.
 *
 * Stuck / runaway work is owned by loop detection (`LoopGuard` repetition and
 * turn-cycle checks, consecutive tool-failure recovery, explore/no-mutate
 * budgets). A wall-clock or completion-token halt cannot tell productive
 * multi-hour local coding from a spin: it false-positives on the former
 * (a healthy bug-fix submit would soft-stop after ~34 min) and completion
 * tokens alone miss a stuck local run (54:1 prompt:completion re-prefill).
 * Loop detection watches the right signal — sameness of action — so this plane
 * does not compete with it.
 *
 * Prompt tokens are folded into `processedTokens` for GUI visibility: on a
 * single-slot local server completion alone understates cost by that ratio.
 * They are never a verdict. `activeMs` is capped per turn so a permission
 * prompt wait does not inflate the meter while the user is away.
 *
 * Currency / daily caps are out of this plane: guessed USD and halt-on-dollar
 * are product bugs.
 * Provider-reported `usage.cost` belongs on the append-only usage ledger
 * when the host actually sent a finite number — never multiply tokens here.
 */

export interface TaskBudgetState {
  promptTokens: number;
  completionTokens: number;
  /** Prompt + completion across the submit. Reported, never a verdict. */
  processedTokens: number;
  /** Summed per-turn elapsed time, each turn capped — see TURN_ACTIVE_MS_CAP. */
  activeMs: number;
  turns: number;
  /**
   * Wire-compat fields of the warn/halt leash. Always false; kept so snapshots
   * and old GUI decode paths stay shaped the same.
   */
  warned: boolean;
  halted: boolean;
}

/** Always `ok` — the meter never steers or stops the loop. */
export type TaskBudgetVerdict = { kind: "ok" };

export interface TaskBudgetUsage {
  promptTokens?: number;
  completionTokens?: number;
}

export interface TaskBudgetObservation {
  /** Wall time of the turn just finished; capped before it counts. */
  turnElapsedMs?: number;
}

/**
 * Ceiling on what one turn may contribute to `activeMs`.
 *
 * A turn that blocks on a tool permission prompt stays open for as long as the
 * user is away from the keyboard, and that wait is not work the agent did.
 * @provenance cap
 */
export const TURN_ACTIVE_MS_CAP = 5 * 60_000;

export function createTaskBudgetState(): TaskBudgetState {
  return {
    promptTokens: 0,
    completionTokens: 0,
    processedTokens: 0,
    activeMs: 0,
    turns: 0,
    warned: false,
    halted: false
  };
}

/**
 * Fold this turn's provider usage into the submit meter.
 * Never warns or halts — see module doc.
 */
export function observeTurnCost(
  state: TaskBudgetState,
  usage: TaskBudgetUsage,
  _recommendedMaxPromptTokens: number,
  observation: TaskBudgetObservation = {}
): TaskBudgetVerdict {
  const prompt = Math.max(0, Math.floor(usage.promptTokens ?? 0));
  const completion = Math.max(0, Math.floor(usage.completionTokens ?? 0));
  // Track peak prompt (prefix size) and cumulative completion for the submit.
  state.promptTokens = Math.max(state.promptTokens, prompt);
  state.completionTokens += completion;
  state.processedTokens += prompt + completion;
  state.activeMs += Math.min(
    Math.max(0, Math.floor(observation.turnElapsedMs ?? 0)),
    TURN_ACTIVE_MS_CAP
  );
  state.turns += 1;
  return { kind: "ok" };
}

/**
 * Fold one sub-agent turn into the submit meter: its tokens are work this
 * submit paid for. Peak prompt and the turn count stay the parent's — a
 * sub-agent's window is not the parent's prefix.
 */
export function observeSubAgentCost(state: TaskBudgetState, usage: TaskBudgetUsage): void {
  const prompt = Math.max(0, Math.floor(usage.promptTokens ?? 0));
  const completion = Math.max(0, Math.floor(usage.completionTokens ?? 0));
  state.completionTokens += completion;
  state.processedTokens += prompt + completion;
}

export interface TaskBudgetSnapshot {
  promptTokens: number;
  completionTokens: number;
  /**
   * Prompt + completion. Surfaced because completion alone understates local
   * cost by the prompt:completion ratio (54:1 on a re-prefilling single-slot
   * server), so a completion-only readout hides ~98 % of the work.
   */
  processedTokens: number;
  activeMs: number;
  turns: number;
  warned: boolean;
  halted: boolean;
  /**
   * Leash thresholds. Always 0 so GUI `fractionUsed` stays unset (unlimited).
   * Fields remain for decode compat with older clients.
   */
  warnAt: number;
  haltAt: number;
  activeWarnMs: number;
  activeHaltMs: number;
}

export function snapshotTaskBudget(
  state: TaskBudgetState,
  _recommendedMaxPromptTokens?: number
): TaskBudgetSnapshot {
  return {
    promptTokens: state.promptTokens,
    completionTokens: state.completionTokens,
    processedTokens: state.processedTokens,
    activeMs: state.activeMs,
    turns: state.turns,
    warned: false,
    halted: false,
    warnAt: 0,
    haltAt: 0,
    activeWarnMs: 0,
    activeHaltMs: 0
  };
}
