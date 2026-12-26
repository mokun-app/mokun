import {
  DEFAULT_WEB_RESEARCH_GOAL,
  resolveResearchNotesPath,
  type ResearchRunSection
} from "../../web/web-research-ledger.js";
import { crawlFetchGraph } from "../../web/web-fetch-crawl.js";
import { sanitizeFetchAuthHeaders } from "../../web/web-fetch-auth.js";
import { coerceUrlArray } from "../../../utils/tool-arg-utils.js";
import {
  cachedRenderedPage,
  fetchWithPrefetchCache,
  rememberFetchedPage
} from "./web-prefetch-cache.js";
import {
  processWebFetchPage,
  researchLedgerPath,
  type WebPageRelevance
} from "./web-fetch-digest.js";
import {
  prependWebFetchRedirectNotice,
  prependWebFetchEngineNotice,
  withFailureAdvice,
  type WebFetchPageResult
} from "../../web/web-fetch-result.js";
import { FETCH_READ_MAX_CHARS } from "../../web/web-search-page-fetch.js";
import { escalateFetch, fetchWithPreferredEngine, isBlockedFetchPage } from "./web-fetch-engine.js";
import { WEB_FANOUT_MAX_URLS, type WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { progressHostLabel, reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { missingTargetError } from "../../tool-arg-targets.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { attachDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import { faviconOriginKey } from "../../browser-pane/browser-pane-favicon-origin.js";
import { truncate } from "../../../utils/text-utils.js";
import { isPlainReRead, researchRunSections, renderRunSection } from "./web-fetch-reread.js";
async function maybeRenderJavascript(
  url: string,
  fetchStatic: () => Promise<WebFetchPageResult>,
  wantJs: boolean,
  deps: WebToolHandlerDeps
): Promise<WebFetchPageResult> {
  const ctx = {
    wantJs,
    maxChars: FETCH_READ_MAX_CHARS,
    engine: deps.webFetchEngine || undefined,
    staticFetch: fetchStatic
  };
  // donsetch-first fetches through the Chrome-true engine without a static
  // attempt; every other preference runs static first and escalates on the
  // trigger vocabulary (JS shell / empty / bot-wall markers).
  if (ctx.engine === "donsetch-first") {
    return fetchWithPreferredEngine(url, ctx);
  }
  const page = await fetchStatic();
  return escalateFetch(url, page, ctx);
}

/**
 * Resolve a page through the session fetch cache at both layers: the static
 * fetch (shared with search prefetch) and the engine render above it. A page
 * this run already read — by deep_research or an earlier web_fetch — is never
 * fetched or rendered again while the cache holds it. Authed fetches bypass.
 */
function boundFetch(
  workspaceRoot: string,
  deps: WebToolHandlerDeps,
  extraHeaders: Record<string, string>,
  wantJs: boolean
): (url: string) => Promise<WebFetchPageResult> {
  const skipCache = Object.keys(extraHeaders).length > 0;
  const fetchOnce = (target: string) =>
    skipCache ? deps.webSearch.fetchUrl(target, extraHeaders) : deps.webSearch.fetchUrl(target);
  return async (url: string) => {
    const rendered = skipCache ? null : cachedRenderedPage(workspaceRoot, url);
    if (rendered) return rendered;
    const page = await maybeRenderJavascript(
      url,
      () => fetchWithPrefetchCache(workspaceRoot, url, fetchOnce, { skipCache }),
      wantJs,
      deps
    );
    if (!skipCache && page.engine) rememberFetchedPage(workspaceRoot, url, page);
    return page;
  };
}

/**
 * Outcome of reading one page. Only `read` is a source: `not_relevant` was
 * read and judged empty for the goal, `blocked` is an access denial or bot
 * wall that survived escalation, `failed` never produced a page.
 */
export type WebPageReadStatus = "read" | "not_relevant" | "blocked" | "failed";

export interface WebPageRead {
  /** The URL as requested. */
  url: string;
  finalUrl: string;
  status: WebPageReadStatus;
  /** Model-facing excerpt (digest / goal passages), or the failure text. */
  excerpt: string;
  /** `# Title` of the page, when it has one. */
  title?: string;
  relevance?: WebPageRelevance;
  page?: WebFetchPageResult;
  /** The site's icon, for a page that was loaded (`web-page-favicon.ts`). */
  favicon?: string;
}

const BLOCKED_EXCERPT_CHARS = 400;

/** The excerpt of a page nothing was read from (a failure, or an access denial / bot wall), else undefined. */
function unreadExcerpt(page: Pick<WebFetchPageResult, "content" | "failure">): string | undefined {
  if (page.failure !== undefined) return withFailureAdvice(page.content, page.failure);
  if (!isBlockedFetchPage(page)) return undefined;
  return `[blocked: the site answered with an access denial or bot wall — nothing of the page was read]\n${truncate(page.content, BLOCKED_EXCERPT_CHARS, "")}`;
}

function pageTitle(content: string): string | undefined {
  const title = content.match(/^# (.+)$/m)?.[1]?.trim();
  return title ? truncate(title, 160, "") : undefined;
}

async function readOnePage(
  url: string,
  goal: string,
  fetchPage: (url: string) => Promise<WebFetchPageResult>,
  deps: WebToolHandlerDeps
): Promise<WebPageRead> {
  try {
    const page = await fetchPage(url);
    const base = { url, finalUrl: page.finalUrl || url, page };
    const unread = unreadExcerpt(page);
    if (page.failure !== undefined) return { ...base, status: "failed", excerpt: unread! };
    const title = pageTitle(page.content);
    if (unread !== undefined) {
      return { ...base, ...(title ? { title } : {}), status: "blocked", excerpt: unread };
    }
    // The page's site answered, so its icon may be asked for while the page is digested.
    const [processed, favicon] = await Promise.all([
      processWebFetchPage(page.content, page.finalUrl, goal, deps),
      deps.webSearch.favicon?.(page) ?? null
    ]);
    return {
      ...base,
      ...(title ? { title } : {}),
      ...(favicon ? { favicon } : {}),
      status: processed.relevance === "not_relevant" ? "not_relevant" : "read",
      relevance: processed.relevance,
      excerpt: processed.excerpt
    };
  } catch (err) {
    return {
      url,
      finalUrl: url,
      status: "failed",
      excerpt: `Error: ${unknownErrorMessage(err, "fetch failed")}`
    };
  }
}

/**
 * Read pages through the session cache, the engine slot and the one reading
 * step — the structured core of web_fetch that deep_research calls directly.
 * Every URL given is read (no cap here; the model-facing web_fetch caps and
 * reports its own fan-out).
 */
export async function readWebPages(
  workspaceRoot: string,
  urls: readonly string[],
  goal: string,
  deps: WebToolHandlerDeps,
  options: { wantJs?: boolean; extraHeaders?: Record<string, string> } = {}
): Promise<WebPageRead[]> {
  const fetchPage = boundFetch(
    workspaceRoot,
    deps,
    options.extraHeaders ?? {},
    options.wantJs === true
  );
  let pagesDone = 0;
  return Promise.all(
    urls.map(async (url) => {
      try {
        return await readOnePage(url, goal, fetchPage, deps);
      } finally {
        pagesDone += 1;
        if (urls.length > 1) {
          reportToolProgress({
            activity: phrase("progress.read_pages", {
              done: pagesDone,
              total: urls.length,
              host: progressHostLabel(url)
            })
          });
        }
      }
    })
  );
}

function renderPageRead(read: WebPageRead): string {
  if (!read.page || read.status === "failed") return read.excerpt;
  return prependWebFetchEngineNotice(
    prependWebFetchRedirectNotice(read.excerpt, read.page),
    read.page.engine,
    read.page.engineDetail
  );
}

/**
 * The notes file the call names, as the ledger resolved it. The pages are what
 * was asked for: a file the ledger cannot take is skipped with a note instead of
 * failing the reads.
 */
function requestedResearchNotes(
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): { notesPath: string | undefined; notesNote: string } {
  const requestedNotes =
    typeof args.notes_path === "string" && args.notes_path.trim()
      ? args.notes_path.trim()
      : undefined;
  let notesPath: string | undefined;
  let notesNote = "";
  if (requestedNotes) {
    try {
      notesPath = resolveResearchNotesPath(deps.workspaceRoot, requestedNotes).rel;
    } catch (error) {
      notesNote = `\n\n[notes_path not used: ${unknownErrorMessage(error)}]`;
    }
  }
  return { notesPath, notesNote };
}

interface CrawlLimits {
  depth: number;
  maxPages: number;
  sameHost: boolean;
}

function parseCrawlLimits(args: Record<string, unknown>): CrawlLimits {
  const crawlDepthRaw = Number(args.crawl_depth ?? args.crawlDepth);
  const depth = Number.isFinite(crawlDepthRaw)
    ? Math.max(0, Math.min(3, Math.floor(crawlDepthRaw)))
    : 0;
  const crawlMaxRaw = Number(args.crawl_max_pages ?? args.crawlMaxPages);
  const maxPages = Number.isFinite(crawlMaxRaw)
    ? Math.max(1, Math.min(12, Math.floor(crawlMaxRaw)))
    : 6;
  const sameHost = args.crawl_same_host !== false && args.crawlSameHost !== false;
  return { depth, maxPages, sameHost };
}

/** `crawl_depth`: the pages linked from the start URLs, each read like a single page. */
async function crawlPages(
  urls: string[],
  crawl: CrawlLimits,
  read: {
    goal: string;
    deps: WebToolHandlerDeps;
    fetchPage: (url: string) => Promise<WebFetchPageResult>;
    ledger: ReturnType<typeof researchLedgerPath>;
    notesNote: string;
  }
): Promise<string> {
  const { goal, deps, fetchPage, ledger, notesNote } = read;
  const graph = await crawlFetchGraph({
    startUrls: urls,
    fetchUrl: fetchPage,
    maxDepth: crawl.depth,
    maxPages: crawl.maxPages,
    sameHost: crawl.sameHost
  });
  const bodies: string[] = [];
  for (const page of graph) {
    const excerpt =
      unreadExcerpt(page) ??
      (await processWebFetchPage(page.content, page.url, goal, deps)).excerpt;
    bodies.push(`=== ${page.url} (depth ${page.depth}) ===\n${excerpt}`);
  }
  return (
    `${bodies.join("\n\n")}\n\n` +
    `---\nCrawl graph: ${graph.length} page(s), depth ${crawl.depth}, same_host=${crawl.sameHost}.` +
    (ledger ? ` Accumulated research notes: ${ledger}` : "") +
    notesNote
  );
}

export async function handleWebFetch(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string> {
  const urls = Array.from(
    new Set([
      ...coerceUrlArray(args.urls, WEB_FANOUT_MAX_URLS),
      ...coerceUrlArray(args.url, WEB_FANOUT_MAX_URLS)
    ])
  ).slice(0, WEB_FANOUT_MAX_URLS);
  if (urls.length === 0) {
    return JSON.stringify({
      success: false,
      error: `${missingTargetError("web_fetch")} — \`url\` for one page, \`urls\` for 2-4. \`goal\`, \`fields\`, \`selectors\`, \`use_crawl4ai\` and \`render_javascript\` only shape how a page is read — they never name one.`
    });
  }
  // `research_goal` and `cookie` are host-side aliases; the wire offers `goal` and `headers`.
  const goal =
    (typeof args.goal === "string" && args.goal.trim()) ||
    (typeof args.research_goal === "string" && args.research_goal.trim()) ||
    DEFAULT_WEB_RESEARCH_GOAL;
  const { notesPath, notesNote } = requestedResearchNotes(args, deps);
  const fetchDeps: WebToolHandlerDeps = notesPath
    ? { ...deps, researchNotesPath: notesPath }
    : deps;
  const ledger = researchLedgerPath(fetchDeps);
  const wantJs = args.render_javascript === true || args.renderJavascript === true;
  const extraHeaders = sanitizeFetchAuthHeaders(args.headers, args.cookie);
  const fetchPage = boundFetch(workspaceRoot, fetchDeps, extraHeaders, wantJs);
  const crawl = parseCrawlLimits(args);

  if (crawl.depth > 0) {
    return crawlPages(urls, crawl, { goal, deps: fetchDeps, fetchPage, ledger, notesNote });
  }

  const known = isPlainReRead(args)
    ? await researchRunSections(deps.workspaceRoot, urls, notesPath)
    : new Map<string, ResearchRunSection>();
  const toRead = urls.filter((url) => !known.has(url));
  const reads =
    toRead.length > 0
      ? await readWebPages(workspaceRoot, toRead, goal, fetchDeps, { wantJs, extraHeaders })
      : [];
  const rendered = new Map<string, string>([
    ...[...known].map(([url, kept]): [string, string] => [url, renderRunSection(kept)]),
    ...reads.map((read): [string, string] => [read.url, renderPageRead(read)])
  ]);
  if (urls.length === 1) {
    const only = rendered.get(urls[0]!) ?? "";
    return withPageIcons(
      (ledger ? `${only}\n\n[Research notes: ${ledger}]` : only) + notesNote,
      reads
    );
  }
  const fetched = urls.map((url) => `=== ${url} ===\n${rendered.get(url) ?? ""}`).join("\n\n");
  if (!ledger) return withPageIcons(fetched + notesNote, reads);
  return withPageIcons(
    `${fetched}\n\n` +
      `---\nAccumulated research notes: ${ledger} ` +
      `(workspace_read before synthesizing deliverables; do not refetch these URLs).` +
      notesNote,
    reads
  );
}

/**
 * The icons of the pages that were loaded, as display-only sources: the first
 * loaded page of each site carries its site's icon, which the clients show on
 * every source row of that site.
 */
export function withPageIcons(
  output: string,
  pages: ReadonlyArray<{ url: string; favicon?: string | undefined }>
): string {
  const sites = new Set<string>();
  const sources: Array<{ url: string; favicon: string }> = [];
  for (const { url, favicon } of pages) {
    const site = favicon ? faviconOriginKey(url) : null;
    if (!favicon || site === null || sites.has(site)) continue;
    sites.add(site);
    sources.push({ url, favicon });
  }
  return sources.length > 0 ? attachDualChannelTrailer(output, { sources }) : output;
}
