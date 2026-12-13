/**
 * Tracks whether stored `reasoning_content` is still replayable as-is.
 *
 * That field is a per-family channel, not a portable one. Once a session has
 * spoken to two different reasoning families, replaying it verbatim is wrong for
 * at least one of them — so from that point the stored chains ride as ordinary
 * assistant content, wrapped for whoever is listening now.
 *
 * Demotion is sticky: flipping back on a return to the first family would
 * rewrite the prefix a second time for no gain.
 */

import { reasoningFamilyKey } from "../dialect/demoted-thinking.js";

export class ReasoningDemotionTracker {
  #lastFamily: string | undefined;
  #active = false;

  /** True once the session has crossed reasoning families. */
  get active(): boolean {
    return this.#active;
  }

  /**
   * Record the model a request is going to. Returns true when the render cache
   * must be invalidated.
   *
   * That is EVERY family change once demotion is in play, not only the first:
   * demotion is sticky, but the wrapper is chosen for whoever is listening now,
   * so a switch back still has to re-render the chains in the new family's
   * thinking form.
   */
  observeModel(modelId: string): boolean {
    const family = reasoningFamilyKey(modelId);
    const changed = Boolean(this.#lastFamily) && this.#lastFamily !== family;
    if (changed) this.#active = true;
    this.#lastFamily = family;
    return changed;
  }
}
