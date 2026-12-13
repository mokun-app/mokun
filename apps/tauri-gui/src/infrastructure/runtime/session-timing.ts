/**
 * Session load/switch timing marks for the Tauri SPA.
 *
 * The runtime and the Mac app already log `[session-timing] <op> <ms>ms`
 * under MOKUN_SESSION_TIMING=1; the SPA cannot read that env var, so it reads
 * the same flag from `?sessionTiming=1` or `localStorage.mokunSessionTiming`
 * (set it in the webview devtools, then reload). Same prefix, so one trace
 * lines up the renderer with the native transport and the runtime. Off by
 * default — the flag is evaluated once at load, so enabling needs a reload.
 */

const PREFIX = "[session-timing]";

/** True when the flag is on in the query string or the stored setting. Pure. */
export function timingEnabledFrom(search: string, stored: string | null): boolean {
  return /(?:^|[?&])sessionTiming=1(?:&|$)/.test(search) || stored === "1";
}

/** The `[session-timing]` line both halves emit. Pure. */
export function formatMark(op: string, elapsedMs: number): string {
  return `${PREFIX} ${op} ${Math.round(elapsedMs)}ms`;
}

function flagOn(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return timingEnabledFrom(
      window.location.search,
      window.localStorage.getItem("mokunSessionTiming")
    );
  } catch {
    return false;
  }
}

const ENABLED = flagOn();

/** Runs `fn`, logging its wall time when the flag is on. */
export function timeSession<T>(op: string, fn: () => T): T {
  if (!ENABLED) return fn();
  const started = performance.now();
  try {
    return fn();
  } finally {
    console.debug(formatMark(op, performance.now() - started));
  }
}

/** `timeSession` for an awaited section (an action round trip). */
export async function timeSessionAsync<T>(op: string, fn: () => Promise<T>): Promise<T> {
  if (!ENABLED) return fn();
  const started = performance.now();
  try {
    return await fn();
  } finally {
    console.debug(formatMark(op, performance.now() - started));
  }
}
