/**
 * Idle prompt-fork gate — mechanism for background LLM work that must preserve
 * the chat KV/prompt-cache prefix on a shared local endpoint.
 *
 * Class of failure this retires: alien short-prompt jobs (model titles, etc.) that allocate a new cache entry and evict the warm multi-GB chat prefix.
 *
 * Rules:
 *   - At most one fork in flight (sequential).
 *   - Abort in-flight work when the user submits again.
 *   - Callers supply a chat-stable prefix + one ephemeral nudge (never a new system).
 */

export class IdlePromptForkGate {
  private controller: AbortController | null = null;
  private generation = 0;

  /** Cancel any in-flight fork (e.g. user started generating again). */
  abortInFlight(): void {
    this.generation += 1;
    this.controller?.abort();
    this.controller = null;
  }

  /**
   * Run exclusive fork work. Aborts any previous job first. Returns undefined
   * if this generation was aborted before or during the run.
   */
  async runExclusive<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    this.abortInFlight();
    const controller = new AbortController();
    const gen = this.generation;
    this.controller = controller;
    try {
      const result = await fn(controller.signal);
      if (controller.signal.aborted || gen !== this.generation) return undefined;
      return result;
    } catch (error) {
      if (controller.signal.aborted || gen !== this.generation) return undefined;
      throw error;
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }
}
