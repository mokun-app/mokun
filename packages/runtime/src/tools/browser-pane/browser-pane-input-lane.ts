/**
 * The user's input to a browser pane, one event at a time in arrival order
 * (a move never overtakes a wheel; picks and picker toggles queue the same
 * way). While a page dialog is up the page takes no input, so events are
 * dropped; the event that OPENS one does not return until the user answers,
 * so the lane moves on as soon as the dialog shows (or after the action
 * timeout) instead of waiting behind it. The lane remembers where the user's
 * input left the pointer, so a wheel at that spot skips its move. A copy or
 * cut answers with the page's selection for the client's clipboard.
 *
 * A pressed pointer button is always released (`BrowserPaneGestures`): when the
 * page or the tab changes under it, a dialog opens, an agent action moves the
 * pointer, or no `up` arrives for `GESTURE_IDLE_RELEASE_MS`.
 */

import type { Page } from "playwright";
import {
  conciseError,
  dispatchUserInput,
  paneDeadlineMs,
  type PanePointer
} from "./browser-pane-actions.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { copyFromPage, focusTakesText } from "./browser-pane-clipboard.js";
import { BrowserPaneGestures } from "./browser-pane-gesture.js";
import type { BrowserPanePicker } from "./browser-pane-picker.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneInputOutcome, BrowserPaneUserInput } from "./browser-pane-types.js";

/**
 * How long a pressed button may be held without a new pointer event before
 * the lane lets go of it: a client that lost its `up` (crash, dropped
 * connection) must not leave the page in a drag. A held pointer that is
 * still keeps sending nothing, so this is the longest deliberate hold.
 * @provenance design
 */
const GESTURE_IDLE_RELEASE_MS = 30_000;

export class BrowserPaneInputLane {
  private chain: Promise<void> = Promise.resolve();
  private pointer: { page: Page; at: PanePointer } | null = null;
  private readonly gestures = new BrowserPaneGestures();
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;

  /** Run `work` after everything queued before it. */
  inOrder<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work);
    this.chain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  /** Something else moves the pointer (an agent action): a held button is let go first. */
  forgetPointer(): Promise<void> {
    this.pointer = null;
    return this.gestures.heldOn ? this.releaseGesture() : Promise.resolve();
  }

  /** Let go of the held pointer button, in input order. */
  releaseGesture(): Promise<void> {
    return this.inOrder(() => this.letGo());
  }

  private async letGo(): Promise<void> {
    clearTimeout(this.releaseTimer);
    await this.gestures.release();
  }

  /** A button stays held only while the client keeps talking. */
  private armRelease(): void {
    clearTimeout(this.releaseTimer);
    if (!this.gestures.heldOn) return;
    this.releaseTimer = setTimeout(() => void this.releaseGesture(), GESTURE_IDLE_RELEASE_MS);
    this.releaseTimer.unref?.();
  }

  /** One user event on the session's active tab; `onPickEnded` when Escape ended picking. */
  async dispatch(
    session: BrowserPanePageSession,
    picker: BrowserPanePicker,
    event: BrowserPaneUserInput,
    onPickEnded: () => void
  ): Promise<BrowserPaneInputOutcome> {
    if (session.prompts.blocking(session.page)) {
      this.gestures.markStale();
      return {};
    }
    session.noteUserInput();
    const page = session.page;
    if (this.gestures.isStale || (this.gestures.heldOn && this.gestures.heldOn !== page)) {
      await this.letGo();
    }
    const pointer = this.pointer?.page === page ? this.pointer.at : null;
    const outcome: BrowserPaneInputOutcome = {};
    try {
      const done = await session.untilBlocked(
        (async () => {
          const releasing = event.kind === "up" && this.gestures.heldOn === page;
          const picked = releasing ? "passed" : await picker.input(session, event);
          if (picked === "ended") onPickEnded();
          if (picked !== "passed") return pointer;
          if (event.kind === "copy" || event.kind === "cut") {
            outcome.text = await copyFromPage(page, event.kind);
            return pointer;
          }
          const at = await dispatchUserInput(page, event, pointer, this.gestures);
          if (event.kind === "click" || event.kind === "up") {
            const editable = await focusTakesText(page).catch((error: unknown) => {
              noteSuppressedError("browser-pane-input-lane.focusTakesText", error, "probe");
              return undefined;
            });
            if (editable !== undefined) outcome.editable = editable;
          }
          return at;
        })(),
        { timeoutMs: paneDeadlineMs("action") }
      );
      if (!done.settled && done.reason === "dialog") this.gestures.markStale();
      this.pointer = done.settled && done.value ? { page, at: done.value } : null;
      if (!done.settled && done.reason === "timeout") {
        console.warn(`[browser-pane] user ${event.kind} input still pending; moving on`);
      }
    } catch (error) {
      this.pointer = null;
      console.warn(`[browser-pane] user ${event.kind} input failed: ${conciseError(error)}`);
    }
    this.armRelease();
    return outcome;
  }
}
