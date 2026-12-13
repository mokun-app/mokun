/**
 * Time slicing for CPU loops that run on the main thread, which also serves
 * IPC: a long scan checks {@link CooperativeSlice.expired} in its inner loop
 * and awaits {@link CooperativeSlice.yield} when the slice is used up, so no
 * synchronous stretch blocks the event loop much longer than `sliceMs`.
 */

/**
 * Longest stretch a background scan may hold the event loop before yielding.
 * @provenance design
 */
export const DEFAULT_SLICE_MS = 20;
/**
 * Clock reads cost more than a cheap loop step: sample the clock once per this many steps.
 * @provenance design
 */
export const STEPS_PER_CLOCK_READ = 64;

export class CooperativeSlice {
  private sliceStartedAt = performance.now();
  private steps = 0;

  constructor(private readonly sliceMs: number = DEFAULT_SLICE_MS) {}

  /**
   * True once the current slice has run for `sliceMs`. The clock is sampled,
   * not read per call: `weight` is how many cheap steps this check stands for,
   * so a step that costs milliseconds passes {@link STEPS_PER_CLOCK_READ}.
   */
  expired(weight = 1): boolean {
    this.steps += weight;
    if (this.steps < STEPS_PER_CLOCK_READ) return false;
    this.steps = 0;
    return performance.now() - this.sliceStartedAt >= this.sliceMs;
  }

  /** Let queued I/O and timers run, then start a new slice. */
  async yield(): Promise<void> {
    await new Promise<void>((resolve) => setImmediate(resolve));
    this.sliceStartedAt = performance.now();
    this.steps = 0;
  }
}

/**
 * A CPU loop written once for a sync caller and a cooperative one: each bare
 * `yield` marks a point between steps (milliseconds at most) where the loop
 * may pause. {@link runSteps} runs it through; {@link runCooperatively} hands
 * the event loop back whenever the slice is used up.
 */
export type CooperativeSteps<T> = Generator<void, T, void>;

/** Where a {@link CooperativeSteps} loop next pauses: `due(at)` is true once per `every` units of a position that only grows (characters read, cells seen). */
export class StepPacer {
  private next: number;

  constructor(private readonly every: number) {
    this.next = every;
  }

  due(at: number): boolean {
    if (at < this.next) return false;
    this.next = at + this.every;
    return true;
  }
}

export function runSteps<T>(steps: CooperativeSteps<T>): T {
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
  }
}

export async function runCooperatively<T>(
  steps: CooperativeSteps<T>,
  slice: CooperativeSlice
): Promise<T> {
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
}
