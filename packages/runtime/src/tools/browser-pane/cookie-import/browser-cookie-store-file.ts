/**
 * Reading another browser's cookie store safely: the running browser holds
 * its SQLite file open (and may lock it), so a private copy — with its WAL —
 * is read instead, and removed afterwards. Also the cookie fields every
 * engine maps the same way.
 */

import { makeHostStagingDirSync } from "../../../platform/host-staging.js";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  unknownErrorCode,
  unknownErrorMessage,
  noteSuppressedError
} from "../../../utils/unknown-error.js";
import { sourceSiteKey } from "../../web/web-search-url-normalize.js";
import { isAccessError, protectedAccessError } from "./browser-cookie-access.js";
import { BrowserCookieImportError, type PaneCookie } from "./browser-cookie-types.js";

/**
 * Playwright's ceiling for `expires` (unix seconds).
 * @provenance external
 */
const MAX_COOKIE_EXPIRES = 253_402_300_799;

/** A copy that failed for a reason other than absence: the OS says no, or a running browser holds the file. */
function copyFailure(
  browserName: string,
  filePath: string,
  error: unknown
): BrowserCookieImportError {
  if (
    process.platform === "win32" &&
    (isAccessError(error) || unknownErrorCode(error) === "EBUSY")
  ) {
    return new BrowserCookieImportError(
      "access_denied",
      `${browserName} is holding its cookie file open. Close ${browserName}, then try again.`
    );
  }
  if (isAccessError(error)) return protectedAccessError(browserName);
  return new BrowserCookieImportError(
    "access_denied",
    `${browserName}'s cookies could not be read (${path.basename(filePath)}: ${unknownErrorMessage(error)}).`
  );
}

/** A private copy of `filePath` (+ `-wal` / `-journal`), removed by `cleanup`. */
export function copyStoreFile(
  filePath: string,
  browserName: string
): { copy: string; cleanup: () => void } {
  const dir = makeHostStagingDirSync("mokun-cookies-");
  const cleanup = () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      noteSuppressedError("browser-cookie-store-file.cleanup", error);
    }
  };
  const copy = path.join(dir, path.basename(filePath));
  try {
    copyFileSync(filePath, copy);
    for (const suffix of ["-wal", "-journal"]) {
      if (existsSync(filePath + suffix)) copyFileSync(filePath + suffix, copy + suffix);
    }
  } catch (error) {
    cleanup();
    const code = unknownErrorCode(error);
    if (code === "ENOENT") {
      throw new BrowserCookieImportError(
        "no_source",
        `${browserName} has no cookie store here any more.`
      );
    }
    throw copyFailure(browserName, filePath, error);
  }
  return { copy, cleanup };
}

/** Opens a copied SQLite store; 64-bit integers stay exact (Chromium's timestamps exceed 2^53). */
export function withCopiedDatabase<T>(
  filePath: string,
  browserName: string,
  read: (db: DatabaseSync) => T
): T {
  const { copy, cleanup } = copyStoreFile(filePath, browserName);
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(copy);
    return read(db);
  } catch (error) {
    if (error instanceof BrowserCookieImportError) throw error;
    throw new BrowserCookieImportError(
      "unreadable",
      `${browserName}'s cookie store could not be read: ${unknownErrorMessage(error)}`
    );
  } finally {
    try {
      db?.close();
    } catch (error) {
      noteSuppressedError("browser-cookie-store-file.close", error);
    }
    cleanup();
  }
}

export function integer(value: unknown): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  return 0;
}

export function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return Buffer.from(value).toString("utf8");
  return "";
}

/** Unix seconds, or -1 for a session cookie; null when already expired. */
export function liveExpiry(unixSeconds: number, nowMs: number): number | null {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return -1;
  if (unixSeconds * 1000 <= nowMs) return null;
  return Math.min(Math.floor(unixSeconds), MAX_COOKIE_EXPIRES);
}

/** `SameSite=None` needs `Secure`; an insecure one falls back to the default, Lax. */
export function sameSiteOf(
  kind: "strict" | "lax" | "none",
  secure: boolean
): PaneCookie["sameSite"] {
  if (kind === "strict") return "Strict";
  if (kind === "none" && secure) return "None";
  return "Lax";
}

/** Fields Playwright requires; anything else is skipped rather than failing a batch. */
export function isUsableCookie(cookie: PaneCookie): boolean {
  return Boolean(cookie.domain) && cookie.path.startsWith("/") && !/[\r\n\0]/.test(cookie.value);
}

/** The site a cookie domain belongs to (`.mail.example.co.uk` → `example.co.uk`). */
export function cookieSiteOf(domain: string): string {
  return sourceSiteKey(`https://${domain.replace(/^\./, "")}/`);
}

/**
 * A partitioned cookie belongs to the one top-level site that embedded its
 * origin, so only its own site's partition is a sign-in the user can use as
 * first party: that cookie keeps its partition (`https://<site>`); every other
 * partition is dropped (null).
 */
export function ownPartitionKey(cookieDomain: string, topLevelSite: string): string | null {
  let host: string;
  try {
    host = new URL(topLevelSite).hostname;
  } catch (error) {
    noteSuppressedError("browser-cookie-store-file.partition", error, "probe");
    return null;
  }
  return host && cookieSiteOf(host) === cookieSiteOf(cookieDomain) ? `https://${host}` : null;
}
