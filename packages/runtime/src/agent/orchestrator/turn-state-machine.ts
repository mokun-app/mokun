export type TurnPhase =
  | "idle"
  | "submit"
  | "assembling"
  | "streaming"
  | "interpreting"
  | "policy"
  | "executing"
  | "recording"
  | "verifying"
  | "awaiting_permission"
  | "awaiting_input"
  | "completing"
  | "completed"
  | "cancelled"
  | "failed"
  | "blocked";

const TERMINAL = new Set<TurnPhase>(["completed", "cancelled", "failed", "blocked"]);
/**
 * Phases that end a turn from wherever it currently is, so they are legal out of
 * any non-terminal phase and are NOT listed per-phase below:
 *
 * - `submit`: a new user message is a turn boundary; without this a wedged turn
 *   would trap the session (see the comment in `transition`).
 * - `blocked`, `cancelled`, `failed`: stopping is always possible. A run that
 *   hits its turn limit right after a tool-recording turn must not throw
 *   `Invalid turn transition: recording -> blocked`, which would turn the
 *   harness's own "work is paused, not failed" message into a failed run.
 *   Listing `blocked` per phase would leave the same trap in every phase it
 *   is missing from.
 */
const TURN_ENDING = new Set<TurnPhase>(["submit", "blocked", "cancelled", "failed"]);
const ALLOWED: Record<TurnPhase, ReadonlySet<TurnPhase>> = {
  idle: new Set([]),
  submit: new Set(["assembling"]),
  assembling: new Set(["streaming"]),
  streaming: new Set(["interpreting", "assembling"]),
  interpreting: new Set(["policy", "verifying", "assembling", "completing"]),
  policy: new Set(["executing", "recording", "assembling", "verifying", "completing"]),
  executing: new Set(["awaiting_permission", "awaiting_input", "recording", "assembling"]),
  recording: new Set(["assembling", "verifying", "completing"]),
  verifying: new Set(["assembling", "completing"]),
  awaiting_permission: new Set(["executing"]),
  awaiting_input: new Set(["assembling", "executing"]),
  completing: new Set(["completed"]),
  completed: new Set([]),
  cancelled: new Set([]),
  failed: new Set([]),
  blocked: new Set([])
};

export interface TurnTransition {
  from: TurnPhase;
  to: TurnPhase;
  at: number;
  reason?: string;
  valid: boolean;
}

export class TurnStateMachine {
  private phase: TurnPhase = "idle";
  private readonly history: TurnTransition[] = [];

  constructor(
    private readonly onTransition?: (transition: TurnTransition) => void,
    private readonly mode: "observe" | "enforce" = "enforce"
  ) {}

  get current(): TurnPhase {
    return this.phase;
  }

  get transitions(): readonly TurnTransition[] {
    return this.history;
  }

  beginSubmit(): TurnTransition {
    return this.transition("submit", "new_submit");
  }

  transition(to: TurnPhase, reason?: string): TurnTransition {
    if (to === this.phase) {
      return { from: this.phase, to, at: Date.now(), valid: true, ...(reason ? { reason } : {}) };
    }
    // A new submit is a turn boundary / interrupt: starting a fresh turn is
    // always legal, from any phase. Otherwise a turn wedged mid-flight (e.g. a
    // browser-verify that never advances out of `executing`) would make enforce
    // mode throw on the user's next message and trap the session with no way
    // out. The abandoned turn's phase is simply reset to the new submit.
    //
    // The other turn-ending phases follow the same logic, except that a turn
    // already parked in a terminal phase must not be re-ended — see `TURN_ENDING`.
    const valid = TURN_ENDING.has(to)
      ? to === "submit" || !TERMINAL.has(this.phase)
      : ALLOWED[this.phase].has(to);
    if (!valid && this.mode === "enforce") {
      throw new Error(`Invalid turn transition: ${this.phase} -> ${to}`);
    }
    const transition: TurnTransition = {
      from: this.phase,
      to,
      at: Date.now(),
      valid,
      ...(reason ? { reason } : {})
    };
    this.phase = to;
    this.history.push(transition);
    this.onTransition?.(transition);
    return transition;
  }

  isTerminal(): boolean {
    return TERMINAL.has(this.phase);
  }
}
