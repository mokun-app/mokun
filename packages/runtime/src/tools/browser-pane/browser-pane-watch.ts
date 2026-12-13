/**
 * Whether a client watches a browser pane: from the moment a frame poll
 * starts until `graceMs` after the last one ended (`BROWSER_PANE_WATCH_GRACE_MS`).
 * There is no show / hide message to lose — a client that quits, crashes or
 * switches chats simply stops polling, and the pane becomes unwatched.
 */

export class BrowserPaneWatch {
  private watched = false;
  /** Frame polls in flight. */
  private polls = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private readonly graceMs: number,
    private readonly onChange: (watched: boolean) => void
  ) {}

  get isWatched(): boolean {
    return this.watched;
  }

  /** A frame poll started. */
  begin(): void {
    if (this.disposed) return;
    this.polls += 1;
    this.clearTimer();
    if (!this.watched) this.set(true);
  }

  /** A frame poll ended (answered, timed out or abandoned). */
  end(): void {
    this.polls = Math.max(0, this.polls - 1);
    if (this.polls > 0 || this.disposed) return;
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.polls === 0 && this.watched) this.set(false);
    }, this.graceMs);
    this.timer.unref?.();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private set(watched: boolean): void {
    this.watched = watched;
    this.onChange(watched);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
