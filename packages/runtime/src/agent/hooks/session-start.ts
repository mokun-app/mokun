/** When a conversation's SessionStart hooks are due, and what they are told. */

/** Why the model's context is new: what a SessionStart hook is told as `source`. */
export type SessionStartSource = "startup" | "resume" | "clear" | "compact";

export interface DueSessionStart {
  source: SessionStartSource;
  /** The names a hook's matcher may have picked for it. */
  matcher: SessionStartSource | SessionStartSource[];
}

export class SessionStartClock {
  private pending: "first" | "clear" | null = "first";

  /** `/clear` emptied the conversation: its next message starts it anew. */
  noteCleared(): void {
    this.pending = "clear";
  }

  /** The message that raised the start never reached the model: the next one raises it again. */
  repeat(): void {
    this.pending ??= "first";
  }

  /**
   * The start this message raises, once. A reopened chat counts as both resumed
   * and started: what the hooks told it was not stored, so one that skips
   * `resume` has to tell it again.
   */
  take(hasHistory: boolean): DueSessionStart | undefined {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return undefined;
    if (pending === "clear") return { source: "clear", matcher: "clear" };
    return hasHistory
      ? { source: "resume", matcher: ["resume", "startup"] }
      : { source: "startup", matcher: "startup" };
  }
}
