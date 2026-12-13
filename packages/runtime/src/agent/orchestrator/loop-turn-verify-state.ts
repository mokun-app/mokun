/** What the run's verification has seen: workspace changes since the last final auto-verify and verified progress. */
export class VerifyRunState {
  private changedSinceFinalVerify = false;
  private finalVerifyPassed = false;
  private verifiedProgress = false;

  /**
   * Harness post_write / mid auto-verify, or a passing integration / asset /
   * smoke check this session. Scaffold-established evidence on an existing tree
   * and recovery evidence scopes read it; a failed verification clears it.
   */
  get harnessVerifiedProgress(): boolean {
    return this.verifiedProgress;
  }

  get filesChangedSinceLastAutoVerify(): boolean {
    return this.changedSinceFinalVerify;
  }

  get lastFinalAutoVerifyPassed(): boolean {
    return this.finalVerifyPassed;
  }

  /** The workspace changed (shell-authored or sub-agent write): the next final verification must run. */
  noteWorkspaceChanged(): void {
    this.changedSinceFinalVerify = true;
  }

  /** Agent writes touched project source: the tree changed and the last final verdict no longer stands. */
  noteAgentWrites(): void {
    this.changedSinceFinalVerify = true;
    this.finalVerifyPassed = false;
  }

  /** A final auto-verify finished running: the tree counts as verified-as-of-now. */
  noteFinalAutoVerifyRan(): void {
    this.changedSinceFinalVerify = false;
  }

  /** The final auto-verify verdict: whether it had no blocking failure. */
  recordFinalAutoVerify(passed: boolean): void {
    this.finalVerifyPassed = passed;
  }

  /** A green harness check or auto-verify vouched for the tree. */
  noteHarnessVerified(): void {
    this.verifiedProgress = true;
  }

  /** A failed verification invalidates verified progress. */
  clearHarnessVerified(): void {
    this.verifiedProgress = false;
  }
}
