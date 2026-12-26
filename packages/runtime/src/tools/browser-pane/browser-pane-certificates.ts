/**
 * Certificate errors of the pane's browser. A navigation whose TLS certificate
 * Chromium rejects is cancelled and becomes a warning the pane shows
 * (`BrowserPaneState.certificate`); only the user can turn it into an exception
 * for that host and port (`proceed`), which lasts until the browser closes.
 *
 * Chromium asks per request through a CDP session on every page
 * (`Security.setOverrideCertificateErrors`), so an excepted host also works for
 * subresources, redirects and websockets, and no other host is ever relaxed. The
 * network guard fetches an excepted host's navigations itself (it vets their
 * redirect chain) with `ignoreHTTPSErrors` for that one call.
 */

import type { Page, Request } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import type {
  BrowserPaneCertificateKind,
  BrowserPaneCertificateWarning
} from "./browser-pane-types.js";

/** Certificate problems a user may choose to accept; anything else (revoked, pinned, …) stays refused. */
const BYPASSABLE_CODES: ReadonlySet<string> = new Set([
  "ERR_CERT_AUTHORITY_INVALID",
  "ERR_CERT_COMMON_NAME_INVALID",
  "ERR_CERT_DATE_INVALID",
  "ERR_CERT_WEAK_SIGNATURE_ALGORITHM",
  "ERR_CERT_WEAK_KEY",
  "ERR_CERT_NAME_CONSTRAINT_VIOLATION",
  "ERR_CERT_VALIDITY_TOO_LONG",
  "ERR_CERT_UNABLE_TO_CHECK_REVOCATION",
  "ERR_CERT_NO_REVOCATION_MECHANISM",
  "ERR_CERT_NON_UNIQUE_NAME",
  "ERR_CERT_INVALID",
  "ERR_CERT_CONTAINS_ERRORS"
]);

const KIND_OF_CODE: Readonly<Record<string, BrowserPaneCertificateKind>> = {
  ERR_CERT_AUTHORITY_INVALID: "untrusted",
  ERR_CERT_COMMON_NAME_INVALID: "hostname",
  ERR_CERT_DATE_INVALID: "expired"
};

const KIND_LABEL: Readonly<Record<BrowserPaneCertificateKind, string>> = {
  untrusted: "its issuer is not trusted",
  hostname: "it was issued for another name",
  expired: "it has expired or is not valid yet",
  other: "it is not valid"
};

interface PageWatch {
  /** Main-frame request URLs of the navigation in flight, redirect hops included. */
  chain: Set<string>;
  /** Where that navigation started: what "Proceed anyway" opens again. */
  startUrl: string | undefined;
  /** `address` is the failing request, `startUrl` where its navigation began. */
  warning: { address: string; startUrl: string; view: BrowserPaneCertificateWarning } | undefined;
  /** The page's CDP session answers certificate errors once this settles. */
  ready: Promise<void>;
}

export interface BrowserPaneCertificateHooks {
  /** The warning shown by a pane changed. */
  onChange(): void;
  /** Why the navigation that just failed did (`takeRefusal` of the network guard). */
  refuse(reason: string): void;
}

/** `host:port` of an https / wss URL, the unit an exception covers; null for anything else. */
function exceptionKey(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "wss:") return null;
    return `${url.hostname.toLowerCase().replace(/^\[|\]$/g, "")}:${url.port || "443"}`;
  } catch (error) {
    noteSuppressedError("browser-pane-certificates.exceptionKey", error, "probe");
    return null;
  }
}

function withoutFragment(rawUrl: string): string {
  const at = rawUrl.indexOf("#");
  return at < 0 ? rawUrl : rawUrl.slice(0, at);
}

function isMainFrameNavigation(request: Request): boolean {
  try {
    return request.isNavigationRequest() && request.frame().parentFrame() === null;
  } catch (error) {
    noteSuppressedError("browser-pane-certificates.mainFrame", error, "probe");
    return false;
  }
}

export class BrowserPaneCertificates {
  private readonly excepted = new Set<string>();
  private readonly watches = new Map<Page, PageWatch>();

  /** `answersErrors` false: the browser shows its own certificate page and the pane never overrides it. */
  constructor(
    private readonly hooks: BrowserPaneCertificateHooks,
    private readonly answersErrors = true
  ) {}

  /** The user accepted this host and port; its requests may now proceed over an untrusted certificate. */
  isExcepted(rawUrl: string): boolean {
    const key = exceptionKey(rawUrl);
    return key !== null && this.excepted.has(key);
  }

  /** Forget every exception and warning (the browser closed). */
  reset(): void {
    this.excepted.clear();
    this.watches.clear();
  }

  /** Answer the certificate errors of `page` (idempotent); call before its first request leaves. */
  watch(page: Page): void {
    if (!this.answersErrors || this.watches.has(page)) return;
    const watch: PageWatch = {
      chain: new Set(),
      startUrl: undefined,
      warning: undefined,
      ready: Promise.resolve()
    };
    this.watches.set(page, watch);
    page.on("request", (request) => this.noteRequest(watch, request));
    page.once("close", () => this.watches.delete(page));
    watch.ready = this.answerErrors(page, watch);
  }

  /** Settles once the page behind `request` answers certificate errors, so the request may leave. */
  async ready(request: Request): Promise<void> {
    try {
      const page = request.frame().page();
      this.watch(page);
      await this.watches.get(page)?.ready;
    } catch (error) {
      // A service-worker request has no frame; it never carries a pane navigation.
      noteSuppressedError("browser-pane-certificates.ready", error, "probe");
    }
  }

  /** The warning the user must answer on `page`'s current navigation. */
  warningFor(page: Page): BrowserPaneCertificateWarning | undefined {
    return this.watches.get(page)?.warning?.view;
  }

  /**
   * The user accepts the warned host and port of `page`: returns the address
   * to open again, or undefined when there is nothing to accept (or the error
   * is one no user may accept).
   */
  proceed(page: Page): string | undefined {
    const warning = this.watches.get(page)?.warning;
    if (!warning?.view.canProceed) return undefined;
    const key = exceptionKey(warning.address);
    if (key) this.excepted.add(key);
    return warning.startUrl;
  }

  dismiss(page: Page): void {
    const watch = this.watches.get(page);
    if (!watch?.warning) return;
    watch.warning = undefined;
    this.hooks.onChange();
  }

  private noteRequest(watch: PageWatch, request: Request): void {
    if (!isMainFrameNavigation(request)) return;
    if (!request.redirectedFrom()) {
      watch.chain.clear();
      watch.startUrl = request.url();
      if (watch.warning) {
        watch.warning = undefined;
        this.hooks.onChange();
      }
    }
    watch.chain.add(withoutFragment(request.url()));
  }

  private async answerErrors(page: Page, watch: PageWatch): Promise<void> {
    try {
      const cdp = await page.context().newCDPSession(page);
      cdp.on("Security.certificateError", (event: CertificateErrorEvent) => {
        void this.decide(cdp, watch, event);
      });
      await cdp.send("Security.enable");
      await cdp.send("Security.setOverrideCertificateErrors", { override: true });
    } catch (error) {
      // Without the session Chromium keeps refusing every untrusted certificate.
      noteSuppressedError("browser-pane-certificates.watch", error, "best-effort");
    }
  }

  private async decide(
    cdp: { send(method: string, params: object): Promise<unknown> },
    watch: PageWatch,
    event: CertificateErrorEvent
  ): Promise<void> {
    const code = event.errorType.replace(/^net::/, "");
    const allowed = BYPASSABLE_CODES.has(code) && this.isExcepted(event.requestURL);
    if (!allowed && watch.chain.has(withoutFragment(event.requestURL))) {
      this.raise(watch, event.requestURL, code);
    }
    try {
      await cdp.send("Security.handleCertificateError", {
        eventId: event.eventId,
        action: allowed ? "continue" : "cancel"
      });
    } catch (error) {
      // The page closed while Chromium waited.
      noteSuppressedError("browser-pane-certificates.decide", error, "probe");
    }
  }

  private raise(watch: PageWatch, address: string, code: string): void {
    let host: string;
    try {
      host = new URL(address).host;
    } catch (error) {
      noteSuppressedError("browser-pane-certificates.raise", error, "probe");
      return;
    }
    const kind = KIND_OF_CODE[code] ?? "other";
    const canProceed = BYPASSABLE_CODES.has(code);
    watch.warning = {
      address,
      startUrl: watch.startUrl ?? address,
      view: { url: redactBrowserPaneUrl(address), host, kind, code, canProceed }
    };
    this.hooks.refuse(
      canProceed
        ? `${host} presented a certificate that is not trusted (${KIND_LABEL[kind]}; ${code}), so the page was not opened. ` +
            'Only the user can choose "Proceed anyway" in the warning the pane now shows: ask them to, then retry.'
        : `${host} presented a certificate that cannot be accepted (${code}), so the page was not opened.`
    );
    this.hooks.onChange();
  }
}

interface CertificateErrorEvent {
  eventId: number;
  errorType: string;
  requestURL: string;
}
