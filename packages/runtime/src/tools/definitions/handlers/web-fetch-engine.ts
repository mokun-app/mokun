/**
 * Fetch-engine escalation slot — the single owner of "this page needs more
 * than a static HTTP fetch". Donsetch (bundled AGPL binary, Chrome-true TLS
 * + solve-and-bounce) is preferred; Crawl4AI (user-installed Python) is the
 * fallback; the static page result is the floor. Callers keep owning SSRF
 * validation, digest, ledger, and presentation — this plane only routes
 * escalation and labels provenance.
 */

import { validateFetchUrl } from "../../web/web-search-ssrf.js";
import type { WebFetchPageResult } from "../../web/web-fetch-result.js";
import { runCrawl4Ai } from "./web-crawl4ai.js";
import { runDonsetchFetch } from "../../web/web-donsetch.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/**
 * Trigger vocabulary: what a static fetch looks like when it wasn't enough.
 * `wallMarkers` covers common bot-wall bodies (Cloudflare / DataDome /
 * generic challenge frames) that are NOT JS shells — they return plenty of
 * text that is merely a challenge page. Without these, a walled page kept
 * its static misfire instead of escalating.
 */
const JS_RENDER_NOTICE = /JavaScript-rendered/i;
const WALL_MARKERS =
  /Just a moment\.\.\.|Attention Required!|Access to this page has been denied|Checking your browser|captcha-delivery\.com|cf-chl|challenge-platform|Enable JavaScript and cookies to continue/i;
/**
 * Thin-PDF failures from the static extractor (pdfjs-dist). Scanned /
 * image-only PDFs produce "no extractable text" or a sliver of chars for a
 * large file; donsetch re-parses the same URL with pixel-fusion + OCR.
 * Read from `page.failure` (set by the producer), never from page text.
 */
const PDF_THIN_FAILURE =
  /^PDF at .+ (contained no extractable text|yielded only \d+ chars of text)/;
/** The producer's failure for an access-denied status — donsetch may bypass via stealth HTTP or ghost browser. */
const ACCESS_DENIED_FAILURE = /^HTTP (?:401|403|429)\b/;

export function isAccessDeniedFetchPage(page: Pick<WebFetchPageResult, "failure">): boolean {
  return page.failure !== undefined && ACCESS_DENIED_FAILURE.test(page.failure);
}

const BLOCKED_PAGE_MAX_CHARS = 6_000;

/** Appended when render_javascript was asked for and every engine declined (not yet installed, no network, unsupported platform). */
const NO_RENDERER_NOTE =
  "\n\n[note: render_javascript was requested, but no rendering engine could run right now (the built-in browser engine is still being set up or is unavailable on this system). The text above is the page's static content; retrying now will not change that.]";

/**
 * A page that is still an access denial or a bot wall after escalation —
 * fetched, but nothing of the site was read. Readers must not count it as a
 * source.
 */
export function isBlockedFetchPage(page: Pick<WebFetchPageResult, "content" | "failure">): boolean {
  if (isAccessDeniedFetchPage(page)) return true;
  // Wall bodies are short; a long article that merely mentions a marker is content.
  return page.content.length < BLOCKED_PAGE_MAX_CHARS && WALL_MARKERS.test(page.content);
}

function donsetchTierForEscalation(page: WebFetchPageResult): "2" | undefined {
  // Tier 2 (ghost browser) after a hard HTTP denial; auto for bot-wall bodies.
  return isAccessDeniedFetchPage(page) ? "2" : undefined;
}

function shouldEscalate(page: WebFetchPageResult, wantJs: boolean): boolean {
  if (wantJs) return true;
  return (
    isAccessDeniedFetchPage(page) ||
    JS_RENDER_NOTICE.test(page.content) ||
    page.content.trim().length === 0 ||
    WALL_MARKERS.test(page.content) ||
    (page.failure !== undefined && PDF_THIN_FAILURE.test(page.failure))
  );
}
export interface EscalationContext {
  /** Explicit model request via render_javascript — always escalates. */
  wantJs: boolean;
  /** Research goal, passed to donsetch as --focus to cut token noise. */
  goal?: string | undefined;
  /** Max chars for the rendered markdown (mirrors FETCH_MAX_CHARS callers). */
  maxChars?: number | undefined;
  /** Settings preference; default "auto" = static-first, donsetch → crawl4ai. */
  engine?: string | undefined;
  /** Testing seam: engine implementations in priority order. */
  engines?: WebFetchEngine[];
}

export interface WebFetchEngine {
  readonly name: "donsetch" | "crawl4ai";
  render(
    url: string,
    ctx: {
      focus?: string | undefined;
      maxChars?: number | undefined;
      /** donsetch `--tier` when escalating past a static HTTP access denial. */
      donsetchTier?: "auto" | "1" | "2" | undefined;
    }
  ): Promise<RenderedPage | null>;
}

export interface RenderedPage {
  markdown: string;
  /** Escape-trace / provenance detail (tier, quality) from the engine. */
  detail?: string;
}

function buildDefaultEngines(): WebFetchEngine[] {
  return [
    {
      name: "donsetch",
      render: (url, opts) =>
        runDonsetchFetch(url, {
          ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
          ...(opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}),
          ...(opts.donsetchTier !== undefined ? { tier: opts.donsetchTier } : {})
        })
    },
    {
      name: "crawl4ai",
      render: async (url, opts) => {
        const crawled = await runCrawl4Ai(url, { deep: opts.focus !== undefined });
        if (!crawled?.markdown?.trim()) return null;
        return { markdown: crawled.markdown };
      }
    }
  ];
}

function preferenceChain(engine: string | undefined): string[] {
  switch (engine) {
    case "static":
      return [];
    case "donsetch":
      return ["donsetch"];
    case "crawl4ai":
      return ["crawl4ai"];
    default:
      return ["donsetch", "crawl4ai"];
  }
}

function engineUsable(name: string): boolean {
  // Availability probes live in the adapters (they return null when their
  // binary is missing), so nothing to check here — keep the chain cheap.
  return name === "donsetch" || name === "crawl4ai";
}

/**
 * "donsetch-first": skip the static attempt entirely and fetch through
 * donsetch's Chrome-true stack from the start — no escalation trigger can
 * misread a bot wall, and no wasted static roundtrip. When the binary is
 * unavailable or fails, the caller's static path takes over unchanged.
 */
export async function fetchWithPreferredEngine(
  url: string,
  ctx: EscalationContext & {
    staticFetch: () => Promise<WebFetchPageResult>;
  }
): Promise<WebFetchPageResult> {
  const runStatic = (): Promise<WebFetchPageResult> => ctx.staticFetch();

  if (ctx.engine !== "donsetch-first") return runStatic();
  if (!validateFetchUrl(url).ok) return runStatic();

  const focus = ctx.goal ?? undefined;
  const maxChars = ctx.maxChars ?? undefined;
  const pool = ctx.engines ?? buildDefaultEngines();
  const donsetch = pool.find((engine) => engine.name === "donsetch");
  const rendered = donsetch
    ? await donsetch.render(url, { focus, maxChars }).catch((error: unknown) => {
        noteSuppressedError("web-fetch-engine.fetchWithPreferredEngine", error, "probe");
        return null;
      })
    : null;
  if (!rendered || rendered.markdown.trim().length === 0) return runStatic();

  return {
    requestedUrl: url,
    finalUrl: url,
    redirected: false,
    content: rendered.markdown.slice(0, ctx.maxChars ?? 16_000),
    engine: "donsetch",
    ...(rendered.detail ? { engineDetail: rendered.detail } : {})
  };
}

/**
 * Escalate a static fetch result to a JS-capable engine when warranted.
 * Returns the original page untouched when no trigger fires, the setting
 * disables escalation, the URL fails the SSRF plane, or every engine
 * declines — escalation is additive, never destructive.
 */
export async function escalateFetch(
  url: string,
  page: WebFetchPageResult,
  ctx: EscalationContext
): Promise<WebFetchPageResult> {
  if (!shouldEscalate(page, ctx.wantJs)) return page;
  if (!validateFetchUrl(url).ok) return page;

  const chain = preferenceChain(ctx.engine).filter(engineUsable);
  const engines = ctx.engines ?? buildDefaultEngines();
  const focus = ctx.goal ?? undefined;
  const maxChars = ctx.maxChars ?? undefined;
  const donsetchTier = donsetchTierForEscalation(page);
  for (const name of chain) {
    const engine = engines.find((candidate) => candidate.name === name);
    if (!engine) continue;
    const rendered = await engine
      .render(url, {
        focus,
        maxChars,
        ...(name === "donsetch" && donsetchTier ? { donsetchTier } : {})
      })
      .catch((error: unknown) => {
        noteSuppressedError("web-fetch-engine.escalateFetch", error, "probe");
        return null;
      });
    if (!rendered || rendered.markdown.trim().length === 0) continue;
    return {
      requestedUrl: page.requestedUrl,
      finalUrl: page.finalUrl,
      redirected: page.redirected,
      content: rendered.markdown.slice(0, ctx.maxChars ?? 16_000),
      ...(rendered.detail ? { engineDetail: rendered.detail, engine: name } : { engine: name })
    };
  }
  return ctx.wantJs && chain.length > 0
    ? { ...page, content: page.content + NO_RENDERER_NOTE }
    : page;
}
