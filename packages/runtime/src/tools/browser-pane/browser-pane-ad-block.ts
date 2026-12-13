/**
 * Ad blocking for the browser pane: uBlock Origin's lists (selection in
 * `browser-pane-ad-block-lists.ts`) through the Ghostery filter engine (uBO
 * filter syntax). Network filters run on every request of the pane's context,
 * cosmetic filters (element hiding, uBO scriptlets) per frame.
 * Never filtered: the document the user or agent navigated to, and pages on the
 * user's own machine — a dev app's `.ad-slot` is their work, not an ad.
 *
 * Fails open: without lists the pane browses unfiltered. The compiled engine is
 * cached in Mokun's config dir and rebuilt from the lists once stale; a stale
 * engine keeps serving while the rebuild runs.
 */

import { mkdir, readdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { PlaywrightBlocker } from "@ghostery/adblocker-playwright";
import type { BrowserContext, Frame, Page, Request, Route } from "playwright";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { mokunConfigDir } from "../document/config-dir.js";
import { downloadFilterLists, downloadPinnedResources } from "./browser-pane-ad-block-lists.js";
import { isLocalDevUrl } from "./browser-pane-url.js";

type AdBlockModule = typeof import("@ghostery/adblocker-playwright");

/**
 * EasyList's own "Expires: 4 days" — uBO refreshes its ad lists on the same cadence.
 * @provenance external
 */
export const AD_BLOCK_ENGINE_MAX_AGE_MS = 4 * 24 * 60 * 60_000;
/** After a failed or partial list download, the next attempt waits this long. */
export const AD_BLOCK_RETRY_MS = 60 * 60_000;
/**
 * How long a launch waits for the engine; past it the pane opens unfiltered and
 * filters once it arrives. A cold build measured ~3 s (2.2 s download + 0.8 s
 * compile); a cached engine loads in ~20 ms.
 * @provenance measured
 */
const AD_BLOCK_LAUNCH_WAIT_MS = 3_000;
const CACHE_PREFIX = "ad-block-engine-";
/** Names the list source in the cache file, so a change of source rebuilds (an engine cached with remote bodies is not read). */
const LIST_SET = "ubo-lists";
/** The `!#if` tokens of uBO's lists that hold here; every other one (mobile, Safari, HTML filtering, uBO Lite) is false. */
const FILTER_LIST_ENV = new Map([["env_chromium", true]]);

export interface LoadedAdBlocker {
  blocker: PlaywrightBlocker;
  lib: AdBlockModule;
}

export interface BrowserPaneAdBlockEnginesOptions {
  cacheDir: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  maxAgeMs?: number;
}

async function loadAdBlockModule(): Promise<AdBlockModule | null> {
  try {
    return await import("@ghostery/adblocker-playwright");
  } catch (error) {
    console.warn(`[browser-pane] ad blocker unavailable: ${unknownErrorMessage(error)}`);
    return null;
  }
}

/** The compiled filter engine: one per process, cached on disk, rebuilt from the lists once stale. */
export class BrowserPaneAdBlockEngines {
  private current: LoadedAdBlocker | null = null;
  private builtAt = 0;
  private nextAttemptAt = 0;
  private loading: Promise<LoadedAdBlocker | null> | null = null;
  private rebuilding: Promise<void> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly maxAgeMs: number;

  constructor(private readonly options: BrowserPaneAdBlockEnginesOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.maxAgeMs = options.maxAgeMs ?? AD_BLOCK_ENGINE_MAX_AGE_MS;
  }

  /** The current engine — a stale one too, while it rebuilds; null when no lists could be loaded. */
  get(): Promise<LoadedAdBlocker | null> {
    if (this.current) {
      this.refreshIfStale(this.current.lib);
      return Promise.resolve(this.current);
    }
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  /** Settles once a background rebuild (if any) is done — for tests and shutdown. */
  async idle(): Promise<void> {
    await this.rebuilding;
  }

  private async load(): Promise<LoadedAdBlocker | null> {
    const lib = await loadAdBlockModule();
    if (!lib) return null;
    const cached = await this.readCache(lib);
    if (cached) {
      this.current = { blocker: cached.blocker, lib };
      this.builtAt = cached.builtAt;
      this.refreshIfStale(lib);
      return this.current;
    }
    if (this.now() < this.nextAttemptAt) return null;
    try {
      return await this.rebuild(lib);
    } catch (error) {
      this.nextAttemptAt = this.now() + AD_BLOCK_RETRY_MS;
      console.warn(
        `[browser-pane] ad-block lists unavailable, browsing unfiltered: ${unknownErrorMessage(error)}`
      );
      return null;
    }
  }

  private refreshIfStale(lib: AdBlockModule): void {
    const now = this.now();
    if (this.rebuilding || now - this.builtAt < this.maxAgeMs || now < this.nextAttemptAt) return;
    this.rebuilding = this.rebuild(lib)
      .then(
        () => undefined,
        (error: unknown) => {
          this.nextAttemptAt = this.now() + AD_BLOCK_RETRY_MS;
          console.warn(
            `[browser-pane] ad-block list refresh failed, keeping the cached lists: ${unknownErrorMessage(error)}`
          );
        }
      )
      .finally(() => {
        this.rebuilding = null;
      });
  }

  /**
   * A list no mirror delivers is left out: the engine serves without it but
   * counts as stale once the retry window is over (on disk too, via its mtime).
   * Scriptlet and redirect bodies are JavaScript the page runs: they load only
   * from the commit-pinned file whose SHA-256 matches, else the engine serves
   * without them (counted as missing, like a list).
   */
  private async rebuild(lib: AdBlockModule): Promise<LoadedAdBlocker> {
    const [lists, resources] = await Promise.all([
      downloadFilterLists(this.fetchImpl),
      downloadPinnedResources(this.fetchImpl)
    ]);
    const missing = resources === undefined ? [...lists.missing, "resources"] : lists.missing;
    const blocker = lib.PlaywrightBlocker.parse(lists.text, { loadPreprocessors: true });
    if (resources !== undefined) blocker.updateResources(resources, String(resources.length));
    blocker.updateEnv(FILTER_LIST_ENV);
    const now = this.now();
    this.current = { blocker, lib };
    this.builtAt = missing.length === 0 ? now : now - this.maxAgeMs + AD_BLOCK_RETRY_MS;
    if (missing.length > 0) {
      console.warn(
        `[browser-pane] ad-block lists missing, retrying within the hour: ${missing.join(", ")}`
      );
    }
    await this.writeCache(lib, blocker, this.builtAt);
    return this.current;
  }

  /** The engine format changes with the library — the file name carries its version and the list source. */
  private cacheFile(lib: AdBlockModule): string {
    return path.join(this.options.cacheDir, `${CACHE_PREFIX}${lib.ENGINE_VERSION}-${LIST_SET}.bin`);
  }

  private async readCache(
    lib: AdBlockModule
  ): Promise<{ blocker: PlaywrightBlocker; builtAt: number } | null> {
    const file = this.cacheFile(lib);
    try {
      const [bytes, info] = await Promise.all([readFile(file), stat(file)]);
      return {
        blocker: lib.PlaywrightBlocker.deserialize(new Uint8Array(bytes)),
        builtAt: info.mtimeMs
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn(
          `[browser-pane] ad-block cache unreadable, rebuilding: ${unknownErrorMessage(error)}`
        );
      }
      return null;
    }
  }

  private async writeCache(
    lib: AdBlockModule,
    blocker: PlaywrightBlocker,
    builtAt: number
  ): Promise<void> {
    const file = this.cacheFile(lib);
    try {
      await mkdir(this.options.cacheDir, { recursive: true });
      await writeFileAtomicAsync(file, blocker.serialize(), {
        mtime: new Date(builtAt),
        durable: false
      });
      // Engines of older library versions or list sources; another process's `.tmp` stays.
      for (const name of await readdir(this.options.cacheDir)) {
        if (
          name.startsWith(CACHE_PREFIX) &&
          name.endsWith(".bin") &&
          name !== path.basename(file)
        ) {
          await unlink(path.join(this.options.cacheDir, name));
        }
      }
    } catch (error) {
      console.warn(`[browser-pane] ad-block cache not written: ${unknownErrorMessage(error)}`);
    }
  }
}

let defaultEngines: BrowserPaneAdBlockEngines | null = null;

function sharedEngines(): BrowserPaneAdBlockEngines {
  defaultEngines ??= new BrowserPaneAdBlockEngines({
    cacheDir: path.join(mokunConfigDir(), "browser-pane")
  });
  return defaultEngines;
}

/**
 * Filter every page of `context`. Waits briefly for the engine (see
 * `AD_BLOCK_LAUNCH_WAIT_MS`); past that the pane opens unfiltered and filtering
 * starts with the next request once the lists arrive.
 */
export async function enableBrowserPaneAdBlock(
  context: BrowserContext,
  engines: BrowserPaneAdBlockEngines = sharedEngines(),
  waitMs: number = AD_BLOCK_LAUNCH_WAIT_MS
): Promise<void> {
  const pending = engines.get();
  const ready = await Promise.race([pending, sleep(waitMs, undefined, { ref: false })]);
  if (ready === undefined) {
    void pending
      .then((late) => (late ? attachAdBlocker(context, late) : undefined))
      .catch((error: unknown) => {
        console.debug(`[browser-pane] late ad-block attach skipped: ${unknownErrorMessage(error)}`);
      });
    return;
  }
  if (ready) await attachAdBlocker(context, ready);
}

async function attachAdBlocker(context: BrowserContext, adBlocker: LoadedAdBlocker): Promise<void> {
  await context.route("**/*", (route) => filterRequest(route, adBlocker));
  const watch = (page: Page): void => watchCosmetics(page, adBlocker.blocker);
  for (const page of context.pages()) watch(page);
  context.on("page", watch);
}

/** True for requests the blocker must leave alone. */
export function isAdBlockExempt(request: Request): boolean {
  let frame: Frame;
  try {
    frame = request.frame();
  } catch (error) {
    // Service-worker requests have no frame — no page to judge them by.
    console.debug(
      `[browser-pane] ad-block skips a frameless request: ${unknownErrorMessage(error)}`
    );
    return true;
  }
  if (request.isNavigationRequest() && frame.parentFrame() === null) return true;
  return isLocalDevUrl(frame.page().url());
}

async function filterRequest(route: Route, { blocker, lib }: LoadedAdBlocker): Promise<void> {
  const request = route.request();
  try {
    const verdict = isAdBlockExempt(request)
      ? undefined
      : blocker.match(lib.fromPlaywrightDetails(request));
    const redirect = verdict?.redirect;
    if (redirect) {
      const base64 = redirect.contentType.endsWith(";base64");
      await route.fulfill({
        body: base64 ? Buffer.from(redirect.body, "base64") : redirect.body,
        contentType: base64
          ? redirect.contentType.slice(0, -";base64".length)
          : redirect.contentType
      });
    } else if (verdict?.match) {
      await route.abort("blockedbyclient");
    } else {
      // Not ours to settle: the pane's network guard (registered first) decides.
      await route.fallback();
    }
  } catch (error) {
    // The page navigated away or closed while the request was paused.
    console.debug(`[browser-pane] ad-block route skipped: ${unknownErrorMessage(error)}`);
  }
}

/** Element hiding + scriptlets on every navigation, and again once the DOM is parsed. */
function watchCosmetics(page: Page, blocker: PlaywrightBlocker): void {
  const inject = (frame: Frame): void => {
    if (isLocalDevUrl(page.url())) return;
    void blocker.onFrameNavigated(frame);
  };
  page.on("framenavigated", inject);
  page.on("domcontentloaded", () => inject(page.mainFrame()));
}
