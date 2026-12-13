/**
 * Warm Chromium reuse for browser verify — one browser per workspace key,
 * idle TTL dispose. Pages are still one-shot; only the process launch is shared.
 * Holders are counted: the idle timer only runs while nobody holds the
 * browser, so a long job (a video export) is never closed under its feet
 * when a short render on the same key finishes; concurrent first acquires
 * share one launch.
 */

import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { launchChromiumEnsured } from "./chromium-install.js";
import { loadPlaywrightModule } from "./playwright.js";

type PlaywrightModule = typeof import("playwright");
type Browser = Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>>;

const IDLE_TTL_MS = 45_000;

interface WarmEntry {
  browser: Browser;
  lastUsedAt: number;
  holders: number;
  idleTimer?: ReturnType<typeof setTimeout>;
}

const pool = new Map<string, WarmEntry>();
const launching = new Map<string, Promise<Browser>>();

function scheduleIdleClose(key: string): void {
  const entry = pool.get(key);
  if (!entry) return;
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => {
    void disposeWarmBrowser(key);
  }, IDLE_TTL_MS);
  entry.idleTimer.unref?.();
}

async function launchBrowser(args: readonly string[]): Promise<Browser> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) {
    throw new Error("Playwright is not installed in the Mokun runtime.");
  }
  return launchChromiumEnsured(playwright, { headless: true, args: [...args] });
}

/**
 * `launchArgs` apply when this call starts the browser for the key; a key
 * keeps the arguments of its first launch.
 */
export async function acquireWarmBrowser(
  workspaceKey: string,
  launchArgs: readonly string[] = []
): Promise<{
  browser: Browser;
  fromPool: boolean;
}> {
  const existing = pool.get(workspaceKey);
  // A browser that crashed or was closed from outside is replaced, not handed out.
  if (existing?.browser.isConnected()) {
    if (existing.idleTimer) clearTimeout(existing.idleTimer);
    delete existing.idleTimer;
    existing.holders += 1;
    existing.lastUsedAt = Date.now();
    return { browser: existing.browser, fromPool: true };
  }

  const inFlight = launching.get(workspaceKey);
  if (inFlight) {
    await inFlight;
    return acquireWarmBrowser(workspaceKey, launchArgs);
  }
  const launch = launchBrowser(launchArgs);
  launching.set(workspaceKey, launch);
  try {
    const browser = await launch;
    // Holds on the dead browser are still released by key; the new one inherits them.
    if (existing?.idleTimer) clearTimeout(existing.idleTimer);
    const inherited = existing?.holders ?? 0;
    pool.set(workspaceKey, { browser, lastUsedAt: Date.now(), holders: inherited + 1 });
    return { browser, fromPool: false };
  } finally {
    launching.delete(workspaceKey);
  }
}

/** Release one hold; the last holder starts the idle timer (closes after IDLE_TTL_MS without reuse). */
export function releaseWarmBrowser(workspaceKey: string): void {
  const entry = pool.get(workspaceKey);
  if (!entry) return;
  entry.lastUsedAt = Date.now();
  entry.holders = Math.max(0, entry.holders - 1);
  if (entry.holders === 0) scheduleIdleClose(workspaceKey);
}

export async function disposeWarmBrowser(workspaceKey: string): Promise<void> {
  const entry = pool.get(workspaceKey);
  if (!entry) return;
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  pool.delete(workspaceKey);
  await entry.browser.close().catch((error: unknown) => {
    console.warn(
      `[warm-session] closing browser ${workspaceKey} failed: ${unknownErrorMessage(error)}`
    );
  });
}

/** Test hook; hosts dispose through `disposeRuntimeProcessResources`. */
export async function disposeAllWarmBrowsers(): Promise<void> {
  const keys = [...pool.keys()];
  await Promise.all(keys.map((key) => disposeWarmBrowser(key)));
}
