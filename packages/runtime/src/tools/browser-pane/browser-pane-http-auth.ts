/**
 * HTTP sign-in (Basic, Digest, NTLM). Headless Chromium has no sign-in window
 * and shows the bare 401 page. A main-frame navigation answered 401 with a
 * challenge the pane can serve becomes an `auth` prompt
 * (`BrowserPaneState.prompt`) that only the user answers; the credential then
 * lives here, in memory, for that origin alone, and is dropped when the
 * browser closes. It appears in no state, log or tool answer. The page reloads
 * after the answer. Basic is a header the network guard attaches to its own
 * fetches of that origin (never another origin, a redirect target included).
 * Digest and NTLM need Chromium itself (NTLM is bound to one connection): the
 * credential goes to the context (`setHTTPCredentials`, matched by origin), and
 * for that origin the guard hands a navigation to the browser after its DNS
 * verdict instead of fetching it, so the redirect hops of that one navigation
 * are not walked (the peer address is still checked). Negotiate (Kerberos
 * needs a system ticket) and unknown schemes stay a plain 401.
 */

import type { BrowserContext, Page, Response } from "playwright";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { originOf } from "./browser-pane-address-rules.js";
import type { BrowserPanePrompts } from "./browser-pane-prompts.js";

/** Longest realm shown to the user: the server's own text, so it is cut. @provenance design */
const MAX_REALM_CHARS = 120;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export type HttpAuthScheme = "basic" | "digest" | "ntlm";

/** Preference when a server offers several: the one the guard can keep vetting first. */
const SCHEMES: readonly HttpAuthScheme[] = ["basic", "digest", "ntlm"];

/** The scheme the pane serves from a `WWW-Authenticate` header value, with its realm; undefined when it offers none. */
export function servedChallenge(
  header: string | undefined
): { scheme: HttpAuthScheme; realm: string } | undefined {
  if (!header) return undefined;
  for (const scheme of SCHEMES) {
    const challenge = new RegExp(`(?:^|[\\n,])\\s*${scheme}(?=[\\s,]|$)([^\\n]*)`, "i").exec(
      header
    );
    if (!challenge) continue;
    const realm = /realm\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(challenge[1] ?? "")?.[1] ?? "";
    return {
      scheme,
      realm: truncate(
        realm.replace(/\\(.)/g, "$1").replace(CONTROL_CHARS, " ").trim(),
        MAX_REALM_CHARS,
        "…"
      )
    };
  }
  return undefined;
}

export class BrowserPaneHttpAuth {
  /** `Authorization` header value per origin (Basic). */
  private readonly credentials = new Map<string, string>();
  /** Digest / NTLM sign-ins per origin, handed to Chromium. */
  private readonly native = new Map<string, { username: string; password: string }>();
  /** Addresses retried with a held credential since it was set; a second 401 there drops it. */
  private readonly retried = new Set<string>();
  private context: BrowserContext | undefined;

  constructor(private readonly promptsOf: () => BrowserPanePrompts | undefined) {}

  attach(context: BrowserContext): void {
    this.context = context;
  }

  /** Whether Chromium answers the challenges of `url`'s origin itself: the guard must not fetch such a navigation. */
  isBrowserAnswered(url: string): boolean {
    const origin = originOf(url);
    return origin !== undefined && this.native.has(origin);
  }

  /** The request's headers (read only when a credential applies) plus this origin's credential; undefined when none applies or the request carries its own. */
  headersFor(
    url: string,
    requestHeaders: () => Record<string, string>
  ): Record<string, string> | undefined {
    const origin = originOf(url);
    const credential = origin ? this.credentials.get(origin) : undefined;
    if (!credential) return undefined;
    const headers = requestHeaders();
    if (Object.keys(headers).some((name) => name.toLowerCase() === "authorization")) {
      return undefined;
    }
    return { ...headers, authorization: credential };
  }

  /** Look at one response of the context: a main-frame 401 with a challenge the pane serves asks the user. */
  watch(response: Response): void {
    try {
      if (response.status() !== 401) return;
      const request = response.request();
      const frame = request.frame();
      const page = frame.page();
      if (!request.isNavigationRequest() || frame !== page.mainFrame()) return;
      const url = response.url();
      const origin = /^https?:/i.test(url) ? originOf(url) : undefined;
      const served = servedChallenge(response.headers()["www-authenticate"]);
      if (!origin || !served) return;
      this.challenge(page, url, origin, served);
    } catch (error) {
      noteSuppressedError("browser-pane-http-auth.watch", error, "probe");
    }
  }

  /** The browser closed: every credential goes. */
  reset(): void {
    this.credentials.clear();
    this.retried.clear();
    this.native.clear();
    void this.syncNative();
  }

  private challenge(
    page: Page,
    url: string,
    origin: string,
    served: { scheme: HttpAuthScheme; realm: string }
  ): void {
    if (this.held(origin) && !this.retried.has(url)) {
      // The credential was set after this request left (a redirect Chromium followed itself).
      this.retried.add(url);
      this.reopen(page, url, false);
      return;
    }
    this.credentials.delete(origin);
    this.native.delete(origin);
    void this.syncNative();
    this.retried.delete(url);
    const prompts = this.promptsOf();
    if (!prompts || prompts.find(page, "auth")) return;
    prompts.open(
      page,
      { kind: "auth", site: new URL(url).host, realm: served.realm, scheme: served.scheme },
      async (answer) => {
        if (!answer.accept || answer.username === undefined || answer.password === undefined) {
          return;
        }
        if (served.scheme === "basic") {
          const pair = Buffer.from(`${answer.username}:${answer.password}`, "utf8");
          this.credentials.set(origin, `Basic ${pair.toString("base64")}`);
        } else {
          this.native.set(origin, { username: answer.username, password: answer.password });
          await this.syncNative();
        }
        this.reopen(page, url, true);
      },
      undefined,
      url
    );
  }

  private held(origin: string): boolean {
    return this.credentials.has(origin) || this.native.has(origin);
  }

  /** The context answers Chromium's challenges from exactly these entries, each for its own origin. */
  private async syncNative(): Promise<void> {
    if (!this.context) return;
    const entries = [...this.native].map(([origin, { username, password }]) => ({
      origin,
      username,
      password
    }));
    try {
      await this.context.setHTTPCredentials(entries.length > 0 ? entries : null);
    } catch (error) {
      noteSuppressedError("browser-pane-http-auth.credentials", error, "best-effort");
    }
  }

  /** Load `url` again (it now carries the credential); `committed` = the tab must still show it. */
  private reopen(page: Page, url: string, committed: boolean): void {
    if (page.isClosed() || (committed && page.url() !== url)) return;
    void page.goto(url, { waitUntil: "domcontentloaded" }).catch((error: unknown) => {
      noteSuppressedError("browser-pane-http-auth.reopen", error, "best-effort");
    });
  }
}
