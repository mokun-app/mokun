/**
 * The pane's browser life: the launch, the idle close, who watches and the
 * screencast frames they poll. Polling the frames (`nextFrame`, a long poll)
 * is what makes the pane WATCHED (`BROWSER_PANE_WATCH_GRACE_MS`): the
 * screencast runs while someone looks, and a client that quits or switches
 * chats simply stops asking.
 */

import type { Page } from "playwright";
import { conciseError } from "./browser-pane-actions.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import { clampBrowserPaneDisplay, type BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import { BrowserPaneIdleClose } from "./browser-pane-idle-close.js";
import { BrowserPaneLauncher } from "./browser-pane-launcher.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { BrowserPaneFrameStore, type BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";
import { NO_PAGE_ERROR } from "./browser-pane-tabs.js";
import {
  BROWSER_PANE_DEFAULT_VIEWPORT,
  BROWSER_PANE_WATCH_GRACE_MS,
  type BrowserPaneFrame
} from "./browser-pane-types.js";
import { BrowserPaneWatch } from "./browser-pane-watch.js";

export interface BrowserPaneLifecycleDeps {
  engine: BrowserPaneEngine;
  idleCloseMs: number;
  guard: BrowserPaneNetworkGuard;
  cookies: BrowserPaneCookieJar | undefined;
  /** The address a frame is stamped with. */
  shownUrl: (session: BrowserPanePageSession) => string;
  /** The page changed (url, title, loading, history). */
  onChange: () => void;
  notify: () => void;
  /** A tab of the session opened (every tab, the first included). */
  onPage: (page: Page) => void;
  /** The browser died or its last tab closed: what hangs on the page ends. */
  onGone: () => void;
  /** The pane is closed by the idle timer. */
  close: () => Promise<void>;
}

export class BrowserPaneLifecycle {
  private readonly launcher: BrowserPaneLauncher;
  private readonly frames = new BrowserPaneFrameStore();
  private readonly watch = new BrowserPaneWatch(BROWSER_PANE_WATCH_GRACE_MS, (watched) => {
    void this.applyWatched(watched);
  });
  /** The client's pane size: the page's CSS viewport. */
  private display: BrowserPaneDisplay = {
    viewport: { ...BROWSER_PANE_DEFAULT_VIEWPORT },
    deviceScaleFactor: 1
  };
  private readonly idle: BrowserPaneIdleClose;

  constructor(private readonly deps: BrowserPaneLifecycleDeps) {
    this.idle = new BrowserPaneIdleClose(deps.idleCloseMs, {
      isLive: () => this.live() !== null || this.launcher.isLaunching,
      isVisible: () => this.watch.isWatched,
      close: deps.close
    });
    this.launcher = new BrowserPaneLauncher({
      engine: deps.engine,
      display: () => this.display,
      guard: deps.guard,
      cookies: deps.cookies,
      onChange: deps.onChange,
      onFrame: (frame) => this.handleFrame(frame),
      onPage: deps.onPage,
      onGone: () => {
        this.frames.clear();
        this.idle.clear();
        deps.onGone();
      },
      onStarted: async (started) => {
        if (this.watch.isWatched) await started.setVisible(true);
        this.idle.arm();
      }
    });
  }

  /** A client polls the frames (or did within `BROWSER_PANE_WATCH_GRACE_MS`). */
  get isWatched(): boolean {
    return this.watch.isWatched;
  }

  live(): BrowserPanePageSession | null {
    return this.launcher.live();
  }

  /** The live session, kept from idle-closing; throws when no page is open. */
  require(): BrowserPanePageSession {
    const session = this.live();
    if (!session) throw new Error(NO_PAGE_ERROR);
    this.idle.arm();
    return session;
  }

  /** Launch the browser when it is not running. */
  ensure(): Promise<BrowserPanePageSession> {
    return this.launcher.ensure();
  }

  /** Keep the browser from idle-closing for another quiet period. */
  arm(): void {
    this.idle.arm();
  }

  /** The client's pane size. */
  async resize(viewport: {
    width: number;
    height: number;
    deviceScaleFactor?: number;
  }): Promise<void> {
    this.display = clampBrowserPaneDisplay(viewport);
    const session = this.live();
    if (session) await session.setDisplay(this.display);
    this.deps.notify();
  }

  /**
   * The next frame newer than `afterSeq`, waiting up to `waitMs` for one
   * (also while no page is open — the first frame of a new page answers).
   * Every call keeps the pane watched; reading a frame lets Chromium paint
   * the next one.
   */
  async nextFrame(
    afterSeq: number,
    options: { waitMs?: number; signal?: AbortSignal } = {}
  ): Promise<BrowserPaneFrame | null> {
    this.watch.begin();
    try {
      const frame = await this.frames.next(afterSeq, options.waitMs ?? 0, options.signal);
      const session = this.live();
      if (!session) return null;
      if (frame) session.ackFrame();
      return frame;
    } finally {
      this.watch.end();
    }
  }

  /** Let go of the browser and the frames; the caller closes the returned session. */
  release(): BrowserPanePageSession | null {
    this.idle.clear();
    const session = this.launcher.release();
    this.frames.clear();
    return session;
  }

  /** No new launch, no more watching. */
  stop(): void {
    this.launcher.dispose();
    this.watch.dispose();
  }

  /** The screencast runs while watched; an unwatched browser may idle-close. */
  private async applyWatched(watched: boolean): Promise<void> {
    const session = this.live();
    try {
      if (session) await session.setVisible(watched);
    } catch (error) {
      console.warn(
        `[browser-pane] screencast ${watched ? "start" : "stop"} failed: ${conciseError(error)}`
      );
    }
    this.idle.arm();
    this.deps.notify();
  }

  /** Frames wake the long poll only; they never change the pane state. */
  private handleFrame(frame: BrowserPaneCapturedFrame): void {
    const session = this.live();
    if (!session) return;
    this.frames.push({ ...frame, url: this.deps.shownUrl(session), title: session.title });
  }
}
