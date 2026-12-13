/** The recovery counters and one-shot flags one submit accumulates; each is released when the next submit opens. */
export class SubmitCounterState {
  private loopRecoveries = 0;
  private repetitionStrikes = 0;
  private repetitionSamplingPending = false;
  private browserFallbackNotified = false;
  private malformedJsonStrikes = 0;
  private provenanceNearMisses = 0;
  private cancelledShellTasks = 0;

  get loopRecoveryCount(): number {
    return this.loopRecoveries;
  }

  get streamRepetitionStrikes(): number {
    return this.repetitionStrikes;
  }

  /** The next model call retries a repetition cut — sample with the anti-repetition row. */
  get repetitionRecoverySamplingPending(): boolean {
    return this.repetitionSamplingPending;
  }

  get webCollectionBrowserFallbackNotified(): boolean {
    return this.browserFallbackNotified;
  }

  get malformedToolJsonStrikes(): number {
    return this.malformedJsonStrikes;
  }

  get provenanceNearMissCount(): number {
    return this.provenanceNearMisses;
  }

  get cancelledShellTaskCount(): number {
    return this.cancelledShellTasks;
  }

  /** The loop-recovery ladder reached `attempt` this submit. */
  noteLoopRecovery(attempt: number): void {
    this.loopRecoveries = attempt;
  }

  resetLoopRecoveries(): void {
    this.loopRecoveries = 0;
  }

  /** A repetition cut was retried. */
  countStreamRepetition(): void {
    this.repetitionStrikes += 1;
  }

  resetStreamRepetition(): void {
    this.repetitionStrikes = 0;
  }

  /** A repetition cut is about to be retried with the anti-repetition sampling row. */
  armRepetitionSampling(): void {
    this.repetitionSamplingPending = true;
  }

  /** The anti-repetition sampling row was used, or the submit ended. */
  clearRepetitionSampling(): void {
    this.repetitionSamplingPending = false;
  }

  /** The web-collection redirect told the model about the browser fallback. */
  noteWebCollectionFallback(): void {
    this.browserFallbackNotified = true;
  }

  resetWebCollectionFallback(): void {
    this.browserFallbackNotified = false;
  }

  /** The malformed-tool-JSON recovery ladder reached `attempt` this submit. */
  noteMalformedToolJson(attempt: number): void {
    this.malformedJsonStrikes = attempt;
  }

  resetMalformedToolJson(): void {
    this.malformedJsonStrikes = 0;
  }

  /** A near-miss provenance hit was reported to the model. */
  countProvenanceNearMiss(): void {
    this.provenanceNearMisses += 1;
  }

  resetProvenanceNearMisses(): void {
    this.provenanceNearMisses = 0;
  }

  /** Shell tasks the abort killed. */
  noteCancelledShellTasks(count: number): void {
    this.cancelledShellTasks = count;
  }

  resetCancelledShellTasks(): void {
    this.cancelledShellTasks = 0;
  }
}

/** A host seen through the part of the counters a consumer reads or calls. */
export interface SubmitCountersHost<K extends keyof SubmitCounterState> {
  readonly submitCounters: Pick<SubmitCounterState, K>;
}
