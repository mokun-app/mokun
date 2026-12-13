/**
 * Shapes of the browser-pane cookie import: the user's installed browsers
 * (sources), the cookies read from one of them, and what the clients see —
 * browser + profile names and per-site counts, never a cookie value.
 */

export type BrowserCookieEngine = "chromium" | "firefox" | "safari";

/** How a Chromium-family browser protects its cookie values on this OS. */
export interface ChromiumSafeStorage {
  /** macOS Keychain service, e.g. "Chrome Safe Storage". */
  keychainService: string;
  /** Linux Secret Service `application` attribute, e.g. "chrome". */
  linuxApplication: string;
}

/** One importable browser profile on this computer. */
export interface BrowserCookieSource {
  /** Stable across scans: `<browser>:<profile directory>`. */
  id: string;
  /** Catalog id ("chrome", "firefox", "safari", …). */
  browser: string;
  /** Product name, e.g. "Google Chrome". */
  browserName: string;
  /** The profile's own name, e.g. "Mein Chrome" (empty when the browser has none). */
  profileName: string;
  engine: BrowserCookieEngine;
  /** macOS app bundle id — clients show the app's icon. */
  bundleId?: string;
  cookiesPath: string;
  /** Chromium: the "User Data" root holding `Local State`. */
  userDataDir?: string;
  /** Chromium: the profile's folder name below `userDataDir` ("Default", "Profile 1"). */
  profileDir?: string;
  safeStorage?: ChromiumSafeStorage;
  /** Last write of the cookie store (ms) — most recently used first. */
  lastUsedMs: number;
  /** The browser's own default profile: listed before its other profiles. */
  isDefault?: boolean;
  /**
   * The browser is installed but the OS withholds its profile data, so its
   * profiles are unknown. A scan looks again and otherwise says what to grant.
   */
  protected?: boolean;
}

/** What clients see of a source. */
export interface BrowserCookieSourceSummary {
  id: string;
  browser: string;
  browserName: string;
  profileName: string;
  bundleId?: string;
}

/** A cookie as Playwright's `BrowserContext.addCookies` / `cookies()` take it. */
export interface PaneCookie {
  name: string;
  value: string;
  /** Leading dot = domain cookie, none = host-only (Playwright keeps the distinction). */
  domain: string;
  path: string;
  /** Unix seconds; -1 = session cookie. */
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None";
  partitionKey?: string;
}

/** Cookies read from one source; `unreadable` counts values that could not be decrypted. */
export interface BrowserCookieRead {
  cookies: PaneCookie[];
  unreadable: number;
}

/** One site of a scan (registrable domain), for the user's selection. */
export interface BrowserCookieSite {
  site: string;
  cookies: number;
}

export class BrowserCookieImportError extends Error {
  constructor(
    readonly code:
      | "no_source"
      | "access_denied"
      | "keychain_denied"
      | "unsupported"
      | "unreadable"
      | "expired_scan",
    message: string
  ) {
    super(message);
    this.name = "BrowserCookieImportError";
  }
}
