/**
 * Browser pane projection — runtime owner
 * `packages/runtime/src/tools/browser-pane/` (one persistent Chromium page per
 * conversation, CDP screencast frames). The client decodes the
 * `browserPane` scalar and the binary frame long poll
 * (`GET /api/browser-pane/frame`, runtime `ipc/browser-pane-frame-route.ts`),
 * draws the latest JPEG / PNG frame as an inert `<img>` (CONTRACTS.md — no
 * frame, no script) and maps pointer / wheel / key input on that image back
 * to page CSS pixels.
 */

import { readBrowserPagePrompt, type BrowserPagePrompt } from "./browser-page-prompt.js";
import { readAgentIntent, type BrowserAgentIntentView } from "./browser-agent-intent.js";
import { readBrowserDevTask, type BrowserDevTaskView } from "./browser-dev-task.js";
import { readFavicon } from "./browser-favicon.js";
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

/** One tab of the pane's browser; `active` is the one shown and driven. */
export interface BrowserPaneTabView {
  id: string;
  title: string;
  url: string;
  active: boolean;
  /** The tab's renderer crashed: a reload reopens it. */
  crashed: boolean;
  /** The page's icon as a vetted `data:` image. */
  favicon?: string;
}

/** A failed main-frame navigation of the active tab. */
export interface BrowserLoadErrorView {
  url: string;
  message: string;
  code: string;
  /** The chat's task that serves this dev address (state, last log lines, restart). */
  task?: BrowserDevTaskView;
}

/** One file a page of this chat's browser downloaded. */
export interface BrowserDownloadView {
  id: string;
  name: string;
  state: "running" | "done" | "failed";
  bytes: number | null;
  path: string | null;
  error: string | null;
}

/** A navigation the browser refused over its TLS certificate (`browserPane.certificate`). */
export interface BrowserCertificateWarning {
  host: string;
  kind: "untrusted" | "hostname" | "expired" | "other";
  /** Chromium's error name, shown as is. */
  code: string;
  /** False for errors no user may accept: the page stays closed. */
  canProceed: boolean;
}

/**
 * The active tab is shown as another device or color scheme (runtime
 * `BrowserPaneEmulationStatus`); the user resets it with `resetEmulation`.
 * `device` comes with the CSS-px size; both are null for a scheme alone.
 */
export interface BrowserEmulationView {
  device: "mobile" | "tablet" | "custom" | null;
  width: number;
  height: number;
  colorScheme: "light" | "dark" | null;
}

export interface BrowserPaneView {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** The CSS-px viewport the page renders at (the emulated one while `emulation` is set). */
  viewport: { width: number; height: number };
  /** Null while the page follows the pane. */
  emulation: BrowserEmulationView | null;
  /** Open tabs in order (empty from a runtime without tabs). */
  tabs: BrowserPaneTabView[];
  /** The user is picking an element (`browserPanePick`): hover highlights, a click picks. */
  picking: boolean;
  /** Rises when the agent opens a page while no client shows the pane (0 = never). */
  revealSeq: number;
  /** `ageMs` = how old the action was when the runtime built this state (absent once old). */
  lastAction?: { actor: "agent" | "user"; label: string; at: number; ageMs?: number };
  /** The agent runs a page action right now. */
  agentActing: boolean;
  /** The tab the agent works in while it acts; the strip badges it. */
  agentTabId?: string;
  /** What the agent is about to do and where (viewport CSS px); absent once it moved on. */
  agentIntent?: BrowserAgentIntentView;
  /** The user drives ("Selbst steuern"): the agent's next page call waits for the hand-back. */
  userDriving?: true;
  /** Page zoom factor (1 = 100 %). */
  zoom: number;
  loadError: BrowserLoadErrorView | null;
  downloads: BrowserDownloadView[];
  /**
   * Sign-ins from the user's own browsers (`browserPaneCookies`): `offer` =
   * ask now, `available` = from the menu, null where the pane keeps none.
   */
  cookieImport: "offer" | "available" | null;
  /** What the active tab asks of the browser's own UI (`browserPanePrompt` answers it). */
  prompt: BrowserPagePrompt | null;
  /** The active tab stopped at an untrusted certificate; the user answers with `proceedUnsafe` / `dismissWarning`. */
  certificate: BrowserCertificateWarning | null;
  /** Rises with every console / network change of any tab; absent until the first one. */
  logRevision?: number;
  /** The runtime kept a "before" of the active page (`browserPaneCompareBefore` shows it against now). */
  baseline?: BrowserBaselineView;
}

/** When the kept "before" was taken (ms since epoch) and at which device. */
export interface BrowserBaselineView {
  at: number;
  device: "desktop" | "mobile" | "tablet" | "custom";
}

export interface BrowserFrameView {
  seq: number;
  /** `blob:` URL of the frame image — rendered by an `<img>` only. */
  src: string;
  /** CSS px (the input space); the image itself has device pixels. */
  width: number;
  height: number;
}

export type BrowserFrameMime = "image/jpeg" | "image/png";

/** One decoded frame long-poll answer before it becomes an `<img>` source. */
export interface BrowserFrameBytes {
  seq: number;
  mime: BrowserFrameMime;
  image: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

export type BrowserPointerButton = "left" | "right" | "middle";
export type BrowserKeyModifier = "Shift" | "Control" | "Alt" | "Meta";

export type BrowserPaneUserInput =
  | {
      kind: "click" | "down" | "up";
      x: number;
      y: number;
      button?: BrowserPointerButton;
      clickCount?: number;
      modifiers?: BrowserKeyModifier[];
    }
  /** Uncommitted IME text; the page shows it as a composition. */
  | { kind: "composition"; text: string; selectionStart?: number; selectionEnd?: number }
  /** The composition's end: the final text, or "" to cancel. */
  | { kind: "compositionEnd"; text: string }
  | { kind: "move"; x: number; y: number }
  | { kind: "wheel"; x: number; y: number; deltaX: number; deltaY: number }
  | { kind: "key"; key: string }
  | { kind: "text"; text: string }
  /** The system clipboard's text, read here; the page sees a paste. */
  | { kind: "paste"; text: string }
  /** Copy / cut: the runtime answers with the page's selection for the system clipboard. */
  | { kind: "copy" }
  | { kind: "cut" };

/** One saved browser workflow (`.mokun/workflows/`) for the pane's menu. */
export interface BrowserWorkflowSummaryView {
  name: string;
  stepCount: number;
  updatedAt: number;
}

/** The `workflows` list of a `browserPaneWorkflows` answer. */
export function readWorkflowSummaries(value: unknown): BrowserWorkflowSummaryView[] {
  if (!isRecord(value) || !Array.isArray(value.workflows)) return [];
  return value.workflows.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.name !== "string" || !entry.name) return [];
    return [
      {
        name: entry.name,
        stepCount: finite(entry.stepCount),
        updatedAt: finite(entry.updatedAt)
      }
    ];
  });
}

/** What "Als Ablauf speichern" came back with (`browserPaneSaveWorkflow`). */
export type BrowserSaveFlowAnswer =
  | { kind: "saved"; name: string; steps: number }
  | { kind: "exists" }
  | { kind: "failed"; reason: string };

export function readSaveFlowAnswer(value: unknown, fallback: string): BrowserSaveFlowAnswer {
  if (!isRecord(value)) return { kind: "failed", reason: fallback };
  if (value.success === true && typeof value.workflow === "string") {
    return { kind: "saved", name: value.workflow, steps: finite(value.steps) };
  }
  if (value.exists === true) return { kind: "exists" };
  return {
    kind: "failed",
    reason: typeof value.error === "string" && value.error ? value.error : fallback
  };
}

/** The `suggestions` list of a `browserPaneSuggest` answer. */
export function readBrowserSuggestions(value: unknown): { url: string; title: string }[] {
  if (!isRecord(value) || !Array.isArray(value.suggestions)) return [];
  return value.suggestions.flatMap((entry) =>
    isRecord(entry) && typeof entry.url === "string" && entry.url
      ? [{ url: entry.url, title: typeof entry.title === "string" ? entry.title : "" }]
      : []
  );
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readTab(value: unknown): BrowserPaneTabView[] {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return [];
  const favicon = readFavicon(value.favicon);
  return [
    {
      id: value.id,
      title: typeof value.title === "string" ? value.title : "",
      url: typeof value.url === "string" ? value.url : "",
      active: value.active === true,
      crashed: value.crashed === true,
      ...(favicon ? { favicon } : {})
    }
  ];
}

/** Title, else host, else "New tab" (blank page) — Swift `BrowserPaneTab.displayTitle`. */
export function browserTabTitle(tab: BrowserPaneTabView): string {
  if (tab.title) return tab.title;
  try {
    const host = new URL(tab.url).host;
    if (host) return host;
  } catch {
    // Not a URL (empty) — a blank tab.
  }
  return uiText("app.domain.browser.newTab");
}

function readLoadError(value: unknown): BrowserLoadErrorView | null {
  if (!isRecord(value) || typeof value.message !== "string") return null;
  const task = readBrowserDevTask(value.task);
  return {
    url: typeof value.url === "string" ? value.url : "",
    message: value.message,
    code: typeof value.code === "string" ? value.code : "",
    ...(task ? { task } : {})
  };
}

function readDownload(value: unknown): BrowserDownloadView[] {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return [];
  const state = value.state === "done" || value.state === "failed" ? value.state : "running";
  return [
    {
      id: value.id,
      name: value.name,
      state,
      bytes: typeof value.bytes === "number" ? value.bytes : null,
      path: typeof value.path === "string" ? value.path : null,
      error: typeof value.error === "string" ? value.error : null
    }
  ];
}

function readCertificate(value: unknown): BrowserCertificateWarning | null {
  if (!isRecord(value) || typeof value.host !== "string" || !value.host) return null;
  const kind = value.kind;
  return {
    host: value.host,
    kind: kind === "untrusted" || kind === "hostname" || kind === "expired" ? kind : "other",
    code: typeof value.code === "string" ? value.code : "",
    canProceed: value.canProceed === true
  };
}

/** "Mobile · 375×812 · Dark" — what the pane's emulation indicator reads (localized). */
export function describeBrowserEmulation(emulation: BrowserEmulationView): string {
  const device =
    emulation.device === "mobile"
      ? uiText("browser.pane.emulationMobile")
      : emulation.device === "tablet"
        ? uiText("browser.pane.emulationTablet")
        : null;
  const size = emulation.device ? `${emulation.width}×${emulation.height}` : null;
  const scheme = emulation.colorScheme
    ? uiText(
        emulation.colorScheme === "dark"
          ? "browser.pane.emulationDark"
          : "browser.pane.emulationLight"
      )
    : null;
  return [device, size, scheme].filter((part) => part !== null).join(" · ");
}

function readEmulation(value: unknown): BrowserEmulationView | null {
  if (!isRecord(value)) return null;
  const device =
    value.device === "mobile" || value.device === "tablet" || value.device === "custom"
      ? value.device
      : null;
  const colorScheme =
    value.colorScheme === "light" || value.colorScheme === "dark" ? value.colorScheme : null;
  if (!device && !colorScheme) return null;
  return { device, width: finite(value.width), height: finite(value.height), colorScheme };
}

function readBaseline(value: unknown): BrowserBaselineView | null {
  if (!isRecord(value) || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
  const device =
    value.device === "mobile" || value.device === "tablet" || value.device === "custom"
      ? value.device
      : "desktop";
  return { at: value.at, device };
}

/** The pane shows the launchpad: no page yet, or a blank new tab that is not loading. */
export function showsLaunchpad(pane: BrowserPaneView | null): boolean {
  if (!pane) return true;
  return !pane.loading && (pane.url === "" || pane.url === "about:blank");
}

export function readBrowserPane(value: unknown): BrowserPaneView | null {
  if (!isRecord(value) || typeof value.url !== "string") return null;
  const viewport = isRecord(value.viewport) ? value.viewport : {};
  const view: BrowserPaneView = {
    url: value.url,
    title: typeof value.title === "string" ? value.title : "",
    loading: value.loading === true,
    canGoBack: value.canGoBack === true,
    canGoForward: value.canGoForward === true,
    viewport: { width: finite(viewport.width, 1280), height: finite(viewport.height, 800) },
    emulation: readEmulation(value.emulation),
    tabs: Array.isArray(value.tabs) ? value.tabs.flatMap(readTab) : [],
    picking: value.picking === true,
    revealSeq: finite(value.revealSeq),
    cookieImport:
      value.cookieImport === "offer" || value.cookieImport === "available"
        ? value.cookieImport
        : null,
    prompt: readBrowserPagePrompt(value.prompt),
    certificate: readCertificate(value.certificate),
    agentActing: value.agentActing === true,
    zoom: finite(value.zoom, 1) > 0 ? finite(value.zoom, 1) : 1,
    loadError: readLoadError(value.loadError),
    downloads: Array.isArray(value.downloads) ? value.downloads.flatMap(readDownload) : []
  };
  if (typeof value.logRevision === "number") view.logRevision = value.logRevision;
  if (typeof value.agentTabId === "string" && value.agentTabId) view.agentTabId = value.agentTabId;
  const intent = readAgentIntent(value.agentIntent);
  if (intent) view.agentIntent = intent;
  if (value.userDriving === true) view.userDriving = true;
  const baseline = readBaseline(value.baseline);
  if (baseline) view.baseline = baseline;
  const action = value.lastAction;
  if (isRecord(action) && typeof action.label === "string" && typeof action.at === "number") {
    view.lastAction = {
      actor: action.actor === "user" ? "user" : "agent",
      label: action.label,
      at: action.at,
      ...(typeof action.ageMs === "number" ? { ageMs: action.ageMs } : {})
    };
  }
  return view;
}

function hasImageMagic(mime: BrowserFrameMime, image: Uint8Array): boolean {
  return mime === "image/jpeg"
    ? image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
    : image[0] === 0x89 && image[1] === 0x50 && image[2] === 0x4e && image[3] === 0x47;
}

/** One long-poll answer: the frame when a new one came, and the pane state it carries. */
export interface BrowserFrameRead {
  frame: BrowserFrameBytes | null;
  /** The runtime's pane state at answer time (null = no page open); fresher than the throttled scalar. */
  state: unknown;
}

function readFrameHead(
  frame: unknown,
  body: ArrayBuffer,
  offset: number
): BrowserFrameBytes | null {
  if (!isRecord(frame) || typeof frame.seq !== "number") return null;
  if (frame.mime !== "image/jpeg" && frame.mime !== "image/png") return null;
  const image = new Uint8Array(body, offset);
  if (image.length < 4 || !hasImageMagic(frame.mime, image)) return null;
  return {
    seq: frame.seq,
    mime: frame.mime,
    image,
    width: finite(frame.width),
    height: finite(frame.height)
  };
}

/**
 * One long-poll body — UInt32 big-endian N · N bytes JSON head
 * `{ frame, state }` · image bytes; null when the body is malformed. Only
 * JPEG / PNG bytes pass as a frame (never markup); the state travels with an
 * answer that has no new frame too.
 */
export function readBrowserFrame(body: ArrayBuffer | null): BrowserFrameRead | null {
  if (!body || body.byteLength < 4) return null;
  const headLength = new DataView(body).getUint32(0);
  if (body.byteLength < 4 + headLength) return null;
  let head: unknown;
  try {
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, headLength)));
  } catch {
    return null;
  }
  if (!isRecord(head)) return null;
  return { frame: readFrameHead(head.frame, body, 4 + headLength), state: head.state ?? null };
}

/** Where an aspect-fit, top-aligned, horizontally centered image lands in its box. */
export interface FittedImage {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function fitTopAligned(
  boxWidth: number,
  boxHeight: number,
  imageWidth: number,
  imageHeight: number
): FittedImage {
  if (boxWidth <= 0 || boxHeight <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { left: (boxWidth - width) / 2, top: 0, width, height };
}

/**
 * The CSS-px space input coordinates are in: the shown frame's own size (it is
 * what the user sees, so a click always maps through the picture it hit), else
 * the pane's viewport before the first frame. An emulated viewport smaller than
 * the pane draws letterboxed (`fitTopAligned`) and maps through the same rect.
 */
export function inputViewport(
  pane: BrowserPaneView | null,
  frame: BrowserFrameView | null
): { width: number; height: number } {
  if (frame && frame.width > 0 && frame.height > 0) {
    return { width: frame.width, height: frame.height };
  }
  return pane?.viewport ?? { width: 0, height: 0 };
}

/**
 * Box-local point → page viewport CSS pixels:
 * `x = (localX − imageLeft) · viewport.width / displayedWidth`. Null outside
 * the image (letterbox).
 */
export function toViewportPoint(
  localX: number,
  localY: number,
  image: FittedImage,
  viewport: { width: number; height: number }
): { x: number; y: number } | null {
  if (image.width <= 0 || image.height <= 0) return null;
  const dx = localX - image.left;
  const dy = localY - image.top;
  if (dx < 0 || dy < 0 || dx > image.width || dy > image.height) return null;
  return {
    x: Math.round((dx * viewport.width) / image.width),
    y: Math.round((dy * viewport.height) / image.height)
  };
}

/** Like `toViewportPoint`, but a point outside the image lands on its nearest edge (a drag that left the page still ends on it). */
export function clampedViewportPoint(
  localX: number,
  localY: number,
  image: FittedImage,
  viewport: { width: number; height: number }
): { x: number; y: number } | null {
  if (image.width <= 0 || image.height <= 0) return null;
  const x = Math.min(image.width, Math.max(0, localX - image.left));
  const y = Math.min(image.height, Math.max(0, localY - image.top));
  return toViewportPoint(image.left + x, image.top + y, image, viewport);
}

/** Wheel deltas in page CSS px (DOM line / page modes normalized; down = positive). */
export function wheelDelta(
  deltaX: number,
  deltaY: number,
  deltaMode: number,
  scale: number,
  pageHeight: number
): { deltaX: number; deltaY: number } {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? pageHeight : 1;
  return {
    deltaX: Math.round(deltaX * unit * scale),
    deltaY: Math.round(deltaY * unit * scale)
  };
}

/** Last `revealSeq` seen per chat and the chat of the last observation. */
export interface BrowserRevealMemory {
  seen: Readonly<Record<string, number>>;
  session: string | null;
}

export const INITIAL_BROWSER_REVEAL: BrowserRevealMemory = { seen: {}, session: null };

/**
 * Swift `BrowserPaneStore.observeReveal`: open the pane when the agent opened
 * a page while it was hidden (`revealSeq` rose). The first value seen after a
 * chat switch is only recorded unless it rose while the user was away — an
 * old reveal never reopens a pane the user closed.
 */
export function observeBrowserReveal(
  memory: BrowserRevealMemory,
  sessionId: string | null,
  revealSeq: number
): { memory: BrowserRevealMemory; open: boolean } {
  if (!sessionId) return { memory, open: false };
  const previous = memory.seen[sessionId];
  const seen = { ...memory.seen, [sessionId]: Math.max(revealSeq, previous ?? 0) };
  const rose = previous !== undefined ? revealSeq > previous : false;
  if (memory.session !== sessionId) {
    return { memory: { seen, session: sessionId }, open: rose };
  }
  return { memory: { seen, session: sessionId }, open: revealSeq > (previous ?? 0) };
}

const SIZE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

/** "1.5 MB" in the user's locale: the largest unit that keeps the number at 1 or more. */
export function formatDownloadSize(bytes: number): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return new Intl.NumberFormat(undefined, {
    style: "unit",
    unit: SIZE_UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit === 0 ? 0 : 1
  }).format(value);
}
