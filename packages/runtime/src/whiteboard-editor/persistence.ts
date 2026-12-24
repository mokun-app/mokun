/**
 * Autosave. Every document change saves ~1 s later through the host, from the
 * revision the editor started with. If the board changed meanwhile (Mokun
 * wrote it, or another window), the host answers with the newer board; the
 * editor merges three-way — per id, mine kept on real conflicts — and saves
 * again. External-change notices pull the same way. `dispose` ends it all:
 * no timer, listener, retry, or merge outlives the editor.
 */

import { mergeWhiteboard3, sameWhiteboard } from "../whiteboard/whiteboard-merge3.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { EditorContext } from "./context.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

// Debounce: each edit re-arms the timer, so a burst of edits is one save.
// @provenance design
const AUTOSAVE_MS = 1100;
const RETRY_MS = 5000;

export class Persistence {
  private timer = 0;
  private saving: Promise<boolean> | undefined;
  private again = false;
  private disposed = false;
  private readonly unsubscribe: Array<() => void> = [];

  /** `signal`: the editor's lifetime — listeners on shared targets end with it. */
  constructor(
    private readonly context: EditorContext,
    signal: AbortSignal
  ) {
    this.unsubscribe.push(
      context.store.subscribe((state, change) => {
        if (change === "spec" && state.dirty && !state.readOnly) this.schedule();
      })
    );
    const external = context.host.onExternalChange?.(() => void this.pull());
    if (external) this.unsubscribe.push(external);
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "hidden" && context.store.state.dirty) void this.saveNow();
      },
      { signal }
    );
    signal.addEventListener("abort", () => this.dispose(), { once: true });
  }

  /**
   * The editor is gone. A save already on the wire finishes, but nothing
   * follows it: no retry, no merge into the dead editor, no new save.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.timer);
    for (const stop of this.unsubscribe.splice(0)) stop();
  }

  private schedule(delay = AUTOSAVE_MS): void {
    window.clearTimeout(this.timer);
    if (this.disposed) return;
    this.timer = window.setTimeout(() => void this.saveNow(), delay);
  }

  async saveNow(): Promise<void> {
    await this.run();
  }

  /** Save until nothing is left, or until the host does not take a save. */
  async flush(): Promise<void> {
    // With no save under way the first one starts before this returns to the caller.
    let taken = this.saving ? await this.saving : true;
    while (taken && !this.disposed && this.context.store.state.dirty) taken = await this.run();
  }

  /** One save, or the one under way; false when the board did not reach the host. */
  private async run(): Promise<boolean> {
    window.clearTimeout(this.timer);
    if (this.disposed) return false;
    if (this.saving) {
      this.again = true;
      return this.saving;
    }
    this.saving = this.save(true).finally(() => {
      this.saving = undefined;
      if (this.again) {
        this.again = false;
        if (this.context.store.state.dirty) void this.saveNow();
      }
    });
    return this.saving;
  }

  private async save(retry: boolean): Promise<boolean> {
    const store = this.context.store;
    const state = store.state;
    if (state.readOnly || !state.dirty) return false;
    const spec = state.spec;
    store.set({ saveStatus: "saving", saveMessage: undefined });
    let result;
    try {
      result = await this.context.host.save(spec, state.baseRevision);
    } catch (error) {
      result = { ok: false as const, error: unknownErrorMessage(error) };
    }
    if (this.disposed) return false;
    if (result.ok) {
      const unchanged = store.state.spec === spec;
      store.set({
        base: spec,
        baseRevision: result.revision ?? store.state.baseRevision,
        dirty: !unchanged,
        saveStatus: unchanged ? "saved" : "dirty"
      });
      if (!unchanged) this.schedule();
      return true;
    }
    if ("conflict" in result && result.conflict) {
      this.absorb(result.spec, result.revision);
      return retry ? this.save(false) : false;
    }
    store.set({ saveStatus: "error", saveMessage: "Not saved — retrying" });
    this.schedule(RETRY_MS);
    return false;
  }

  /** Take a newer saved board into the editor (merge when there are local edits). */
  private absorb(theirs: WhiteboardSpec, revision: string | undefined): void {
    const store = this.context.store;
    const state = store.state;
    if (!state.dirty) {
      store.replaceSpec(theirs, {
        base: theirs,
        baseRevision: revision,
        dirty: false,
        saveStatus: "saved"
      });
      return;
    }
    if (sameWhiteboard(theirs, state.base)) {
      store.set({ baseRevision: revision });
      return;
    }
    const merged = mergeWhiteboard3(state.base, state.spec, theirs);
    store.replaceSpec(merged.spec, {
      base: theirs,
      baseRevision: revision,
      dirty: true,
      saveStatus: "dirty",
      conflicts: merged.conflicts
    });
    if (merged.conflicts.length === 0) store.toast("Merged Mokun's changes");
  }

  /** The host says the saved board changed: fetch and absorb it. */
  async pull(): Promise<void> {
    if (this.disposed) return;
    const latest = await this.context.host.load?.();
    if (
      this.disposed ||
      !latest ||
      (latest.revision && latest.revision === this.context.store.state.baseRevision)
    )
      return;
    this.absorb(latest.spec, latest.revision);
    if (this.context.store.state.dirty) this.schedule();
  }
}
