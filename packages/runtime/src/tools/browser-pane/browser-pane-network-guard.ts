/**
 * The pane's trust boundary, the browser-verify SSRF rules applied to every
 * request the pane's browser makes: a name is judged by what it resolves to,
 * and every hop (the typed URL, each redirect, each subresource) goes through
 * the same verdict. Private-network, link-local and cloud-metadata space is
 * refused. Loopback is reachable by pages served from this machine or from a
 * host the user typed, and by a top-level navigation the user or agent asked
 * for; a public page (or a public name that resolves to loopback) cannot probe
 * local services. A host the user typed into the address bar is theirs to open
 * and is trusted until the browser closes; when that host is itself on the
 * local network, its pages also get Chromium's local-network-access
 * permission, because the guard serves them itself and Chromium counts such a
 * page as public (its websockets to the LAN would be blocked). A host the user
 * accepted an untrusted certificate for (`browser-pane-certificates.ts`) is
 * fetched with `ignoreHTTPSErrors` for that host alone, so its redirect chain
 * is still vetted.
 *
 * DNS verdicts live seconds, and the peer address of every response Chromium
 * received itself (`Response.serverAddr`) is checked against the same rules: a
 * host that answers from a refused address while a fresh lookup also yields a
 * refused one is refused from then on and the page is stopped (a proxy's
 * address alone refuses nothing; Chromium's local-network-access check stands
 * behind a name that flips between the two lookups). A navigation the guard fetches itself (`vet`) connects from
 * this process, so only the verdict's DNS answer covers it.
 */

import type { APIResponse, BrowserContext, Request, Response, Route } from "playwright";
import { defaultResolveHost, type ResolveHost } from "../../utils/url-guard.js";
import type { BrowserPaneActor } from "./browser-pane-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { BrowserPaneHttpAuth } from "./browser-pane-http-auth.js";
import { BrowserPaneCertificates } from "./browser-pane-certificates.js";
import type { BrowserPanePrompts } from "./browser-pane-prompts.js";
import {
  isPrivateNetworkHost,
  validateBrowserVerifyUrlResolved
} from "../browser-verify/url-validation.js";
import {
  hostKeyOf,
  isLoopbackSpelling,
  loopbackReachable,
  originOf,
  refusedPeer,
  VerdictCache,
  type Requester
} from "./browser-pane-address-rules.js";

export type BrowserPaneAdmission = { ok: true; url: string } | { ok: false; reason: string };

const REFUSED_CLASSES = ["metadata", "link-local", "private"] as const;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * Redirect hops followed when vetting a navigation, Chromium's own limit.
 * @provenance external
 */
const MAX_REDIRECT_HOPS = 20;

const LOOPBACK_NAME_REASON =
  "A public name that resolves to this machine's loopback address is not opened; type the address yourself to open it.";
const LOOPBACK_PAGE_REASON =
  "Only pages served from this machine, or from a host the user typed, may reach local services.";

/** A host's DNS verdict: refused, or admitted with what it resolved to. */
interface HostVerdict {
  refusal?: string;
  /** Loopback by spelling, or by what a public-looking name resolves to. */
  loopback?: "spelling" | "resolved";
}

export class BrowserPaneNetworkGuard {
  private readonly trusted = new Set<string>();
  private readonly verdicts = new VerdictCache<HostVerdict>();
  /** Hosts that answered from a refused address, with the reason; refused until the browser closes. */
  private readonly refusedHosts = new Map<string, string>();
  /** Loopback origins the user or agent opened themselves. */
  private readonly opened = new Set<string>();
  private lastRefusal: string | undefined;
  private context: BrowserContext | undefined;
  private readonly localNetworkOrigins = new Map<string, Promise<void>>();
  /** Untrusted certificates: the warning a pane shows and the hosts its user accepted. */
  readonly certificates: BrowserPaneCertificates;
  /** HTTP sign-ins the user gave, used for their own origin only. */
  private readonly auth: BrowserPaneHttpAuth;

  constructor(
    private readonly resolveHost?: ResolveHost,
    onCertificateChange: () => void = () => undefined,
    promptsOf: () => BrowserPanePrompts | undefined = () => undefined,
    answersCertificateErrors = true
  ) {
    this.auth = new BrowserPaneHttpAuth(promptsOf);
    this.certificates = new BrowserPaneCertificates(
      {
        onChange: onCertificateChange,
        refuse: (reason) => {
          this.lastRefusal = reason;
        }
      },
      answersCertificateErrors
    );
  }

  /** The user opened this host themselves; the agent may follow them there. */
  trustUrl(rawUrl: string): void {
    const host = hostKeyOf(rawUrl);
    if (host) this.trusted.add(host);
  }

  /**
   * The user approved the agent opening this device on their network
   * (`tools/approval/private-navigation.ts`): its host is trusted like a typed
   * one, unless the name resolves to cloud metadata or a link-local address.
   * Returns the refusal, else undefined. Redirects to other hosts stay vetted.
   */
  async trustApprovedPrivateUrl(rawUrl: string): Promise<string | undefined> {
    const verdict = await validateBrowserVerifyUrlResolved(rawUrl, {
      allowPrivateNetwork: true,
      ...(this.resolveHost ? { resolveHost: this.resolveHost } : {})
    });
    if (!verdict.ok) return verdict.reason;
    this.trustUrl(rawUrl);
    return undefined;
  }

  /** Forget the trusted hosts and cached verdicts (the browser closed). */
  reset(): void {
    this.trusted.clear();
    this.verdicts.clear();
    this.refusedHosts.clear();
    this.opened.clear();
    this.lastRefusal = undefined;
    this.localNetworkOrigins.clear();
    this.certificates.reset();
    this.auth.reset();
  }

  /** The reason for the newest refused request, once (a failed navigation reports it). */
  takeRefusal(): string | undefined {
    const reason = this.lastRefusal;
    this.lastRefusal = undefined;
    return reason;
  }

  /** The reason the agent may not open `rawUrl`; the user's own address-bar target is trusted instead. */
  async admitNavigation(rawUrl: string, actor: BrowserPaneActor): Promise<string | undefined> {
    if (actor === "user") {
      this.trustUrl(rawUrl);
      this.noteOpened(rawUrl);
      return undefined;
    }
    if (rawUrl.startsWith("file:")) return undefined;
    const verdict = await this.admit(rawUrl);
    if (!verdict.ok) return verdict.reason;
    this.noteOpened(rawUrl);
    return undefined;
  }

  private noteOpened(rawUrl: string): void {
    const origin = originOf(rawUrl);
    if (origin) this.opened.add(origin);
  }

  /** Whether `rawUrl` may be requested by `requester`; with none, it is a navigation the agent or user asked for. */
  async admit(rawUrl: string, requester: Requester = {}): Promise<BrowserPaneAdmission> {
    const host = hostKeyOf(rawUrl);
    if (host && this.trusted.has(host)) return { ok: true, url: rawUrl };
    const refused = host ? this.refusedHosts.get(host) : undefined;
    if (refused) return { ok: false, reason: refused };
    const verdict = await this.verdicts.get(host ?? rawUrl, () => this.judge(rawUrl));
    if (verdict.refusal) return { ok: false, reason: verdict.refusal };
    if (verdict.loopback === "resolved") return { ok: false, reason: LOOPBACK_NAME_REASON };
    if (
      verdict.loopback === "spelling" &&
      !loopbackReachable(requester, rawUrl, this.trusted, this.opened)
    ) {
      return { ok: false, reason: LOOPBACK_PAGE_REASON };
    }
    return { ok: true, url: rawUrl };
  }

  /** The DNS verdict of a host; a lookup that failed is answered but not kept (the browser resolves on its own). */
  private async judge(rawUrl: string): Promise<{ value: HostVerdict; keep: boolean }> {
    let lookupFailed = false;
    const resolve = this.resolveHost ?? defaultResolveHost;
    const checked = await validateBrowserVerifyUrlResolved(rawUrl, {
      refuse: REFUSED_CLASSES,
      resolveHost: async (name) => {
        try {
          return await resolve(name);
        } catch (error) {
          lookupFailed = true;
          throw error;
        }
      }
    });
    if (!checked.ok) return { value: { refusal: checked.reason }, keep: true };
    const host = hostKeyOf(rawUrl) ?? "";
    const loopback =
      checked.hostClass !== "loopback"
        ? undefined
        : isLoopbackSpelling(host)
          ? ("spelling" as const)
          : ("resolved" as const);
    return { value: loopback ? { loopback } : {}, keep: !lookupFailed };
  }

  /**
   * Route every http(s) request of `context` through {@link admit}. The ad
   * blocker, registered after it, runs first and hands on with `fallback()`.
   * Chromium follows redirects without asking the route again, so a
   * navigation's redirect chain is walked here before the browser follows it.
   */
  async install(context: BrowserContext): Promise<void> {
    this.context = context;
    this.auth.attach(context);
    context.on("page", (page) => this.certificates.watch(page));
    context.on("response", (response) => {
      this.auth.watch(response);
      void this.checkPeer(response);
    });
    await context.route("**/*", (route) => this.filter(route));
  }

  /** Pages of a typed host that is itself on the local network may reach it; granted once per origin, before its first request. */
  private async grantLocalNetwork(rawUrl: string): Promise<void> {
    const host = hostKeyOf(rawUrl);
    if (!this.context || !host || !this.trusted.has(host)) return;
    const origin = new URL(rawUrl).origin;
    let granted = this.localNetworkOrigins.get(origin);
    if (!granted) {
      const context = this.context;
      granted = this.hostIsLocal(host)
        .then((local) =>
          local ? context.grantPermissions(["local-network-access"], { origin }) : undefined
        )
        .catch((error: unknown) =>
          noteSuppressedError("browser-pane-network-guard.localNetwork", error, "best-effort")
        );
      this.localNetworkOrigins.set(origin, granted);
    }
    await granted;
  }

  private async hostIsLocal(host: string): Promise<boolean> {
    if (isLoopbackSpelling(host) || isPrivateNetworkHost(host)) return true;
    const checked = await validateBrowserVerifyUrlResolved(`http://${host}/`, {
      allowPrivateNetwork: true,
      refuse: [],
      ...(this.resolveHost ? { resolveHost: this.resolveHost } : {})
    });
    return checked.ok && (checked.hostClass === "private" || checked.hostClass === "loopback");
  }

  /** The request's page: the frame that makes it, or for a frame's own navigation its parent. */
  private requesterOf(request: Request): Requester {
    try {
      const frame = request.frame();
      if (!request.isNavigationRequest()) return { pageUrl: frame.url() };
      const parent = frame.parentFrame();
      return parent
        ? { pageUrl: parent.url() }
        : { pageUrl: frame.url(), mainFrameNavigation: true };
    } catch (error) {
      // A request with no frame (a worker's) cannot say who made it.
      noteSuppressedError("browser-pane-network-guard.requester", error, "probe");
      return { pageUrl: null };
    }
  }

  /**
   * Whether a fresh lookup of `host` yields a refused address. Behind a forward
   * proxy every peer is the proxy while DNS stays public, and such a host is
   * not refused; a lookup that fails proves nothing either way.
   */
  private async resolvesToRefused(host: string): Promise<boolean> {
    try {
      const answers = await (this.resolveHost ?? defaultResolveHost)(host);
      return answers.some((address) => refusedPeer(host, address) !== undefined);
    } catch (error) {
      noteSuppressedError("browser-pane-network-guard.peerLookup", error, "probe");
      return false;
    }
  }

  /** A response from a refused peer address marks its host refused and stops the page. */
  private async checkPeer(response: Response): Promise<void> {
    try {
      const host = hostKeyOf(response.url());
      if (!host || this.trusted.has(host)) return;
      const peer = await response.serverAddr();
      const reason = peer ? refusedPeer(host, peer.ipAddress) : undefined;
      if (!reason || !(await this.resolvesToRefused(host))) return;
      this.refusedHosts.set(host, reason);
      this.verdicts.forget(host);
      if (response.request().isNavigationRequest()) this.lastRefusal = reason;
      await response.frame().page().goto("about:blank");
    } catch (error) {
      // The page closed or navigated away while the address was read.
      noteSuppressedError("browser-pane-network-guard.peer", error, "probe");
    }
  }

  private async filter(route: Route): Promise<void> {
    const request = route.request();
    try {
      await this.certificates.ready(request);
      await this.grantLocalNetwork(request.url());
      const verdict = await this.admit(request.url(), this.requesterOf(request));
      const refusal = verdict.ok ? await this.vet(route, request) : verdict.reason;
      if (refusal === undefined) return;
      if (request.isNavigationRequest()) this.lastRefusal = refusal;
      await route.abort("blockedbyclient");
    } catch (error) {
      // The page navigated away or closed while the request was paused.
      noteSuppressedError("browser-pane-network-guard.filter", error, "probe");
    }
  }

  /**
   * Settles an admitted request: undefined when it went on (fulfilled or handed
   * to the browser), else the reason a hop of its redirect chain is refused.
   */
  private async vet(route: Route, request: Request): Promise<string | undefined> {
    if (!request.isNavigationRequest()) {
      const headers = this.auth.headersFor(request.url(), () => request.headers());
      await route.fallback(headers ? { headers } : undefined);
      return undefined;
    }
    if (this.auth.isBrowserAnswered(request.url())) {
      // Chromium answers Digest / NTLM on its own connection; a fetch here could not.
      await route.fallback();
      return undefined;
    }
    let first: APIResponse;
    try {
      first = await this.fetchHop(route, request, request.url());
    } catch (error) {
      // The browser meets the same failure itself and reports it.
      noteSuppressedError("browser-pane-network-guard.fetch", error, "probe");
      await route.fallback();
      return undefined;
    }
    const refusal = await this.refusedHop(route, request, first);
    if (refusal === undefined) await route.fulfill({ response: first });
    return refusal;
  }

  /** One hop of a navigation, unredirected; a host with an accepted certificate is fetched past its TLS errors. */
  private fetchHop(
    route: Route,
    request: Request,
    url: string,
    method: string = request.method()
  ): Promise<APIResponse> {
    const excepted = this.certificates.isExcepted(url);
    // The sign-in of the hop's own origin only: a redirect elsewhere gets none.
    const signedIn = this.auth.headersFor(url, () => request.headers());
    if (this.context && method !== request.method()) {
      // A redirect turned the request into a bodiless GET: probe it as the browser will send it.
      const headers = signedIn ?? request.headers();
      delete headers["content-length"];
      delete headers["content-type"];
      return this.context.request.fetch(url, {
        method,
        headers,
        maxRedirects: 0,
        ...(excepted ? { ignoreHTTPSErrors: true } : {})
      });
    }
    if (!this.context || !excepted) {
      return route.fetch({ url, maxRedirects: 0, ...(signedIn ? { headers: signedIn } : {}) });
    }
    const options = { ignoreHTTPSErrors: true, maxRedirects: 0 };
    return url === request.url() && !signedIn
      ? this.context.request.fetch(request, options)
      : this.context.request.fetch(url, {
          ...options,
          method: request.method(),
          headers: signedIn ?? request.headers()
        });
  }

  /**
   * The reason a redirect hop after `first` is refused. Chromium follows every
   * hop after the first without asking the route, so the chain is walked here;
   * a hop is probed only while the browser will send a bodiless GET/HEAD (a
   * 301/302/303 turns a POST into a GET). A 307/308 keeps the method and body,
   * and re-sending those to a hop would submit them twice, so the walk stops
   * after the first Location it has vetted.
   */
  private async refusedHop(
    route: Route,
    request: Request,
    first: APIResponse
  ): Promise<string | undefined> {
    const { mainFrameNavigation } = this.requesterOf(request);
    let method = request.method();
    let current = first;
    let base = request.url();
    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
      const location = current.headers().location;
      const status = current.status();
      if (!REDIRECT_STATUSES.has(status) || !location) return undefined;
      let next: string;
      try {
        next = new URL(location, base).href;
      } catch (error) {
        noteSuppressedError("browser-pane-network-guard.location", error, "probe");
        return undefined;
      }
      const verdict = await this.admit(next, { pageUrl: base, mainFrameNavigation });
      if (!verdict.ok) return verdict.reason;
      const bodiless = method === "GET" || method === "HEAD";
      const becomesGet =
        status === 303 || ((status === 301 || status === 302) && method === "POST");
      if (!bodiless && !becomesGet) return undefined;
      if (!bodiless) method = "GET";
      try {
        current = await this.fetchHop(route, request, next, method);
      } catch (error) {
        noteSuppressedError("browser-pane-network-guard.probe", error, "probe");
        return undefined;
      }
      base = next;
    }
    return undefined;
  }
}
