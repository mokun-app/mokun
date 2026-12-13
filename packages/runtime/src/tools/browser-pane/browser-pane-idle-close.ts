/**
 * Closes a pane's browser after a quiet period while no client shows it.
 * Every agent or user action re-arms the timer; a visible pane re-arms it
 * when it fires, so only a hidden, untouched browser closes.
 */

import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface BrowserPaneIdleCloseHooks {
  /** A browser is running or starting. */
  isLive(): boolean;
  isVisible(): boolean;
  close(): Promise<void>;
}

export class BrowserPaneIdleClose {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly ms: number,
    private readonly hooks: BrowserPaneIdleCloseHooks
  ) {}

  /** (Re)start the quiet period; a no-op without a browser. */
  arm(): void {
    this.clear();
    if (!this.hooks.isLive()) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.hooks.isVisible()) {
        this.arm();
        return;
      }
      void this.hooks.close().catch((error: unknown) => {
        console.warn(`[browser-pane] idle close failed: ${unknownErrorMessage(error)}`);
      });
    }, this.ms);
    this.timer.unref?.();
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
