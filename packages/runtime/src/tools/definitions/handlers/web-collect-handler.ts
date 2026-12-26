import { openValidatedOutputDir } from "../../../utils/harness-fs.js";
import { validateFetchUrl } from "../../web/web-search.js";
import { coerceJsonObject, coerceUrlArray } from "../../../utils/tool-arg-utils.js";
import {
  applySchemaMetricAliases,
  dedupeWebCollectRecords,
  extractMarkdownTitle,
  extractRecordsFromMarkdown,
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
import { buildCollectSummary } from "./web-collect-summary.js";
const WEB_COLLECT_MAX_URLS = 4; // @provenance cap
const WEB_COLLECT_DEFAULT_MAX_ITEMS = 100;
const WEB_COLLECT_MAX_ITEMS = 500; // @provenance cap
const WEB_COLLECT_MAX_MARKDOWN_CHARS = 240_000; // @provenance cap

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

function parseCollectOptions(args: Record<string, unknown>) {
  const parsedMax = parseInt(String(args.max_items), 10);
  const maxItems =
    !Number.isNaN(parsedMax) && parsedMax > 0
      ? Math.max(1, Math.min(WEB_COLLECT_MAX_ITEMS, parsedMax))
      : WEB_COLLECT_DEFAULT_MAX_ITEMS;
  const goal = typeof args.goal === "string" ? args.goal.trim().slice(0, 1_000) : "";
  const useCrawl4Ai = args.use_crawl4ai !== false;
  const schema = coerceJsonObject(args.schema) ?? undefined;
  return { maxItems, goal, useCrawl4Ai, schema };
}

/** The pages in order, one at a time, with progress per page. */
async function collectPages(
  workspaceRoot: string,
  urls: readonly string[],
  useCrawl4Ai: boolean,
  deps: WebToolHandlerDeps
): Promise<WebCollectPage[]> {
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
  return pages;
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

  const { maxItems, goal, useCrawl4Ai, schema } = parseCollectOptions(args);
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

  await openValidatedOutputDir(workspaceRoot, output.abs);
  for (const rel of [output.rel, summaryRel, rawRel, outputs.dynamicRaw.rel]) {
    deps.checkpointManager?.recordBeforeWrite(rel);
  }
  reportCollectTargets({
    output,
    summary: outputs.summary,
    dynamicRaw: outputs.dynamicRaw
  });

  const pages = await collectPages(workspaceRoot, urls, useCrawl4Ai, deps);

  const records = collectRecords(pages, maxItems);

  const outputRecords = applySchemaMetricAliases(records, schema);
  const jsonl = outputRecords.map((record) => JSON.stringify(record)).join("\n");
  const rawMarkdown = pages
    .map((page) => `# ${page.url}\n\n${page.markdown || "(no content collected)"}`)
    .join("\n\n---\n\n");
  const summary = buildCollectSummary({
    urls,
    goal,
    schema,
    useCrawl4Ai,
    pages,
    records,
    outputRecords,
    args,
    paths: { output: output.rel, summary: summaryRel, raw: rawRel }
  });

  await Promise.all([
    writeFileAtomicAsync(output.abs, jsonl + (jsonl ? "\n" : "")),
    writeFileAtomicAsync(summaryAbs, JSON.stringify(summary, null, 2)),
    writeFileAtomicAsync(rawAbs, rawMarkdown.slice(0, WEB_COLLECT_MAX_MARKDOWN_CHARS * urls.length))
  ]);

  return JSON.stringify(summary);
}
