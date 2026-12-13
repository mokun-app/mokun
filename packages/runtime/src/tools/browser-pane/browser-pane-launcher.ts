/**
 * Owns the pane's one browser: launches it on demand (concurrent callers share
 * one launch), hands out the live session, and drops it when the browser dies
 * or the pane closes. A close or a disconnect that lands while a launch is in
 * flight is caught when the launch finishes, so no dead session is ever kept.
 */

import type { Page } from "playwright";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { BrowserPaneDisplay } from "./browser-pane-display.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { BrowserPanePageSession } from "./browser-pane-page-session.js";
import type { BrowserPaneCapturedFrame } from "./browser-pane-screencast.js";

export interface BrowserPaneLauncherDeps {
  engine: BrowserPaneEngine;
  display: () => BrowserPaneDisplay;
  guard: BrowserPaneNetworkGuard;
  cookies: BrowserPaneCookieJar | undefined;
  onChange: () => void;
  onFrame: (frame: BrowserPaneCapturedFrame) => void;
  /** A tab of the session opened (every tab, the first included). */
  onPage: (page: Page) => void;
  /** The live session ended by itself (the browser died or its last tab closed). */
  onGone: () => void;
  /** A session just started and is current. */
  onStarted: (session: BrowserPanePageSession) => Promise<void>;
}

export class BrowserPaneLauncher {
  private current: BrowserPanePageSession | null = null;
  private launching: Promise<BrowserPanePageSession> | null = null;
  private generation = 0;
  private disposed = false;

  constructor(private readonly deps: BrowserPaneLauncherDeps) {}

  get isLaunching(): boolean {
    return this.launching !== null;
  }

  live(): BrowserPanePageSession | null {
    return this.current && !this.current.isClosed ? this.current : null;
  }

  async ensure(): Promise<BrowserPanePageSession> {
    if (this.disposed) throw new Error("The browser has been shut down for this session.");
    const live = this.live();
    if (live) return live;
    if (this.launching) return this.launching;
    const generation = this.generation;
    let launched: BrowserPanePageSession | undefined;
    const launching = BrowserPanePageSession.launch(
      this.deps.engine,
      this.deps.display(),
      {
        onChange: this.deps.onChange,
        onFrame: this.deps.onFrame,
        onPage: this.deps.onPage,
        onClosed: () => this.gone(launched)
      },
      { guard: this.deps.guard, ...(this.deps.cookies ? { cookies: this.deps.cookies } : {}) }
    );
    this.launching = launching;
    let started: BrowserPanePageSession;
    try {
      started = await launching;
      launched = started;
    } finally {
      if (this.launching === launching) this.launching = null;
    }
    if (generation !== this.generation || this.disposed) {
      await started.close();
      throw new Error("The browser was closed while starting.");
    }
    // A disconnect during the launch reached `onClosed` before `launched` was set.
    if (started.isClosed) throw new Error("The browser stopped while starting.");
    this.current = started;
    await this.deps.onStarted(started);
    return started;
  }

  /** Forget the session and any launch in flight; the caller closes the returned session. */
  release(): BrowserPanePageSession | null {
    this.generation += 1;
    const session = this.current;
    this.current = null;
    this.launching = null;
    return session;
  }

  dispose(): void {
    this.disposed = true;
  }

  private gone(session: BrowserPanePageSession | undefined): void {
    if (!session || this.current !== session) return;
    this.current = null;
    this.deps.onGone();
  }
}
