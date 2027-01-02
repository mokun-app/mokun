/**
 * Verify's network wall: every request, redirect hop and WebSocket of a verify
 * context is judged by the browser pane's guard, so a public page cannot steer
 * the headless browser into private, link-local or metadata space and read it
 * back through evaluate, console or a screenshot. The verified URL's own
 * address class is trusted for its exact host: a dev server on loopback, the
 * LAN or a name that resolves there loads, never metadata or link-local space,
 * and a public page still cannot reach any of them.
 */
import type { BrowserContext } from "playwright";
import { BrowserPaneNetworkGuard } from "../browser-pane/browser-pane-network-guard.js";
import type { ResolveHost } from "../../utils/url-guard.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { validateBrowserVerifyUrlResolved } from "./url-validation.js";

/** The guard's refusal for the verified URL, unless it is a private or loopback dev host (then trusted for that host alone). */
async function admitVerifiedUrl(
  guard: BrowserPaneNetworkGuard,
  verifiedUrl: string,
  resolveHost?: ResolveHost
): Promise<string | undefined> {
  const refusal = await guard.admitNavigation(verifiedUrl, "agent");
  if (!refusal) return undefined;
  const own = await validateBrowserVerifyUrlResolved(verifiedUrl, {
    allowPrivateNetwork: true,
    ...(resolveHost ? { resolveHost } : {})
  });
  if (!own.ok) return own.reason;
  if (own.hostClass !== "private" && own.hostClass !== "loopback") return refusal;
  guard.trustUrl(verifiedUrl);
  return undefined;
}

/**
 * Chromium keeps a page from opening sockets to this computer or the LAN unless it is granted,
 * the page's own server included: a dev server's live reload would fail as a console error. The
 * verified origin gets the grant when it is such a server; each socket is still judged below.
 */
async function grantOwnNetwork(
  context: BrowserContext,
  verifiedUrl: string,
  resolveHost?: ResolveHost
): Promise<void> {
  const own = await validateBrowserVerifyUrlResolved(verifiedUrl, {
    allowPrivateNetwork: true,
    ...(resolveHost ? { resolveHost } : {})
  });
  if (!own.ok || (own.hostClass !== "private" && own.hostClass !== "loopback")) return;
  const { origin } = new URL(verifiedUrl);
  await context
    .grantPermissions(["local-network-access"], { origin })
    .catch((error: unknown) =>
      noteSuppressedError("verify-network-guard.grant", error, "best-effort")
    );
}

export async function installVerifyNetworkGuard(
  context: BrowserContext,
  verifiedUrl: string,
  resolveHost?: ResolveHost
): Promise<BrowserPaneNetworkGuard> {
  const guard = new BrowserPaneNetworkGuard(resolveHost);
  const refusal = await admitVerifiedUrl(guard, verifiedUrl, resolveHost);
  if (refusal) throw new Error(refusal);
  await guard.install(context);
  await grantOwnNetwork(context, verifiedUrl, resolveHost);
  await context.routeWebSocket(/.*/, async (socket) => {
    try {
      const verdict = await guard.admit(socket.url().replace(/^ws/i, "http"), {
        pageUrl: verifiedUrl
      });
      if (!verdict.ok) {
        await socket.close({ code: 1008, reason: "blocked" });
        return;
      }
      socket.connectToServer();
    } catch (error) {
      noteSuppressedError("verify-network-guard.websocket", error, "probe");
      await socket.close().catch((closeError: unknown) => {
        noteSuppressedError("verify-network-guard.websocket-close", closeError, "best-effort");
      });
    }
  });
  return guard;
}
