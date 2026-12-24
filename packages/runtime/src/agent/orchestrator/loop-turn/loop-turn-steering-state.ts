/** The run's steering state: momentum counters, the forced tool choice, accepted open work and the wait-shape count. */
export class RunSteeringState {
  private productiveStreak = 0;
  private recoveryProgress = 0;
  private forceToolChoice = false;
  private acceptedOpenWork = false;
  private openWorkNote = "";
  private waitShapes = 0;

  /** Momentum signals — read via `hasControlMomentum`. */
  get recentProductiveTurnStreak(): number {
    return this.productiveStreak;
  }

  /** Consecutive productive turns *while a recovery is active* = it is working. */
  get activeRecoveryProgress(): number {
    return this.recoveryProgress;
  }

  /** The next request must offer tools with `tool_choice: required`; `assemble-request` consumes it once. */
  get forceToolChoiceRequiredNextTurn(): boolean {
    return this.forceToolChoice;
  }

  /**
   * Done was accepted with residual open work (by a steer or a spent reminder
   * budget) — the acceptance note was attached and open-work nudges must not
   * re-fire. Verification may still run when files were written.
   */
  get openWorkAccepted(): boolean {
    return this.acceptedOpenWork;
  }

  /** Residual work note held until accepted Done survives final verification. */
  get openWorkAcceptedNote(): string {
    return this.openWorkNote;
  }

  /**
   * Foreground wait-shape commands (`sleep N` / polling loops) since the last
   * background-aware action. Crosses the threshold → the harness
   * serves `background_wait` RecoveryMode naming the live task handle. Cleared
   * when the model actually engages a background task (`shell_task` wait/read/kill).
   */
  get waitShapeCommands(): number {
    return this.waitShapes;
  }

  /** A batch with momentum: the streak grows, and the recovery's progress grows only while one is active. */
  noteProductiveTurn(recoveryActive: boolean): void {
    this.productiveStreak += 1;
    this.recoveryProgress = recoveryActive ? this.recoveryProgress + 1 : 0;
  }

  /** A batch without momentum ends the streak and the recovery's progress. */
  noteUnproductiveTurn(): void {
    this.productiveStreak = 0;
    this.recoveryProgress = 0;
  }

  /** The next request is sent with `tool_choice: required`. */
  requireToolChoiceNextTurn(): void {
    this.forceToolChoice = true;
  }

  /** The request that carried the forced tool choice consumed it. */
  clearRequiredToolChoice(): void {
    this.forceToolChoice = false;
  }

  /** Holds the residual-work note until accepted Done survives final verification. */
  holdOpenWorkNote(note: string): void {
    this.openWorkNote = note;
  }

  /** Done was accepted with residual open work (steer authorized it or the reminder budget was spent). */
  markOpenWorkAccepted(): void {
    this.acceptedOpenWork = true;
  }

  /** One more foreground wait-shape command. */
  noteWaitShapeCommand(): void {
    this.waitShapes += 1;
  }

  /** The model engaged a background task, or context was cut from the history: the wait-shape count starts over. */
  resetWaitShapeCommands(): void {
    this.waitShapes = 0;
  }
}
