/**
 * Public shapes of the browser pane: one persistent Chromium page per chat
 * session that the agent drives and the user watches (CDP screencast frames).
 */

import type { ChromeEngineOptions } from "./chrome-extension/extension-engine.js";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type {
  BrowserPaneDownload,
  BrowserPaneDownloadFolder,
  BrowserPaneDownloadNote
} from "./browser-pane-downloads.js";
import type { BrowserPaneEngine, BrowserPaneEngineKind } from "./browser-pane-engine.js";
import type { PickedElement } from "./browser-pane-pick-reference.js";
import type { BrowserPanePrompt } from "./browser-pane-prompts.js";
import type { RecentPagesStore } from "./browser-pane-recent-pages.js";

export type BrowserPaneActor = "agent" | "user";

export interface BrowserPaneViewport {
  width: number;
  height: number;
}

/** One tab of the pane's browser; `active` is the one shown and driven. */
export interface BrowserPaneTab {
  id: string;
  title: string;
  url: string;
  active: boolean;
  /** The tab's renderer crashed: `reload` reopens it at the same address. */
  crashed?: true;
  /** The site's icon: a `data:` URL of a raster image of at most 8 KB; absent until known (`browser-pane-favicons.ts`). */
  favicon?: string;
}

/** The shell task of this chat that serves the address a page failed to load from (`browser-pane-dev-task.ts`). */
export interface BrowserPaneDevTask {
  taskId: string;
  /** The command it runs, secret-shaped strings redacted. */
  command: string;
  status: "running" | "exited";
  /** How it ended; absent while it runs or when it ended by a signal. */
  exitCode?: number;
  signal?: string;
  /** Last non-empty output lines, oldest first, bounded and redacted. */
  log: string[];
}

/**
 * A failed navigation: the address (token values redacted), a readable reason and Chromium's error name when it gave one.
 * `task` is set, by `browserPaneClientState`, when the address is one of this chat's dev servers.
 */
export interface BrowserPaneLoadError {
  url: string;
  message: string;
  code?: string;
  task?: BrowserPaneDevTask;
}

export type BrowserPaneCertificateKind = "untrusted" | "hostname" | "expired" | "other";

/** A navigation Chromium refused over its TLS certificate; only the user may proceed (`browserPaneNavigate`). */
export interface BrowserPaneCertificateWarning {
  /** The refused address, token values redacted. */
  url: string;
  /** Host (and port when not the default) the certificate was presented for. */
  host: string;
  kind: BrowserPaneCertificateKind;
  /** Chromium's error name, e.g. `ERR_CERT_AUTHORITY_INVALID`. */
  code: string;
  /** False for errors no user may accept (a revoked certificate). */
  canProceed: boolean;
}

export interface BrowserPaneState {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** The CSS-px viewport the page renders at: the pane's size, or the emulated one (`emulation`). */
  viewport: BrowserPaneViewport;
  /** The active tab is shown as another device or color scheme (`viewport` action); the user resets it with `browserPaneNavigate` `resetEmulation`. */
  emulation?: BrowserPaneEmulationStatus;
  /** Open tabs in order (at least one while a page is open). */
  tabs: BrowserPaneTab[];
  /** The user is picking an element: hover highlights, a click picks (`browserPanePick`). */
  picking?: boolean;
  /**
   * What the active tab asks of the browser's own UI — a dialog, passkey,
   * dropdown list or file chooser (`browser-pane-prompts.ts`). Clients show it
   * as a small window; the user answers with `browserPanePrompt`.
   */
  prompt?: BrowserPanePrompt;
  /**
   * The active tab's navigation stopped at an untrusted certificate: clients
   * show the warning in place of the page; the user answers with
   * `browserPaneNavigate` `proceedUnsafe` or `dismissWarning`.
   */
  certificate?: BrowserPaneCertificateWarning;
  /**
   * Bumps when the agent opens a page while no client watches the pane: clients
   * open the pane for this chat when it rises (the agent shows what it does).
   */
  revealSeq?: number;
  /**
   * The newest action. `ageMs` is how long ago it ran by the runtime's clock
   * when this state was built (omitted once it is old): clients add the time
   * since they received the state instead of comparing `at` with their own
   * clock, which a remote client's skew would break.
   */
  lastAction?: { actor: BrowserPaneActor; label: string; at: number; ageMs?: number };
  /** The agent is running a page action or read right now. */
  agentActing?: true;
  /** The tab the agent works in (its active one) while `agentActing`; clients badge it. */
  agentTabId?: string;
  /**
   * What the agent is about to do and where, published once its target is
   * resolved and before the action runs (the action is never held back).
   * Absent once the next action starts without a target, the page navigates,
   * another tab becomes active, or the intent is old.
   */
  agentIntent?: BrowserPaneAgentIntent;
  /**
   * The user drives the page ("Selbst steuern"): the agent's next page call waits
   * until `browserPaneDrive` `release`. Set by `take` or by the user's first
   * click, key or scroll while the agent acts.
   */
  userDriving?: true;
  /** The page zoom of the active tab as a factor (1.25 = 125 %); absent at 100 %. */
  zoom?: number;
  /**
   * The active tab's main-frame navigation failed (an unreachable host, a
   * refused address, a network-guard refusal); cleared by the next committed
   * page. A crashed tab shows as `tabs[].crashed` instead.
   */
  loadError?: BrowserPaneLoadError;
  /**
   * Sign-ins from the user's own browsers (`browserPaneCookies`): `offer` =
   * ask now (the user never answered), `available` = from the pane's menu.
   * Absent where the pane keeps no shared cookies (incognito chats).
   */
  cookieImport?: "offer" | "available";
  /**
   * Files the pages of this chat's browser downloaded, oldest first, bounded
   * (`browser-pane-downloads.ts`); absent until the first download.
   */
  downloads?: BrowserPaneDownload[];
  /**
   * How often the active tab's console / network log changed; absent while it is empty.
   * A client with the DevTools drawer open asks `browserPaneDevtools` again when it rises.
   */
  logRevision?: number;
  /**
   * The runtime holds a "before" of the active page at the device it is shown
   * as (taken when the agent first wrote a file in a turn; per chat, never in
   * an incognito chat). `at` is when, in ms since epoch. The clients offer
   * Vorher / Nachher then and ask `browserPaneCompareBefore`. Added where the
   * chat is known (`browserPaneClientState`), never by the host.
   */
  baseline?: { at: number; device: "desktop" | "mobile" | "tablet" | "custom" };
}

export type BrowserPaneFrameMime = "image/jpeg" | "image/png";

export interface BrowserPaneFrame {
  seq: number;
  /** JPEG while the page moves, one PNG once it is still. */
  mime: BrowserPaneFrameMime;
  /** Raw image bytes (device pixels). */
  image: Buffer;
  /** CSS px — the viewport input coordinates are in, not the image's pixel size. */
  width: number;
  height: number;
  url: string;
  title: string;
}

export type BrowserPaneTarget = {
  /** Element ref from the newest snapshot of the tab (`e12`, `f1e7` in a frame). */
  ref?: string;
  role?: string;
  name?: string;
  text?: string;
  selector?: string;
  x?: number;
  y?: number;
  nth?: number;
};

/** What a click does beyond a plain left click (the `browser` tool's `options`). */
export interface BrowserPaneClickOptions {
  button?: "left" | "right" | "middle";
  /** 1 click, 2 double, 3 triple. */
  count?: number;
  /** Keys held during the click (Playwright names: Shift, Control, Alt, Meta). */
  modifiers?: readonly string[];
}

/** What `set_value` writes: text or an option label, a checkbox / switch state, several options. */
export type BrowserPaneFieldValue = string | boolean | readonly string[];

/** An area of the viewport in CSS px. */
export interface BrowserPaneRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What an agent intent does to its target. */
export type BrowserPaneIntentVerb = "click" | "type" | "hover" | "drag" | "scroll" | "select";

/** `BrowserPaneState.agentIntent`. Rectangles are viewport CSS px; a point target has width and height 0. */
export interface BrowserPaneAgentIntent {
  /** Rises with every intent; a client plays each seq once. */
  seq: number;
  verb: BrowserPaneIntentVerb;
  rect: BrowserPaneRegion;
  /** `drag`: where the pointer is carried to. */
  to?: BrowserPaneRegion;
  /** 1-based position in a batch or an Ablauf replay; only where the total is known. */
  step?: { index: number; total: number };
  /** How long ago it was published, by the runtime's clock when this state was built. */
  ageMs: number;
  /** The tab it belongs to. */
  tabId?: string;
}

/** A device / appearance the page is shown in (`viewport` action); `fit` returns to the pane's own size. */
export interface BrowserPaneEmulation {
  preset?: "mobile" | "tablet" | "desktop" | "fit";
  width?: number;
  height?: number;
  colorScheme?: "light" | "dark";
}

/**
 * What the active tab is shown as (`BrowserPaneState.emulation`); absent keys
 * follow the pane. `device`, `width` and `height` always come together.
 */
export interface BrowserPaneEmulationStatus {
  device?: "mobile" | "tablet" | "custom";
  /** CSS px the page renders at, the space input coordinates are in. */
  width?: number;
  height?: number;
  colorScheme?: "light" | "dark";
}

export type BrowserPanePointerButton = "left" | "right" | "middle";

/** Where and how the pointer acts: a press, a release or a whole click. */
interface BrowserPanePointerEvent {
  x: number;
  y: number;
  button?: BrowserPanePointerButton;
  /** 1 click, 2 double, 3 triple. */
  clickCount?: number;
  /** Keys held with the pointer (Shift, Control, Alt, Meta). */
  modifiers?: string[];
}

export type BrowserPaneUserInput =
  | ({ kind: "click" } & BrowserPanePointerEvent)
  /** Press a button: moves until the matching `up` drag, so selecting, sliders and drag and drop work. */
  | ({ kind: "down" } & BrowserPanePointerEvent)
  | ({ kind: "up" } & BrowserPanePointerEvent)
  | { kind: "move"; x: number; y: number }
  | { kind: "wheel"; x: number; y: number; deltaX: number; deltaY: number }
  /** Playwright key names, e.g. "Enter", "Meta+a". */
  | { kind: "key"; key: string; modifiers?: string[] }
  /** Typed text: short text goes in as key presses (a page's key handlers see it), long text is inserted. */
  | { kind: "text"; text: string }
  /** An input method's composition in progress (marked text, e.g. Japanese): replaces the previous one. */
  | { kind: "composition"; text: string; selectionStart?: number; selectionEnd?: number }
  /** The composition ended with `text` committed. */
  | { kind: "compositionEnd"; text: string }
  /** The text the client read from its own clipboard; the page sees a paste. */
  | { kind: "paste"; text: string }
  /** The client's copy / cut: answered with the page's selection (cut also deletes it). */
  | { kind: "copy" }
  | { kind: "cut" };

/** The user inputs that act on the page itself (copy / cut answer the client instead). */
export type BrowserPanePageInput = Exclude<
  BrowserPaneUserInput,
  { kind: "copy" } | { kind: "cut" }
>;

/**
 * What the pane answers a user input with: the page's selection for copy / cut,
 * and after a click whether the focus now takes typed text — a touch client
 * raises its keyboard for it.
 */
export interface BrowserPaneInputOutcome {
  text?: string;
  editable?: boolean;
}

/** The tabs an action opened or closed: where the agent is now. */
export interface BrowserPaneTabChange {
  /** Tabs open after the action. */
  count: number;
  activeTab: string;
  url: string;
  opened?: number;
  closed?: number;
}

/** Uncaught page exceptions during an action (visible without developer mode). */
export interface BrowserPanePageErrors {
  count: number;
  /** First line of the first exception's message. */
  first: string;
}

export interface BrowserPaneActionResult {
  ok: boolean;
  url: string;
  title: string;
  detail?: string;
  error?: string;
  /** Present when the action opened or closed a tab or switched the active one. */
  tabChange?: BrowserPaneTabChange;
  /** Present when the page threw during the action. */
  pageErrors?: BrowserPanePageErrors;
  /** Present when a download started during the action. */
  downloads?: BrowserPaneDownloadNote[];
}

export type BrowserPanePickResult =
  | { ok: true; element: PickedElement; url: string; title: string }
  | { ok: false; error: string };

export interface BrowserPaneHostOptions {
  /**
   * Where the browser comes from: the pane's own headless Chromium (default), the
   * user's Chrome through the Mokun extension (`"chrome"`, wired by `chromeEngine`),
   * or a ready engine object.
   */
  engine?: BrowserPaneEngineKind | BrowserPaneEngine;
  /** What the `"chrome"` engine connects with (profiles, pairing store, opener). */
  chromeEngine?: ChromeEngineOptions;
  onStateChange?: () => void;
  /** Close the browser after this long without use while no client watches it. Default 30 min. */
  idleCloseMs?: number;
  /** The runtime's shared cookie profile; without one every launch starts signed out. */
  cookies?: BrowserPaneCookieJar;
  /**
   * Live `browserDeveloperMode` setting. When it returns true the agent may use
   * the pane's DevTools actions (`console`, `network`, `evaluate`); false keeps
   * them off. Read per call, so toggling the setting takes effect at once.
   */
  developerMode?: () => boolean;
  /**
   * Live search template of the chosen engine (`resolveBrowserSearchTemplate`).
   * Read per address, so changing the engine applies to the next search; absent
   * means the address bar does not search.
   */
  searchTemplate?: () => string;
  /** Where this chat's downloads are saved; without it the pane refuses downloads. */
  downloadFolder?: () => BrowserPaneDownloadFolder | undefined;
  /** Where this pane's visits persist for its project; absent in an incognito chat. */
  recentPages?: RecentPagesStore;
  /** Test seam: the DNS lookup behind the network guard. */
  resolveHost?: (hostname: string) => Promise<string[]>;
}

export const BROWSER_PANE_DEFAULT_VIEWPORT: BrowserPaneViewport = { width: 1280, height: 800 };
/**
 * Smallest / largest viewport side in CSS px: the pane's size is clamped to it,
 * an emulated size outside it is refused.
 * @provenance contract
 */
export const BROWSER_PANE_MIN_VIEWPORT_SIDE = 200;
// @provenance contract
export const BROWSER_PANE_MAX_VIEWPORT_SIDE = 4_000;
/**
 * Priors of the learned pane timeouts (`withPaneDeadline`): used until samples exist, and the floor.
 * @provenance prior
 */
export const BROWSER_PANE_ACTION_TIMEOUT_MS = 5_000;
// @provenance prior
export const BROWSER_PANE_NAVIGATION_TIMEOUT_MS = 20_000;
export const BROWSER_PANE_IDLE_CLOSE_MS = 30 * 60_000; // @provenance design an unused pane browser is closed after 30 minutes
/**
 * A pane is watched while a client polls its frames (`nextFrame`) and for this
 * long after the last poll ended. Clients re-ask within 500 ms of an answer
 * (their background pause); four times that absorbs a slow hop. A client that
 * quits, crashes or switches chats stops polling — no hide message to lose.
 * @provenance derived
 */
export const BROWSER_PANE_WATCH_GRACE_MS = 2_000;
