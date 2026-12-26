/**
 * The screencast of whichever tab is active: it follows the tab switches and
 * runs while a client has the pane visible.
 */

import type { CDPSession } from "playwright";
import { BrowserPaneScreencast, type BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";
import type { BrowserPaneViewport } from "./browser-pane-types.js";

export class BrowserPaneActiveScreencast {
  private screencast: BrowserPaneScreencast | undefined;
  private visible = false;

  constructor(
    private readonly onFrame: (frame: BrowserPaneCapturedFrame) => void,
    private readonly maxFrameSize: () => BrowserPaneViewport
  ) {}

  /** A tab's screencast is set up (running or not). */
  get isAttached(): boolean {
    return this.screencast !== undefined;
  }

  get isRunning(): boolean {
    return this.screencast?.isRunning ?? false;
  }

  /** Stream the tab behind `cdp`. */
  async attach(cdp: CDPSession): Promise<void> {
    this.screencast = new BrowserPaneScreencast(cdp, (frame) => this.onFrame(frame));
    if (this.visible) await this.screencast.start(this.maxFrameSize());
  }

  /** The current screencast, let go of; the caller detaches it. */
  take(): BrowserPaneScreencast | undefined {
    const current = this.screencast;
    this.screencast = undefined;
    return current;
  }

  async detach(): Promise<void> {
    if (this.screencast) await this.screencast.detach();
    this.screencast = undefined;
  }

  async setVisible(visible: boolean): Promise<void> {
    this.visible = visible;
    if (!this.screencast) return;
    if (visible) await this.screencast.start(this.maxFrameSize());
    else await this.screencast.stop();
  }

  /** Frames follow the viewport by themselves; only a new scale bound restarts. */
  async restart(): Promise<void> {
    if (this.visible && this.screencast) await this.screencast.start(this.maxFrameSize());
  }

  /** A client read the latest frame. */
  ack(): void {
    this.screencast?.ack();
  }
}
