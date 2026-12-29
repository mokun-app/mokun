/** A turn's whole thoughts, which the light wire cuts to a preview (`bodiesDeferred`). */

import { overlayHydratedSteps } from "../../../tauri-gui/src/features/chat/use-turn-hydration.js";
import { railSignature } from "../../../tauri-gui/src/features/chat/turn-timeline-segments.js";
import {
  readTurnPresentation,
  type TurnPresentationView
} from "../../../tauri-gui/src/domain/presentation.js";
import { isRecord } from "../../../tauri-gui/src/domain/is-record.js";

import { forDisplay } from "../runtime/sanitize.js";

export class TurnBodies {
  private readonly loaded = new Map<string, TurnPresentationView>();
  /** The rail each turn was last asked for: a turn that grew since is asked again. */
  private readonly asked = new Map<string, string>();

  constructor(
    private readonly fetch: (turnId: string) => Promise<unknown>,
    private readonly redraw: () => void
  ) {}

  /** Starts loading what the wire cut, once per state of the turn. */
  want(turn: TurnPresentationView): void {
    const rail = railSignature(turn.steps);
    if (!turn.bodiesDeferred || this.asked.get(turn.turnId) === rail) return;
    this.asked.set(turn.turnId, rail);
    void this.fetch(turn.turnId).then(
      (result) => {
        const row = isRecord(result) && isRecord(result.turn) ? result.turn : {};
        const full = readTurnPresentation(forDisplay(row.turnPresentation));
        if (full?.turnId !== turn.turnId) return;
        this.loaded.set(turn.turnId, full);
        this.redraw();
      },
      () => {} // The preview stays on screen.
    );
  }

  /** The turn with every step that is loaded in the state it is shown in. */
  of(turn: TurnPresentationView): TurnPresentationView {
    const full = this.loaded.get(turn.turnId);
    return full ? overlayHydratedSteps(turn, full) : turn;
  }
}
