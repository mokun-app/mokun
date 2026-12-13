/**
 * Whether the generating stage (`DesignGeneratingStage`) covers the preview.
 * From a send until the page has painted there is one continuous visual: the
 * stage never gives way to a blank frame, and it leaves only once the frame has
 * a document on screen (`DesignPreviewFrame`'s `onUp`). A page that was opened
 * on its own, with no turn running, never shows it.
 */

export interface StageInput {
  /** A turn is writing in the design's chat and nothing else (the board) stands in the slot. */
  working: boolean;
  /** The stage covered the preview a moment ago. */
  held: boolean;
  /** The frame has an address to load (the draft or the page). */
  hasPage: boolean;
  /** The frame has a document on screen. */
  pageUp: boolean;
  /** The page cannot be shown: the reason replaces the stage. */
  failed: boolean;
}

export function stageHeld(input: StageInput): boolean {
  if (input.failed || input.pageUp) return false;
  // The turn may end before the page is up: the stage waits for it.
  return input.working || (input.held && input.hasPage);
}
