/**
 * The redirect chain of a navigation the network guard fetches itself: Chromium
 * follows every hop after the first without asking the route, so the chain is
 * walked here, each hop judged by the guard's own admission.
 */

import type { APIResponse, BrowserContext, Request, Route } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { Requester } from "./browser-pane-address-rules.js";
import type { BrowserPaneCertificates } from "./browser-pane-certificates.js";
import type { BrowserPaneHttpAuth } from "./browser-pane-http-auth.js";
import type { BrowserPaneAdmission } from "./browser-pane-network-guard.js";

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * Redirect hops followed when vetting a navigation, Chromium's own limit.
 * @provenance external
 */
const MAX_REDIRECT_HOPS = 20;

/** One hop of a navigation, unredirected; a host with an accepted certificate is fetched past its TLS errors. */
export function fetchNavigationHop(
  {
    context,
    certificates,
    auth
  }: {
    context: BrowserContext | undefined;
    certificates: BrowserPaneCertificates;
    auth: BrowserPaneHttpAuth;
  },
  route: Route,
  request: Request,
  url: string,
  method: string
): Promise<APIResponse> {
  const excepted = certificates.isExcepted(url);
  // The sign-in of the hop's own origin only: a redirect elsewhere gets none.
  const signedIn = auth.headersFor(url, () => request.headers());
  if (context && method !== request.method()) {
    // A redirect turned the request into a bodiless GET: probe it as the browser will send it.
    const headers = signedIn ?? request.headers();
    delete headers["content-length"];
    delete headers["content-type"];
    return context.request.fetch(url, {
      method,
      headers,
      maxRedirects: 0,
      ...(excepted ? { ignoreHTTPSErrors: true } : {})
    });
  }
  if (!context || !excepted) {
    return route.fetch({ url, maxRedirects: 0, ...(signedIn ? { headers: signedIn } : {}) });
  }
  const options = { ignoreHTTPSErrors: true, maxRedirects: 0 };
  return url === request.url() && !signedIn
    ? context.request.fetch(request, options)
    : context.request.fetch(url, {
        ...options,
        method: request.method(),
        headers: signedIn ?? request.headers()
      });
}

/**
 * The reason a redirect hop after `first` is refused. A hop is probed only while
 * the browser will send a bodiless GET/HEAD (a 301/302/303 turns a POST into a
 * GET). A 307/308 keeps the method and body, and re-sending those to a hop would
 * submit them twice, so the walk stops after the first Location it has vetted.
 */
export async function refusedRedirectHop(
  request: Request,
  first: APIResponse,
  {
    mainFrameNavigation,
    admit,
    fetchHop
  }: {
    mainFrameNavigation: boolean | undefined;
    admit: (url: string, requester: Requester) => Promise<BrowserPaneAdmission>;
    fetchHop: (url: string, method: string) => Promise<APIResponse>;
  }
): Promise<string | undefined> {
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
      noteSuppressedError("browser-pane-navigation-redirects.location", error, "probe");
      return undefined;
    }
    const verdict = await admit(next, { pageUrl: base, mainFrameNavigation });
    if (!verdict.ok) return verdict.reason;
    const bodiless = method === "GET" || method === "HEAD";
    const becomesGet = status === 303 || ((status === 301 || status === 302) && method === "POST");
    if (!bodiless && !becomesGet) return undefined;
    if (!bodiless) method = "GET";
    try {
      current = await fetchHop(next, method);
    } catch (error) {
      noteSuppressedError("browser-pane-navigation-redirects.probe", error, "probe");
      return undefined;
    }
    base = next;
  }
  return undefined;
}
