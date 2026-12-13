/**
 * The one headless page every render service opens (warm-session browser,
 * pooled under `RENDER_POOL_KEY`), and the one owner of what a model-written
 * page cannot do while it renders. Pages are offline: every request that is not
 * inline (`data:` / `about:` / `blob:`) or host-served is aborted, so rendering
 * never phones home or reads local files. A page written by the model opts into
 * the viewer's network policy instead (`network`, see `render-network.ts`).
 * Whatever the network option, the route layer is not the only wall: sockets
 * (WebSocket, WebRTC) and service workers bypass request interception, so they
 * are closed, removed or blocked for every render, and an overall deadline
 * closes the context of a page that never lets a call return.
 */

import { acquireWarmBrowser, releaseWarmBrowser } from "./warm-session.js";
import {
  createRenderNetwork,
  viewerRequestPolicy,
  type RenderNetwork,
  type UnavailableAsset,
  type ViewerRequestPolicy
} from "./render-network.js";
import { failOpenBounds } from "../../utils/deadline.js";
import {
  describeCut,
  opClass,
  startLearnedDeadline,
  type LearnedDeadlineSpec,
  type LearnedRun
} from "../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

const RENDER_POOL_KEY = "mokun-render-export";
const RENDER_TIMEOUT_MS = 30_000;
const RENDER_DEADLINE_MS = 120_000; // @provenance prior
/** For a job that films or encodes frame by frame. */
export const LONG_RENDER_DEADLINE_MS = 30 * 60_000;
const FONTS_READY_BOUND_MS = 2_500;

/**
 * Learned overall deadline of one render kind (`pdf`, `screenshot`, `inspect` …):
 * a render that misses it is reported or skipped, never fatal, so the cap is
 * the fail-open one. `priorMs` is the kind's former fixed deadline.
 */
export function renderDeadline(kind: string, priorMs = RENDER_DEADLINE_MS): LearnedDeadlineSpec {
  return { key: opClass("render", kind), ...failOpenBounds(priorMs) };
}

/** UDP never leaves the machine for a peer connection (the init script removes the API; this is the second wall). */
const RENDER_LAUNCH_ARGS = ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"];

/** Runs in every frame before the page's own scripts. */
const NO_PEER_CONNECTIONS_SCRIPT = `(() => {
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel"]) {
    try { Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false }); } catch { /* already locked */ }
  }
})()`;

type Browser = Awaited<ReturnType<typeof acquireWarmBrowser>>["browser"];
type Context = Awaited<ReturnType<Browser["newContext"]>>;
type Page = Awaited<ReturnType<Context["newPage"]>>;
/** A render page (Playwright), for callers that drive it through `withArtifactPage`. */
export type RenderPage = Page;

/**
 * A host-served asset for the offline page (never the network, never a page-chosen local path).
 * Null: not this server's address. An `UnavailableAsset` answers an address the
 * server owns but has no file for: the page gets an error status, the report a missing file.
 */
export type AssetServer = (
  url: string
) => { body: Buffer; contentType: string } | UnavailableAsset | null;

export interface RenderPageOptions {
  deviceScaleFactor?: number;
  width?: number;
  height?: number;
  javaScript?: boolean;
  assets?: AssetServer;
  /** `true` = the viewer's network policy; a function overrides which requests it admits. */
  network?: true | ViewerRequestPolicy;
  /** The page is a live site: its requests never read or feed the bodies and host verdicts other renders share. */
  freshNetwork?: boolean;
  /** The render closes its context after this long (default 2 minutes); a long job (a video export) says how long it needs. */
  deadlineMs?: number;
  /** A learned deadline for a render that repeats (its class names the render kind); wins over `deadlineMs`. */
  learn?: LearnedDeadlineSpec;
}

/** The render passed its deadline and its context was closed. */
export class RenderDeadlineError extends Error {
  constructor(
    readonly deadlineMs: number,
    cut?: string
  ) {
    super(
      `the render did not finish within ${Math.round(deadlineMs / 1000)} s${cut ? ` (${cut})` : ""}`
    );
    this.name = "RenderDeadlineError";
  }
}

const closing = new WeakMap<Context, Promise<void>>();

/** Close a context once: the deadline and the finishing render may both ask. */
function closeContext(context: Context): Promise<void> {
  let pending = closing.get(context);
  if (!pending) {
    pending = context.close().catch((error: unknown) => {
      noteSuppressedError("render-page.close", error, "best-effort");
    });
    closing.set(context, pending);
  }
  return pending;
}

async function openRenderContext(
  browser: Browser,
  options: RenderPageOptions,
  network: RenderNetwork | null
): Promise<Context> {
  const context = await browser.newContext({
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    viewport: { width: options.width ?? 1024, height: options.height ?? 768 },
    javaScriptEnabled: options.javaScript ?? false,
    serviceWorkers: "block",
    offline: !network
  });
  try {
    await context.addInitScript(NO_PEER_CONNECTIONS_SCRIPT);
    await context.routeWebSocket(/.*/, (socket) => void socket.close());
    await context.route("**/*", (route) => {
      const url = route.request().url();
      const asset = options.assets?.(url);
      if (asset && "unavailable" in asset) {
        network?.noteUnavailable(asset, route.request().resourceType());
        return route.fulfill({ status: asset.why === "missing" ? 404 : 415, body: "" });
      }
      if (asset)
        return route.fulfill({ status: 200, body: asset.body, contentType: asset.contentType });
      if (/^(?:data|about|blob):/i.test(url)) return route.continue();
      return network ? network.handle(route) : route.abort();
    });
  } catch (error) {
    await closeContext(context);
    throw error;
  }
  return context;
}

async function untilDeadline<T>(
  work: Promise<T>,
  context: Context,
  ms: number,
  learned: LearnedRun | undefined
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void closeContext(context);
      learned?.settle("timeout");
      reject(new RenderDeadlineError(ms, learned && describeCut(learned.deadline)));
    }, ms);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function withRenderPage<T>(
  options: RenderPageOptions,
  work: (page: Page, network: RenderNetwork | null) => Promise<T>
): Promise<T | null> {
  let browser: Browser;
  try {
    ({ browser } = await acquireWarmBrowser(RENDER_POOL_KEY, RENDER_LAUNCH_ARGS));
  } catch (error) {
    console.warn(`[render-export] Chromium unavailable: ${unknownErrorMessage(error)}`);
    return null;
  }
  const network = options.network
    ? createRenderNetwork(options.network === true ? viewerRequestPolicy : options.network, {
        shared: !options.freshNetwork
      })
    : null;
  let context: Context | undefined;
  try {
    context = await openRenderContext(browser, options, network);
    const page = await context.newPage();
    page.setDefaultTimeout(RENDER_TIMEOUT_MS);
    const learned = options.learn ? startLearnedDeadline(options.learn) : undefined;
    const result = await untilDeadline(
      work(page, network),
      context,
      learned?.deadline.ms ?? options.deadlineMs ?? RENDER_DEADLINE_MS,
      learned
    );
    learned?.settle("ok");
    return result;
  } finally {
    if (context) await closeContext(context);
    releaseWarmBrowser(RENDER_POOL_KEY);
  }
}

/**
 * Wait for web fonts the page asked for (bounded, timed from the host so a
 * page that virtualizes its clock cannot stall it): a still taken earlier shows
 * the fallback face the design pack calls a defect.
 */
export async function settleFonts(page: Page): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FONTS_READY_BOUND_MS);
  });
  try {
    await Promise.race([page.evaluate("document.fonts.ready.then(() => true)"), bound]);
  } catch (error) {
    console.warn(`[render-export] fonts wait failed: ${unknownErrorMessage(error)}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Hides the deck stage's own on-screen controls (its slide counter) from a still capture of a slide. */
export const DECK_CAPTURE_CHROME_CSS = ".deck-counter{display:none!important}";

/**
 * Settle a page for a still capture: running animations and transitions
 * jump to their end state, so a screenshot or PDF never lands mid-fade (a
 * deck slide fading in from opacity 0 rendered blank). Infinite animations
 * cannot finish and keep their current frame.
 */
export const FINISH_ANIMATIONS_SCRIPT = `(() => {
  for (const animation of document.getAnimations()) {
    try { animation.finish(); } catch { /* infinite: keep the current frame */ }
  }
})()`;
