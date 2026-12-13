/** What the run delivered so far: its output text, the last substantial answer, the turn counter and the commit flags. */
export class RunOutputState {
  private output = "";
  private deliverable = "";
  private completed = false;
  private awaitingCommit = false;
  private turns = 0;

  /** Everything the run delivered as answer text, in order. */
  get totalOutput(): string {
    return this.output;
  }

  /** The last answer long enough to count as a deliverable. */
  get lastSubstantialDeliverable(): string {
    return this.deliverable;
  }

  /** The run ended through a completed turn (a blocked soft-stop counts; an abort does not). */
  get completedNormally(): boolean {
    return this.completed;
  }

  /**
   * Text-only turns defer `turn_ended` until final-turn gates deliver.
   * While true, streaming text may be visible but must not be treated as a
   * committed final answer — recoveries soft-continue (silent discard).
   */
  get answerAwaitingClientCommit(): boolean {
    return this.awaitingCommit;
  }

  /** Turns the run has opened so far. */
  get turnCount(): number {
    return this.turns;
  }

  /** Appends text to the run's output as given. */
  append(text: string): void {
    this.output += text;
  }

  /** Puts the output and the last deliverable back to an earlier snapshot. */
  restore(snapshot: { totalOutput: string; lastSubstantialDeliverable: string }): void {
    this.output = snapshot.totalOutput;
    this.deliverable = snapshot.lastSubstantialDeliverable;
  }

  /** Records the answer that is now the run's last substantial deliverable. */
  setDeliverable(text: string): void {
    this.deliverable = text;
  }

  /** Records that a turn completed the run. */
  markCompleted(): void {
    this.completed = true;
  }

  /** Records whether a streamed answer is still waiting for its client commit. */
  setAwaitingClientCommit(awaiting: boolean): void {
    this.awaitingCommit = awaiting;
  }

  /** Opens the next turn. */
  beginTurn(): void {
    this.turns++;
  }

  /** Takes back the turn just opened (a recovery retry), never below zero. */
  rollbackTurn(): void {
    this.turns = Math.max(0, this.turns - 1);
  }
}
