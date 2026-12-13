import { CircuitOpenError } from "./openai-error-mapping.js";

/** Counts a provider's health failures inside a sliding window and refuses calls while too many are recent. */
export class ProviderCircuitBreaker {
  private failureTimestamps: number[] = [];

  constructor(
    private readonly threshold: number,
    private readonly windowMs: number
  ) {}

  assertClosed(): void {
    this.prune();
    if (this.failureTimestamps.length >= this.threshold) {
      // Half-opens once enough failures age out of the window to drop below the threshold.
      const closesAt =
        this.failureTimestamps[this.failureTimestamps.length - this.threshold]! + this.windowMs;
      throw new CircuitOpenError(
        "Provider circuit is open due to repeated failures",
        Math.max(0, closesAt - Date.now())
      );
    }
  }

  recordFailure(): void {
    this.failureTimestamps.push(Date.now());
    this.prune();
  }

  clear(): void {
    this.failureTimestamps = [];
  }

  private prune(): void {
    const cutoff = Date.now() - this.windowMs;
    this.failureTimestamps = this.failureTimestamps.filter((timestamp) => timestamp >= cutoff);
  }
}
