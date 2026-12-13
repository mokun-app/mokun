/**
 * Takes the "before" of the page in the pane when the agent writes a file for
 * the first time in a turn. The owner that knows a turn's first write is the
 * checkpoint run (one per submit): it announces it (`onFirstWriteOfRun`), this
 * module listens. The capture runs on its own, after the write was announced
 * and never awaited by it; a failure is noted and ignored. Only the active tab
 * is read: another tab would have to be brought to the front first.
 */

import type { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { BrowserPaneBaselines } from "./browser-pane-baselines.js";
import { baselineKey } from "./browser-pane-baselines.js";
import type { PaneCapture } from "./browser-pane-capture.js";

/** What the capture needs of the pane (`BrowserPaneHost`). */
export interface BaselinePane {
  isOpen(): boolean;
  tools: { capturePage(): Promise<PaneCapture | null> };
}

export interface BaselineCaptureDeps {
  pane: BaselinePane;
  /** The chat's store at the root the chat works in now. */
  store: () => BrowserPaneBaselines;
  now?: () => number;
}

/** Store the active page's baseline; resolves when done and never rejects. */
export async function captureActivePageBaseline(deps: BaselineCaptureDeps): Promise<void> {
  try {
    if (!deps.pane.isOpen()) return;
    const capture = await deps.pane.tools.capturePage();
    if (!capture) return;
    const key = baselineKey(capture.url, capture.device);
    if (!key) return;
    const { url, title, device, viewport, style, png } = capture;
    deps.store().save({
      key,
      url,
      title,
      device,
      viewport,
      style,
      png,
      at: (deps.now ?? Date.now)()
    });
  } catch (error) {
    noteSuppressedError("browser-pane-baseline-trigger.capture", error, "best-effort");
  }
}

/** Capture once per turn, on the turn's first write; the returned function stops listening. */
export function captureBaselinesOnFirstWrite(
  checkpoints: Pick<CheckpointManager, "onFirstWriteOfRun">,
  deps: BaselineCaptureDeps
): () => void {
  return checkpoints.onFirstWriteOfRun(() => {
    void captureActivePageBaseline(deps);
  });
}
