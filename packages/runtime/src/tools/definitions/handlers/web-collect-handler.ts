import { openValidatedOutputDir } from "../../../utils/harness-fs.js";
import { validateFetchUrl } from "../../web/web-search.js";
import { asStringArray, coerceJsonObject, coerceUrlArray } from "../../../utils/tool-arg-utils.js";
import {
  applySchemaMetricAliases,
  capturedCollectFields,
  declaredCollectFields,
  dedupeWebCollectRecords,
  extractMarkdownTitle,
  extractRecordsFromMarkdown,
  lowSignalShare,
  resolveCollectOutputs,
  slugFromUrl,
  type WebCollectPage,
  type WebCollectRecord
} from "./web-collect-records.js";
import { runCrawl4Ai } from "./web-crawl4ai.js";
import { fetchWithPrefetchCache } from "./web-prefetch-cache.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { progressHostLabel, reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { missingTargetError } from "../../tool-arg-targets.js";
import { reportCollectTargets } from "../../../utils/tool-call-context.js";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";

import { truncate } from "../../../utils/text-utils.js";
const WEB_COLLECT_MAX_URLS = 4; // @provenance cap
const WEB_COLLECT_DEFAULT_MAX_ITEMS = 100;
const WEB_COLLECT_MAX_ITEMS = 500; // @provenance cap
const WEB_COLLECT_MAX_MARKDOWN_CHARS = 240_000; // @provenance cap
const WEB_COLLECT_DYNAMIC_MIN_RECORDS = 3;
const WEB_COLLECT_DYNAMIC_MIN_MARKDOWN_CHARS = 1_000;

async function collectPage(
  workspaceRoot: string,
  url: string,
  useCrawl4Ai: boolean,
  deps: WebToolHandlerDeps
): Promise<WebCollectPage> {
  let crawlError: string | undefined;
  let fetchError: string | undefined;
  let markdown = "";
  let engine: WebCollectPage["engine"] = "web_fetch";

  if (useCrawl4Ai) {
    const crawled = await runCrawl4Ai(url);
    if (crawled?.markdown) {
      markdown = crawled.markdown;
      engine = "crawl4ai";
    } else {
      crawlError =
        crawled === null
          ? "Crawl4AI is not installed or no Python executable was found."
          : crawled.error;
    }
  }

  if (!markdown) {
    const fetched = await fetchWithPrefetchCache(workspaceRoot, url, deps.webSearch.fetchUrl);
    if (fetched.failure !== undefined) fetchError = fetched.failure;
    else markdown = truncate(fetched.content, WEB_COLLECT_MAX_MARKDOWN_CHARS, "");
  }

  const pageTitle = extractMarkdownTitle(markdown);
  return {
    url,
    engine,
    markdown,
    ...(pageTitle ? { title: pageTitle } : {}),
    ...(crawlError ? { crawlError } : {}),
    ...(fetchError !== undefined ? { fetchError } : {})
  };
}

/** The records of every page up to `maxItems`, deduped across pages and re-numbered. */
function collectRecords(pages: WebCollectPage[], maxItems: number): WebCollectRecord[] {
  const collected: WebCollectRecord[] = [];
  for (const page of pages) {
    if (collected.length >= maxItems) break;
    const remaining = maxItems - collected.length;
    collected.push(...extractRecordsFromMarkdown(page.markdown, page.url, remaining));
  }
  // Cross-page dedupe (per-page extraction only dedupes within a page), then
  // re-id so the persisted ledger is contiguous.
  return dedupeWebCollectRecords(collected).map((record, index) => ({
    ...record,
    id: `${index + 1}`
  }));
}

/** What the capture holds: field coverage, fetch and crawl errors, and whether browser rendering is needed. */
function diagnoseCollection(
  pages: WebCollectPage[],
  records: WebCollectRecord[],
  outputRecords: WebCollectRecord[],
  args: Record<string, unknown>,
  schema: Record<string, unknown> | undefined
) {
  const totalMarkdownChars = pages.reduce((sum, page) => sum + page.markdown.length, 0);
  const lowSignal = lowSignalShare(records);
  const lowSignalCollection = records.length > 0 && lowSignal >= 0.6;

  // Did the records carry the fields the model declared? A declared `likes`
  // that no record has is a failed scrape even when the record count looks healthy.
  const { fields: declaredFields, metricFields: declaredMetricFields } = declaredCollectFields(
    asStringArray(args.fields, 20),
    schema
  );
  const capturedFields = capturedCollectFields(declaredFields, outputRecords);
  const missingFields = declaredFields.filter((field) => !capturedFields.includes(field));
  const requestedMetricsMissing =
    declaredMetricFields.length > 0 &&
    declaredMetricFields.every((field) => !capturedFields.includes(field));

  // A page that never loaded is not a thin page: browser rendering cannot help it.
  const fetchErrors = pages
    .filter((page) => page.fetchError !== undefined)
    .map((page) => ({ url: page.url, error: page.fetchError }));
  const fetchFailed = fetchErrors.length === pages.length;
  const dynamicBrowserRecommended =
    !fetchFailed &&
    (records.length < WEB_COLLECT_DYNAMIC_MIN_RECORDS ||
      totalMarkdownChars < WEB_COLLECT_DYNAMIC_MIN_MARKDOWN_CHARS ||
      lowSignalCollection ||
      requestedMetricsMissing);
  const crawlErrors = pages
    .filter((page) => page.crawlError)
    .map((page) => ({ url: page.url, error: page.crawlError }));

  let dynamicBrowserReason: string | undefined;
  if (dynamicBrowserRecommended) {
    if (
      requestedMetricsMissing &&
      !lowSignalCollection &&
      records.length >= WEB_COLLECT_DYNAMIC_MIN_RECORDS
    ) {
      dynamicBrowserReason = `Collection captured ${records.length} record(s) but none contain the requested metric field(s) (${declaredMetricFields.join(", ")}). These counts are likely rendered client-side. Re-collect with browser-rendered/dynamic collection, and do NOT build a dashboard reporting zeros from this capture.`;
    } else if (lowSignalCollection) {
      dynamicBrowserReason = `Static collection captured ${records.length} record(s) but ~${Math.round(lowSignal * 100)}% look like site navigation/boilerplate (login, menu, posts, followers) rather than the target data. The page likely renders content client-side — re-collect with browser-rendered/dynamic collection, and do NOT analyze or build artifacts from this low-signal capture.`;
    } else {
      dynamicBrowserReason = `Static collection produced ${records.length} record(s) and ${totalMarkdownChars} markdown chars; use browser-rendered collection for client-side or infinite-scroll pages.`;
    }
  }

  return {
    lowSignal,
    lowSignalCollection,
    declaredFields,
    capturedFields,
    missingFields,
    fetchErrors,
    fetchFailed,
    dynamicBrowserRecommended,
    dynamicBrowserReason,
    crawlErrors
  };
}

export async function handleWebCollect(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string> {
  const urls = Array.from(
    new Set([
      ...coerceUrlArray(args.urls, WEB_COLLECT_MAX_URLS),
      ...coerceUrlArray(args.url, WEB_COLLECT_MAX_URLS)
    ])
  ).slice(0, WEB_COLLECT_MAX_URLS);
  if (urls.length === 0) {
    return JSON.stringify({ success: false, error: missingTargetError("web_collect") });
  }

  for (const url of urls) {
    const validation = validateFetchUrl(url);
    if (!validation.ok) {
      return JSON.stringify({ success: false, error: validation.reason, url });
    }
  }

  const parsedMax = parseInt(String(args.max_items), 10);
  const maxItems =
    !Number.isNaN(parsedMax) && parsedMax > 0
      ? Math.max(1, Math.min(WEB_COLLECT_MAX_ITEMS, parsedMax))
      : WEB_COLLECT_DEFAULT_MAX_ITEMS;
  const goal = typeof args.goal === "string" ? args.goal.trim().slice(0, 1_000) : "";
  const useCrawl4Ai = args.use_crawl4ai !== false;
  const schema = coerceJsonObject(args.schema) ?? undefined;
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const defaultRel = `.mokun/web-collections/${slugFromUrl(urls[0]!)}-${timestamp}.jsonl`;
  let outputs: ReturnType<typeof resolveCollectOutputs>;
  try {
    outputs = resolveCollectOutputs(workspaceRoot, args.path, defaultRel, deps);
  } catch {
    return JSON.stringify({
      success: false,
      retryable: true,
      error:
        "web_collect: `path` escapes the workspace root — pass a workspace-relative output path (or omit it for the default .mokun/web-collections location)."
    });
  }
  const { output } = outputs;
  const { abs: summaryAbs, rel: summaryRel } = outputs.summary;
  const { abs: rawAbs, rel: rawRel } = outputs.raw;
  const reportOutput = output.rel;
  const reportSummary = summaryRel;
  const reportRaw = rawRel;

  await openValidatedOutputDir(workspaceRoot, output.abs);
  for (const rel of [output.rel, summaryRel, rawRel, outputs.dynamicRaw.rel]) {
    deps.checkpointManager?.recordBeforeWrite(rel);
  }
  reportCollectTargets({
    output,
    summary: outputs.summary,
    dynamicRaw: outputs.dynamicRaw
  });

  const pages: WebCollectPage[] = [];
  for (const [index, url] of urls.entries()) {
    reportToolProgress({
      activity: phrase("progress.collecting_page", {
        index: index + 1,
        count: urls.length,
        host: progressHostLabel(url)
      })
    });
    pages.push(await collectPage(workspaceRoot, url, useCrawl4Ai, deps));
  }

  const records = collectRecords(pages, maxItems);

  const outputRecords = applySchemaMetricAliases(records, schema);
  const jsonl = outputRecords.map((record) => JSON.stringify(record)).join("\n");
  const rawMarkdown = pages
    .map((page) => `# ${page.url}\n\n${page.markdown || "(no content collected)"}`)
    .join("\n\n---\n\n");
  const engines = [...new Set(pages.map((page) => page.engine))];
  const diagnosis = diagnoseCollection(pages, records, outputRecords, args, schema);
  const { lowSignal, lowSignalCollection, declaredFields, capturedFields, missingFields } =
    diagnosis;
  const { fetchErrors, fetchFailed, dynamicBrowserRecommended, dynamicBrowserReason } = diagnosis;
  const { crawlErrors } = diagnosis;
  const structuredRecordCount = records.filter((record) => record.kind === "post").length;

  const summary = {
    success: !fetchFailed,
    error: fetchFailed
      ? `web_collect: none of the ${pages.length} URL(s) could be fetched — ${fetchErrors.map((entry) => `${entry.url}: ${entry.error}`).join("; ")}`
      : undefined,
    mode: "web_collection",
    urls,
    goal,
    schema: schema ?? undefined,
    record_count: records.length,
    structured_record_count: structuredRecordCount,
    output_path: reportOutput,
    summary_path: reportSummary,
    raw_markdown_path: reportRaw,
    writtenPaths: [reportOutput, reportSummary, reportRaw],
    engines,
    crawl4ai_used: engines.includes("crawl4ai"),
    fields_requested: declaredFields.length > 0 ? declaredFields : undefined,
    fields_captured: declaredFields.length > 0 ? capturedFields : undefined,
    fields_missing: missingFields.length > 0 ? missingFields : undefined,
    dynamic_browser_recommended: dynamicBrowserRecommended,
    low_signal_collection: lowSignalCollection,
    low_signal_ratio: Number(lowSignal.toFixed(2)),
    dynamic_browser_reason: dynamicBrowserReason,
    // One-line, high-visibility flag so chat-mode models notice an incomplete
    // capture without parsing the whole summary.
    attention: fetchFailed
      ? "⚠ Nothing was collected: every URL failed to fetch (see error). Do not build an artifact from this run."
      : missingFields.length > 0
        ? `⚠ Requested field(s) not captured: ${missingFields.join(", ")}. Do not build an artifact reporting zeros — recollect first.`
        : dynamicBrowserRecommended
          ? "⚠ This static capture is thin/low-signal. A dynamic re-collection is recommended before analysis."
          : undefined,
    crawl4ai_errors: crawlErrors,
    fetch_errors: fetchErrors.length > 0 ? fetchErrors : undefined,
    pages: pages.map((page) => ({
      url: page.url,
      engine: page.engine,
      title: page.title,
      markdown_chars: page.markdown.length,
      error: page.fetchError
    })),
    install_hint:
      !engines.includes("crawl4ai") && useCrawl4Ai
        ? "Install Crawl4AI for dynamic/full-page collection: pip install -U crawl4ai && crawl4ai-setup"
        : undefined,
    next_step: fetchFailed
      ? "Every URL failed to fetch (see error and pages[].error). Fix the URL or its access and retry; browser-rendered collection cannot help a page that never loaded."
      : dynamicBrowserRecommended
        ? `${dynamicBrowserReason ?? "Static capture is incomplete."} Browser-rendered/dynamic collection runs automatically when an engine is available; otherwise install Crawl4AI or connect a Playwright MCP. Do NOT build a dashboard from this capture until the requested data is present.`
        : "Read the JSONL ledger or summary, then analyze from persisted records. Do not repeat screenshots to remember collected data."
  };

  await Promise.all([
    writeFileAtomicAsync(output.abs, jsonl + (jsonl ? "\n" : "")),
    writeFileAtomicAsync(summaryAbs, JSON.stringify(summary, null, 2)),
    writeFileAtomicAsync(rawAbs, rawMarkdown.slice(0, WEB_COLLECT_MAX_MARKDOWN_CHARS * urls.length))
  ]);

  return JSON.stringify(summary);
}
