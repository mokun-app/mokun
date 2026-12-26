/**
 * One cookie of the pane's jar as the jar compares and hands it over: its
 * identity, what counts as a change, and adding a set to a browser context.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { PaneCookie } from "./cookie-import/browser-cookie-types.js";

/** The slice of Playwright's `BrowserContext` the jar drives. */
export interface CookieJarContext {
  cookies(): Promise<PaneCookie[]>;
  addCookies(cookies: PaneCookie[]): Promise<void>;
  clearCookies(): Promise<void>;
}

const ADD_CHUNK = 200;

export function cookieKey(cookie: PaneCookie): string {
  return [cookie.domain, cookie.path, cookie.name, cookie.partitionKey ?? ""].join("\t");
}

export function fingerprint(cookie: PaneCookie): string {
  return JSON.stringify([
    cookie.value,
    cookie.expires,
    cookie.httpOnly,
    cookie.secure,
    cookie.sameSite
  ]);
}

export function isPaneCookie(value: unknown): value is PaneCookie {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.value === "string" &&
    typeof value.domain === "string" &&
    typeof value.path === "string" &&
    typeof value.expires === "number"
  );
}

/** Adds in chunks; a chunk Chromium refuses is retried cookie by cookie. Returns what was accepted. */
export async function addAccepted(
  context: CookieJarContext,
  cookies: readonly PaneCookie[]
): Promise<PaneCookie[]> {
  const accepted: PaneCookie[] = [];
  for (let start = 0; start < cookies.length; start += ADD_CHUNK) {
    const chunk = cookies.slice(start, start + ADD_CHUNK);
    try {
      await context.addCookies(chunk);
      accepted.push(...chunk);
    } catch (chunkError) {
      noteSuppressedError("browser-pane-cookie-set.add-chunk", chunkError, "probe");
      for (const cookie of chunk) {
        try {
          await context.addCookies([cookie]);
          accepted.push(cookie);
        } catch (error) {
          noteSuppressedError("browser-pane-cookie-set.add", error, "probe");
        }
      }
    }
  }
  return accepted;
}
