/**
 * Who drives the page: the user ("Selbst steuern") or the agent
 * (`BrowserPaneState.userDriving`). While the user drives, an agent page call
 * waits for the hand-back (`browser-pane-agent-guard.ts` owns the wait and its
 * sentences); other tools keep running. The user takes the page with the
 * dock button (`browserPaneDrive` `take`) or by their first click, key or
 * scroll while the agent acts, and hands it back with `release`.
 */

import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, recordDuration, resolveDeadline } from "../../utils/learned-deadline.js";
import type { BrowserPaneUserInput } from "./browser-pane-types.js";

/**
 * How long a call waits for the hand-back before any have been timed: the
 * time to sign in or solve a check by hand. Learned from the drives that
 * really happened afterwards (`failOpenBounds`: the floor is the prior).
 * @provenance prior
 */
const DRIVE_WAIT_PRIOR_MS = 120_000;

const DRIVE_CLASS = opClass("browser", "user-drive");

/** How a wait for the hand-back ended. */
export type DriveWaitOutcome = "released" | "timeout" | "aborted";

/** Input that is the user working the page; a pointer merely passing over it is not. */
const DRIVING_INPUT: ReadonlySet<BrowserPaneUserInput["kind"]> = new Set([
  "click",
  "down",
  "wheel",
  "key",
  "text",
  "paste",
  "composition"
]);

export class BrowserPaneDrive {
  private takenAt: number | undefined;
  /** The user drove since the agent last asked: the page is not what it read. */
  private changed = false;
  private readonly waiters = new Set<(outcome: DriveWaitOutcome) => void>();

  constructor(private readonly onChange: () => void) {}

  get driving(): boolean {
    return this.takenAt !== undefined;
  }

  /** The user takes the page. Returns whether anything changed. */
  take(): boolean {
    if (this.driving) return false;
    this.takenAt = Date.now();
    this.changed = true;
    this.onChange();
    return true;
  }

  /** The user hands the page back: waiting calls go on. Returns whether anything changed. */
  release(): boolean {
    if (this.takenAt === undefined) return false;
    recordDuration(DRIVE_CLASS, Date.now() - this.takenAt, "ok");
    this.takenAt = undefined;
    this.wake("released");
    this.onChange();
    return true;
  }

  /** The run stopped or the pane closed: nobody drives, and waiting calls do not go on. */
  reset(): void {
    const was = this.driving;
    this.takenAt = undefined;
    this.changed = false;
    this.wake("aborted");
    if (was) this.onChange();
  }

  /** Whether the user drove since the last call; asking clears it. */
  consumeChange(): boolean {
    const { changed } = this;
    this.changed = false;
    return changed;
  }

  /** The user's first driving input while the agent acts takes the page (never while picking an element). */
  noteInput(
    event: BrowserPaneUserInput,
    context: { agentActing: boolean; picking: boolean }
  ): void {
    if (context.agentActing && !context.picking && DRIVING_INPUT.has(event.kind)) this.take();
  }

  /**
   * Wait until the user hands the page back, for at most the learned deadline
   * and until `signal` aborts. Resolves at once when nobody drives.
   */
  untilReleased(signal?: AbortSignal): Promise<DriveWaitOutcome> {
    if (signal?.aborted) return Promise.resolve("aborted");
    if (!this.driving) return Promise.resolve("released");
    const deadline = resolveDeadline(DRIVE_CLASS, failOpenBounds(DRIVE_WAIT_PRIOR_MS));
    return new Promise<DriveWaitOutcome>((resolve) => {
      const finish = (outcome: DriveWaitOutcome): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.waiters.delete(finish);
        if (outcome === "timeout") recordDuration(DRIVE_CLASS, deadline.ms, "timeout");
        resolve(outcome);
      };
      const onAbort = (): void => finish("aborted");
      const timer = setTimeout(() => finish("timeout"), deadline.ms);
      timer.unref?.();
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiters.add(finish);
    });
  }

  private wake(outcome: DriveWaitOutcome): void {
    for (const finish of [...this.waiters]) finish(outcome);
  }
}
