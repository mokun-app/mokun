/**
 * BrowserPaneHost — one persistent, visible browser per chat session. The
 * agent drives it over many tool calls; clients display the CDP screencast
 * frames (`nextFrame`, a long poll) and forward the user's input, which runs
 * strictly in arrival order. Chromium launches lazily on the first navigation
 * and closes after an idle period while unwatched (`BrowserPaneLifecycle`).
 */

import type { Page } from "playwright";
import {
  clickTarget,
  pressKey,
  scrollPage,
  type PageHistoryDirection,
  type PaneSnapshotOptions,
  typeIntoTarget,
  waitOnPage,
  type PaneActionOutcome
} from "./browser-pane-actions.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
import type { BrowserPaneLogEntry, BrowserPaneNetworkEntry } from "./browser-pane-log-entries.js";
import { resolveBrowserPaneEngine, type BrowserPaneEngine } from "./browser-pane-engine.js";
import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { BrowserPaneAgentActivity } from "./browser-pane-activity.js";
import { runAgentAction, type PaneAgentActionParts } from "./browser-pane-agent-action.js";
import { BrowserPaneDrive } from "./browser-pane-drive.js";
import { BrowserPaneIntentTracker } from "./browser-pane-intent.js";
import { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import { BrowserPaneUserTools } from "./browser-pane-user-tools.js";
import { BrowserPaneFavicons } from "./browser-pane-favicons.js";
import { BrowserPaneVisits } from "./browser-pane-visits.js";
import { BrowserPanePicker } from "./browser-pane-picker.js";
import type { BrowserPanePrompt, BrowserPanePromptAnswer } from "./browser-pane-prompts.js";
import {
  answerPanePrompt,
  routeUserInput,
  type PaneUserInputParts
} from "./browser-pane-user-input.js";
import { BrowserPaneLifecycle } from "./browser-pane-lifecycle.js";
import {
  openPaneAddress,
  stepPaneHistory,
  type BrowserPaneNavigateOptions,
  type PaneNavigationHooks,
  type PaneNavigationParts
} from "./browser-pane-navigation.js";
import { BrowserPaneAgentReads } from "./browser-pane-agent-reads.js";
import { BrowserPaneDownloads } from "./browser-pane-downloads.js";
import { BrowserPaneTabs } from "./browser-pane-tabs.js";
import { waitBudgetMs } from "./browser-pane-wait.js";
import { BrowserPaneInteractions } from "./browser-pane-interactions.js";
import type { BrowserPaneZoomOptions } from "./browser-pane-zoom.js";
import { BrowserWorkflowRecorder } from "./browser-pane-workflows.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { createThrottledNotifier } from "./browser-pane-screencast.js";
import {
  BROWSER_PANE_IDLE_CLOSE_MS,
  type BrowserPaneActionResult,
  type BrowserPaneActor,
  type BrowserPaneClickOptions,
  type BrowserPaneFrame,
  type BrowserPaneHostOptions,
  type BrowserPaneInputOutcome,
  type BrowserPanePickResult,
  type BrowserPaneState,
  type BrowserPaneTarget,
  type BrowserPaneUserInput
} from "./browser-pane-types.js";
import { BrowserPaneLocalFiles } from "./browser-pane-local-files.js";
import {
  paneResult,
  paneStateOf,
  refreshPaneSession,
  shownPaneUrl,
  type PaneLogRead,
  type PaneScreenshot
} from "./browser-pane-host-state.js";

export * from "./browser-pane-types.js";
export type { BrowserPaneEvaluateResult } from "./browser-pane-evaluate.js";
export type { BrowserPaneLogEntry, BrowserPaneNetworkEntry } from "./browser-pane-log-entries.js";
export {
  formatPickedElementReference,
  type PickedElement,
  type PickedElementReference
} from "./browser-pane-pick-reference.js";
export { normalizeBrowserPaneUrl } from "./browser-pane-url.js";
export { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
export { clampBrowserPaneDisplay } from "./browser-pane-display.js";

const STATE_NOTIFY_INTERVAL_MS = 250; // @provenance design state-change notifications are throttled to four per second

export class BrowserPaneHost {
  private readonly life: BrowserPaneLifecycle;
  private readonly localFiles = new BrowserPaneLocalFiles();
  private lastAction: BrowserPaneState["lastAction"];
  private readonly picker = new BrowserPanePicker();
  /** Agent page opens while the pane was unwatched (`BrowserPaneState.revealSeq`). */
  private revealSeq = 0;
  /** User input and picks, one at a time in arrival order. */
  private readonly input = new BrowserPaneInputLane();
  /** The agent's page actions, one at a time in call order; each is bounded, so none holds the lane for ever. */
  private readonly agentLane = new BrowserPaneInputLane();
  private readonly reads = new BrowserPaneAgentReads({
    session: () => this.life.require(),
    shownUrl: (session) => this.shownUrl(session),
    lane: this.agentLane
  });
  private readonly notify: ReturnType<typeof createThrottledNotifier>;
  /** The shared cookie profile this pane signs in with (none in incognito chats). */
  readonly cookies: BrowserPaneCookieJar | undefined;
  private readonly unsubscribeCookies: () => void;
  /** Live `browserDeveloperMode` setting (`BrowserPaneHostOptions.developerMode`). */
  private readonly developerModeOf: (() => boolean) | undefined;
  private readonly searchTemplateOf: (() => string) | undefined;
  /** The workflow recording in progress (see `browser-pane-workflows.ts`). */
  readonly recorder = new BrowserWorkflowRecorder();
  /** hover, drag, set_value, find and viewport emulation. */
  readonly interactions = new BrowserPaneInteractions({
    act: (run) => this.act(run),
    session: () => this.life.require()
  });
  /** Files the pages download, saved into the chat's folder (`browser-pane-downloads.ts`). */
  readonly downloads: BrowserPaneDownloads;
  /** New, selected and closed tabs. */
  private readonly tabs = new BrowserPaneTabs({
    live: () => this.life.live(),
    ensure: () => this.life.ensure(),
    arm: () => this.life.arm(),
    navigate: (url, actor, options) => this.navigate(url, actor, options),
    refresh: (session) => refreshPaneSession(session, this.notify),
    record: (actor, label) => this.record(actor, label),
    notify: () => this.notify(),
    result: (session, fields) => paneResult(this.localFiles, session, fields)
  });
  private readonly guard: BrowserPaneNetworkGuard;
  /** Where the browser comes from: the pane's own Chromium or the user's Chrome. */
  readonly engine: BrowserPaneEngine;
  /** Whether the agent is acting (`BrowserPaneState.agentActing`). */
  private readonly activity = new BrowserPaneAgentActivity(() => this.notify());
  /** What the agent is about to do and where (`BrowserPaneState.agentIntent`). */
  private readonly intent = new BrowserPaneIntentTracker(() => this.notify());
  /** Whether the user drives; the agent's page calls wait for the hand-back. */
  readonly drive = new BrowserPaneDrive(() => this.notify());
  /** The pages this pane visited; persistent for the project unless the chat is incognito. */
  readonly visits: BrowserPaneVisits;
  /** The user's stop, find in page, zoom, address suggestions and area pick. */
  readonly tools: BrowserPaneUserTools;
  /** What the navigation, agent-action and user-input functions work on. */
  private readonly parts: PaneNavigationParts & PaneAgentActionParts & PaneUserInputParts;
  private readonly navigationHooks: PaneNavigationHooks;

  constructor(options: BrowserPaneHostOptions = {}) {
    this.engine = resolveBrowserPaneEngine(options);
    this.visits = new BrowserPaneVisits(options.recentPages);
    const favicons = new BrowserPaneFavicons(this.visits, () => this.notify());
    this.tools = new BrowserPaneUserTools({
      live: () => this.life.live(),
      lane: this.input,
      shownUrl: (session) => this.shownUrl(session),
      visits: this.visits,
      picker: this.picker,
      arm: () => this.life.arm(),
      notify: () => this.notify()
    });
    this.downloads = new BrowserPaneDownloads({
      folder: () => options.downloadFolder?.(),
      onChange: () => this.notify()
    });
    this.guard = new BrowserPaneNetworkGuard(
      options.resolveHost,
      () => this.notify(),
      () => this.life.live()?.prompts,
      this.engine.capabilities.answersCertificateErrors
    );
    const listener = options.onStateChange;
    this.notify = createThrottledNotifier(() => listener?.(), STATE_NOTIFY_INTERVAL_MS);
    this.cookies = options.cookies;
    this.life = new BrowserPaneLifecycle({
      engine: this.engine,
      idleCloseMs: Math.max(1_000, options.idleCloseMs ?? BROWSER_PANE_IDLE_CLOSE_MS),
      guard: this.guard,
      cookies: options.cookies,
      shownUrl: (session) => this.shownUrl(session),
      onChange: () => this.changed(),
      notify: () => this.notify(),
      onPage: (page) => {
        this.downloads.watch(page);
        this.intent.watch(page);
        if (this.engine.capabilities.drawsPageUi) favicons.watch(page);
      },
      onGone: () => {
        this.picker.active = false;
        this.notify();
      },
      close: () => this.close()
    });
    this.parts = {
      localFiles: this.localFiles,
      guard: this.guard,
      life: this.life,
      downloads: this.downloads,
      activity: this.activity,
      agentLane: this.agentLane,
      input: this.input,
      intent: this.intent,
      picker: this.picker,
      drive: this.drive,
      recorder: this.recorder
    };
    this.navigationHooks = {
      reveal: () => {
        this.revealSeq += 1;
      },
      record: (actor, label) => this.record(actor, label),
      notify: () => this.notify()
    };
    this.developerModeOf = options.developerMode;
    this.searchTemplateOf = options.searchTemplate;
    this.unsubscribeCookies = this.cookies?.subscribe(() => this.notify()) ?? (() => undefined);
  }

  /** Whether the agent may use the pane's DevTools actions (`console`, `network`, `evaluate`). */
  developerMode(): boolean {
    return this.developerModeOf?.() ?? false;
  }

  /** The dialog holding the active page's scripts, even behind an older file / select prompt. */
  blockingPrompt(): BrowserPanePrompt | null {
    const session = this.life.live();
    return session ? session.prompts.blocking(session.page) : null;
  }

  isOpen(): boolean {
    return this.life.live() !== null;
  }

  /** The user lent at least one of the open tabs (only in a browser Mokun borrows). */
  holdsBorrowedTab(): boolean {
    return this.life.live()?.holdsBorrowedTab ?? false;
  }

  /** A client polls the frames (or did within `BROWSER_PANE_WATCH_GRACE_MS`). */
  isWatched(): boolean {
    return this.life.isWatched;
  }

  state(): BrowserPaneState | null {
    const session = this.life.live();
    if (!session) return null;
    return paneStateOf(session, {
      url: this.shownUrl(session),
      viewport: session.viewport,
      picking: this.picker.active,
      revealSeq: this.revealSeq,
      lastAction: this.lastAction,
      cookies: this.cookies,
      certificate: this.guard.certificates.warningFor(session.page),
      agentActing: this.activity.acting,
      intent: this.intent,
      drive: this.drive,
      downloads: this.downloads.list(),
      faviconOf: (url) => this.visits.faviconOf(url)
    });
  }

  // ── navigation (agent or user) ────────────────────────────────────────────

  navigate(
    url: string,
    actor: BrowserPaneActor,
    options: BrowserPaneNavigateOptions = {}
  ): Promise<BrowserPaneActionResult> {
    return this.tracked(actor, () =>
      openPaneAddress(this.parts, this.navigationHooks, url, actor, options, this.searchTemplateOf)
    );
  }

  /** The user accepts the certificate warning of the active tab (`BrowserPaneState.certificate`) and opens the page. */
  async proceedCertificate(): Promise<BrowserPaneActionResult> {
    const session = this.life.live();
    const url = session && this.guard.certificates.proceed(session.page);
    if (!url) {
      return paneResult(this.localFiles, session, {
        ok: false,
        error: "There is no certificate warning."
      });
    }
    return this.navigate(url, "user");
  }

  dismissCertificate(): void {
    const session = this.life.live();
    if (!session) return;
    session.loadErrors.clear(session.page);
    this.guard.certificates.dismiss(session.page);
  }

  back(actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.history(actor, "back");
  }

  forward(actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.history(actor, "forward");
  }

  reload(actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.history(actor, "reload");
  }

  // ── tabs (the agent acts on the active one) ───────────────────────────────

  /** A new tab, made active; opens `url` when given (the first tab launches the browser). */
  newTab(
    url: string | undefined,
    actor: BrowserPaneActor,
    options: BrowserPaneNavigateOptions = {}
  ): Promise<BrowserPaneActionResult> {
    return this.tabs.open(url, actor, options);
  }

  selectTab(id: string, actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.tabs.select(id, actor, "select");
  }

  closeTab(id: string, actor: BrowserPaneActor): Promise<BrowserPaneActionResult> {
    return this.tabs.select(id, actor, "close");
  }

  // ── agent actions ─────────────────────────────────────────────────────────

  snapshot(
    options: PaneSnapshotOptions = {}
  ): Promise<{ url: string; title: string; snapshot: string }> {
    return this.activity.track(() => this.reads.snapshot(options));
  }

  click(
    target: BrowserPaneTarget,
    options?: BrowserPaneClickOptions
  ): Promise<BrowserPaneActionResult> {
    return this.act((page, session) => clickTarget(page, target, session.viewport, options));
  }

  type(
    target: BrowserPaneTarget | undefined,
    text: string,
    options: { submit?: boolean; clear?: boolean } = {}
  ): Promise<BrowserPaneActionResult> {
    return this.act((page, { viewport }) => typeIntoTarget(page, target, text, options, viewport));
  }

  press(key: string): Promise<BrowserPaneActionResult> {
    return this.act((page) => pressKey(page, key));
  }

  scroll(options: {
    deltaY?: number;
    target?: BrowserPaneTarget;
  }): Promise<BrowserPaneActionResult> {
    return this.act((page, session) => scrollPage(page, options, session.viewport));
  }

  readText(
    options: { maxChars?: number } = {}
  ): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
    return this.activity.track(() => this.reads.text(options.maxChars));
  }

  /** CSS-px sized, like the coordinates the agent clicks with (the page renders at 2×). */
  screenshot(zoom?: BrowserPaneZoomOptions): Promise<PaneScreenshot> {
    return this.activity.track(() => this.reads.screenshot(zoom));
  }

  waitFor(options: { text?: string; ms?: number }): Promise<BrowserPaneActionResult> {
    return this.act((page) => waitOnPage(page, options), waitBudgetMs(options));
  }

  // ── diagnostics (active tab) ──────────────────────────────────────────────

  consoleLog(): Promise<PaneLogRead<BrowserPaneLogEntry>> {
    return this.activity.track(() => this.reads.log((session) => session.consoleEntries()));
  }

  networkLog(): Promise<PaneLogRead<BrowserPaneNetworkEntry>> {
    return this.activity.track(() => this.reads.log((session) => session.networkEntries()));
  }

  evaluate(expression: string): Promise<BrowserPaneEvaluateResult> {
    return this.activity.track(() => this.reads.evaluate(expression));
  }

  // ── pane ──────────────────────────────────────────────────────────────────

  /** One user input event, after the ones before it (`BrowserPaneInputLane`). */
  userInput(event: BrowserPaneUserInput): Promise<BrowserPaneInputOutcome> {
    return routeUserInput(this.parts, event, () => this.notify());
  }

  /** The user's answer to the page prompt the pane shows (`BrowserPaneState.prompt`). */
  answerPrompt(
    id: string,
    answer: BrowserPanePromptAnswer
  ): Promise<{ ok: boolean; error?: string }> {
    return answerPanePrompt(this.life, id, answer);
  }

  /** Start / stop the user's element picking on the active tab. */
  setPicking(picking: boolean): Promise<{ ok: boolean; error?: string }> {
    return this.tools.setPicking(picking);
  }

  /** Pick the element at a viewport point (after queued moves) and end picking. */
  pickElementAt(x: number, y: number): Promise<BrowserPanePickResult> {
    return this.tools.pickElementAt(x, y);
  }

  /** The client's pane size. */
  resize(viewport: { width: number; height: number; deviceScaleFactor?: number }): Promise<void> {
    return this.life.resize(viewport);
  }

  /** The next frame newer than `afterSeq` (see `BrowserPaneLifecycle.nextFrame`). */
  nextFrame(
    afterSeq: number,
    options: { waitMs?: number; signal?: AbortSignal } = {}
  ): Promise<BrowserPaneFrame | null> {
    return this.life.nextFrame(afterSeq, options);
  }

  async close(): Promise<void> {
    const session = this.life.release();
    this.lastAction = undefined;
    this.drive.reset();
    this.picker.active = false;
    this.guard.reset();
    this.downloads.close();
    if (session) await session.close();
    this.notify();
  }

  async dispose(): Promise<void> {
    this.life.stop();
    this.unsubscribeCookies();
    await this.close();
    this.engine.dispose?.();
    await this.localFiles.close();
    this.notify.cancel();
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private act(
    run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>,
    budgetMs?: number
  ): Promise<BrowserPaneActionResult> {
    return runAgentAction(this.parts, this.navigationHooks, run, budgetMs);
  }

  /** `work` counts as the agent acting when `actor` is the agent. */
  private tracked<T>(actor: BrowserPaneActor, work: () => Promise<T>): Promise<T> {
    return actor === "agent" ? this.activity.track(work) : work();
  }

  /** The page changed: remember where it is for the address suggestions, and tell the clients. */
  private changed(): void {
    const session = this.life.live();
    if (session) this.visits.note(this.shownUrl(session), session.title);
    this.notify();
  }

  private history(
    actor: BrowserPaneActor,
    direction: PageHistoryDirection
  ): Promise<BrowserPaneActionResult> {
    return this.tracked(actor, () =>
      stepPaneHistory(this.parts, this.navigationHooks, actor, direction)
    );
  }

  private shownUrl(session: BrowserPanePageSession): string {
    return shownPaneUrl(this.localFiles, session);
  }

  private record(actor: BrowserPaneActor, label: string): void {
    this.lastAction = { actor, label, at: Date.now() };
    this.notify();
  }
}
