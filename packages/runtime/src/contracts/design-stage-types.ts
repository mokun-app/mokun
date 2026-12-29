import type { TurnStepSnapshot } from "./presentation-types.js";

/**
 * Which of the three steps of making a design a live turn is in. A design project's turn only, and
 * only while it is live: never stored.
 */
export interface DesignStagePresentation {
  /** `prepare`: no page written yet; `write`: a page is being written; `check`: its render is checked, repairs included. */
  stage: "prepare" | "write" | "check";
  /** A page of this design existed before the turn. */
  change: boolean;
}

/** What the live rail asks, with its own steps, for the field to carry. */
export type DesignStageSource = (steps: readonly TurnStepSnapshot[]) => {
  designStage?: DesignStagePresentation;
};
