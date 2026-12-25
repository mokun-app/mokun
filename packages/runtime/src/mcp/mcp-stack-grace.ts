// ── Grace period of a released project's MCP stack ────────────────────────
// A project whose last chat ended keeps its own servers warm for a while:
// a background chat finishing, or a short pause between two sends, must not
// stop and cold-start stateful servers. The period is what the user's own
// pace says — twice the 95th percentile of how long projects stayed without a
// chat before one came back (`utils/learned-deadline.ts`) — until enough
// returns were seen, the prior applies. A project that never returns costs one
// period of idle servers, bounded by the ceiling.
import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";

const RETURN_GAP = opClass("mcp", "project-return-gap");

/**
 * Starting grace until the return gaps of enough releases are known.
 * @provenance prior
 */
const GRACE_PRIOR_MS = 120_000;
/**
 * Shortest grace: a stack never closes between two messages sent in quick succession.
 * @provenance design
 */
const GRACE_FLOOR_MS = 30_000;
/**
 * Longest grace: what idle project servers may cost, however slowly the user returns.
 * @provenance cap
 */
const GRACE_CEILING_MS = 900_000;
/**
 * Release stamps kept for projects that closed and have not returned yet.
 * @provenance cap
 */
const MAX_REMEMBERED_RELEASES = 64;

/** Timers of the stacks held warm after their last chat, and the gaps their projects were away. */
export class ReleaseGrace {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly releasedAt = new Map<string, number>();

  constructor(private readonly expire: (root: string) => void) {}

  /** `root` has no live chat: start its grace period (once). */
  hold(root: string, now: number = Date.now()): void {
    if (this.timers.has(root)) return;
    if (!this.releasedAt.has(root)) {
      this.releasedAt.set(root, now);
      if (this.releasedAt.size > MAX_REMEMBERED_RELEASES) {
        const oldest = this.releasedAt.keys().next().value;
        if (oldest !== undefined) this.releasedAt.delete(oldest);
      }
    }
    const { ms } = resolveDeadline(RETURN_GAP, {
      floorMs: GRACE_FLOOR_MS,
      ceilingMs: GRACE_CEILING_MS,
      priorMs: GRACE_PRIOR_MS
    });
    const timer = setTimeout(() => {
      this.timers.delete(root);
      this.expire(root);
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    this.timers.set(root, timer);
  }

  /** A chat of `root` is live again (or a send needs its servers): the period ends, and the gap is learned. */
  returned(root: string, now: number = Date.now()): void {
    const timer = this.timers.get(root);
    if (timer) clearTimeout(timer);
    this.timers.delete(root);
    const since = this.releasedAt.get(root);
    if (since === undefined) return;
    this.releasedAt.delete(root);
    recordDuration(RETURN_GAP, now - since, "ok");
  }

  pending(root: string): boolean {
    return this.timers.has(root);
  }

  /** Shutdown: no timer outlives the stacks. */
  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.releasedAt.clear();
  }
}
