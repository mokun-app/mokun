/**
 * Native page scrape — structured records from one URL without the JSONL
 * collection ledger. Reuses the web_collect markdown extractor.
 */

import { asStringArray } from "../../../utils/tool-arg-utils.js";
import { extractRecordsFromMarkdown, type WebCollectRecord } from "./web-collect-records.js";
import { fetchWithPrefetchCache } from "./web-prefetch-cache.js";
import { FETCH_MAX_CHARS } from "../../web/web-search-page-fetch.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { runCrawl4Ai } from "./web-crawl4ai.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

function applyFieldFilter(records: WebCollectRecord[], fields: string[]): WebCollectRecord[] {
  if (fields.length === 0) return records;
  const needles = fields.map((field) => field.toLowerCase());
  return records.filter((record) => {
    const hay =
      `${record.title ?? ""} ${record.text} ${record.kind} ${Object.keys(record.metrics ?? {}).join(" ")}`.toLowerCase();
    return needles.some((needle) => hay.includes(needle) || record.metrics?.[needle] != null);
  });
}

function extractSelectorHits(
  markdown: string,
  selectors: Record<string, string>
): Record<string, string[]> {
  const hits: Record<string, string[]> = {};
  for (const [name, pattern] of Object.entries(selectors)) {
    if (!name.trim() || !pattern.trim()) continue;
    try {
      const re = new RegExp(pattern, "giu");
      const values = Array.from(markdown.matchAll(re), (match) => match[0].slice(0, 400)).slice(
        0,
        40
      );
      if (values.length > 0) hits[name.trim()] = values;
    } catch (error) {
      // Invalid caller regex — skip that field rather than failing the scrape.
      noteSuppressedError("web-scrape-handler.extractSelectorHits", error, "probe");
    }
  }
  return hits;
}

export async function handleWebScrape(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string> {
  const url = typeof args.url === "string" ? args.url.trim() : "";
  if (!url.startsWith("http")) {
    return JSON.stringify({ success: false, error: "web_scrape requires an http(s) `url`." });
  }
  const maxItemsRaw = Number(args.max_items ?? args.maxItems);
  const maxItems = Number.isFinite(maxItemsRaw)
    ? Math.max(1, Math.min(200, Math.floor(maxItemsRaw)))
    : 50;
  const fields = asStringArray(args.fields, 20);
  const wantJs = args.render_javascript === true || args.renderJavascript === true;
  let page = await fetchWithPrefetchCache(workspaceRoot, url, deps.webSearch.fetchUrl);
  if (wantJs || /JavaScript-rendered/i.test(page.content)) {
    const crawled = await runCrawl4Ai(url, { deep: wantJs });
    const markdown = crawled?.markdown?.trim() ?? "";
    if (markdown.length >= 200) {
      page = webFetchPageFromContent(
        markdown.slice(0, FETCH_MAX_CHARS),
        page.requestedUrl,
        page.finalUrl
      );
    }
  }
  if (page.failure !== undefined) {
    return JSON.stringify({ success: false, url, error: page.failure });
  }
  const records = applyFieldFilter(
    extractRecordsFromMarkdown(page.content, page.finalUrl || url, maxItems),
    fields
  );
  const selectors =
    args.selectors && typeof args.selectors === "object" && !Array.isArray(args.selectors)
      ? extractSelectorHits(page.content, args.selectors as Record<string, string>)
      : {};
  return JSON.stringify({
    success: true,
    url: page.finalUrl || url,
    count: records.length,
    records,
    ...(Object.keys(selectors).length > 0 ? { selectors } : {})
  });
}
