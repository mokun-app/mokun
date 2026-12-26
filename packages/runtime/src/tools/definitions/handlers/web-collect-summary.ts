/** What a web collection captured: coverage, errors, the browser-rendering advice and the summary file. */

import { asStringArray } from "../../../utils/tool-arg-utils.js";
import {
  capturedCollectFields,
  declaredCollectFields,
  lowSignalShare,
  type WebCollectPage,
  type WebCollectRecord
} from "./web-collect-records.js";

const WEB_COLLECT_DYNAMIC_MIN_RECORDS = 3;

const WEB_COLLECT_DYNAMIC_MIN_MARKDOWN_CHARS = 1_000;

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

/** The summary the model reads, also written beside the records. */
export function buildCollectSummary(input: {
  urls: string[];
  goal: string;
  schema: Record<string, unknown> | undefined;
  useCrawl4Ai: boolean;
  pages: WebCollectPage[];
  records: WebCollectRecord[];
  outputRecords: WebCollectRecord[];
  args: Record<string, unknown>;
  paths: { output: string; summary: string; raw: string };
}) {
  const { urls, goal, schema, useCrawl4Ai, pages, records, outputRecords, args, paths } = input;
  const engines = [...new Set(pages.map((page) => page.engine))];
  const diagnosis = diagnoseCollection(pages, records, outputRecords, args, schema);
  const { lowSignal, lowSignalCollection, declaredFields, capturedFields, missingFields } =
    diagnosis;
  const { fetchErrors, fetchFailed, dynamicBrowserRecommended, dynamicBrowserReason } = diagnosis;
  const { crawlErrors } = diagnosis;
  const structuredRecordCount = records.filter((record) => record.kind === "post").length;

  return {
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
    output_path: paths.output,
    summary_path: paths.summary,
    raw_markdown_path: paths.raw,
    writtenPaths: [paths.output, paths.summary, paths.raw],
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
}
