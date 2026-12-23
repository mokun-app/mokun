import { randomUUID } from "node:crypto";

import type { CollectTargets } from "../../tools/tool-call-context.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { AgentEventEmitter } from "../events.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ToolRegistry } from "../tool-registry.js";
import {
  applySchemaMetricAliases,
  ENGAGEMENT_METRIC_ORDER,
  runCrawl4AiDeepCollect,
  type WebCollectRecord
} from "../../tools/definitions/handlers/web-tool-handlers.js";
import { executeToolCalls, settleUnlessAborted } from "./tool-executor.js";
import type { ToolRequestSnapshot } from "./tool-snapshot.js";
import {
  coerceDynamicBrowserRecords,
  parseJsonObjectFromToolText,
  type WebCollectSummary
} from "./web-collection-policy.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";

/**
 * Generic feed/card selectors for dynamic browser collection.
 * No social-network brand paths.
 */
export const DYNAMIC_BROWSER_ITEM_SELECTORS = [
  "article",
  "[role='article']",
  "[role='listitem']",
  "a[href*='/status/']",
  "a[href*='/statuses/']",
  "a[href*='/post/']",
  "a[href*='/posts/']",
  "a[href*='/entry/']",
  "a[href*='/item/']",
  "a[href*='/p/']",
  ".post",
  ".status",
  ".card",
  "[class*='post']",
  "[class*='status']"
] as const;

/**
 * Relative permalink path segments common to feed items — not site brands.
 * Kept as a source string so the evaluate script and Node tests stay in sync.
 */
export const DYNAMIC_BROWSER_PERMALINK_RE_SOURCE = String.raw`\/(?:p|posts?|status(?:es)?|entr(?:y|ies)|items?|notes?|permalink)\/`;

export function findBrowserCollectionTools(toolNames: string[]): {
  navigate?: string;
  evaluate?: string;
} {
  const navigate = toolNames.find((name) => {
    const normalized = name.toLowerCase();
    return (
      normalized === "browser_navigate" ||
      normalized.endsWith("_browser_navigate") ||
      normalized.includes("browser_navigate") ||
      normalized.includes("page_goto") ||
      normalized.endsWith("_navigate")
    );
  });
  const evaluate = toolNames.find((name) => {
    const normalized = name.toLowerCase();
    return (
      normalized === "browser_evaluate" ||
      normalized.endsWith("_browser_evaluate") ||
      normalized.includes("browser_evaluate") ||
      normalized.includes("page_evaluate") ||
      normalized.endsWith("_evaluate")
    );
  });
  return {
    ...(navigate ? { navigate } : {}),
    ...(evaluate ? { evaluate } : {})
  };
}

export function buildDynamicBrowserEvaluateScript(
  maxItems: number,
  metricOrder: readonly string[] = ENGAGEMENT_METRIC_ORDER
): string {
  return `
async () => {
  const maxItems = ${maxItems};
  const metricOrder = ${JSON.stringify([...metricOrder])};
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const absolute = (value) => {
    try { return value ? new URL(value, location.href).href : undefined; } catch { return undefined; }
  };
  const clean = (value) => (value || "").replace(/\\s+/g, " ").trim();
  // Shared with the static markdown extractor: counts expand k/m suffixes and
  // thousands separators so "1.2k" → 1200.
  const parseNum = (raw) => {
    const s = String(raw).trim().toLowerCase();
    const m = s.match(/^([\\d.,]+)\\s*(k|m|mio|mln|b)?$/);
    if (!m) return NaN;
    let n = Number(m[1].replace(/\\.(?=\\d{3}\\b)/g, "").replace(",", "."));
    if (!isFinite(n)) return NaN;
    if (m[2] === "k") n *= 1e3;
    else if (m[2] === "m" || m[2] === "mio" || m[2] === "mln") n *= 1e6;
    else if (m[2] === "b") n *= 1e9;
    return Math.round(n);
  };
  // Counter rows ("24 0 1") carry no labels in any language: a short run of
  // integer tokens maps onto the shared metric order; the caller's declared
  // schema renames the positions afterwards.
  const metricsFromCounts = (node) => {
    const row = clean(node.innerText || node.textContent || "");
    if (!row || row.length > 60) return {};
    const tokens = row.match(/\\b\\d[\\d.,]*\\s*[kmb]?\\b/gi) || [];
    const nums = tokens.map(parseNum).filter((n) => isFinite(n));
    const metrics = {};
    nums.slice(0, metricOrder.length).forEach((v, i) => { metrics[metricOrder[i]] = v; });
    return metrics;
  };
  const seen = new Map();
  // Text weight in Latin-character equivalents (page-side copy of the dense
  // rule in utils/text-segmentation.ts): a Japanese title carries in 12
  // characters what an English one does in 36.
  const weigh = (t) =>
    [...t].reduce(
      (n, c) =>
        n + (/[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]/u.test(c) ? 3 : 1),
      0
    );
  const selectors = ${JSON.stringify([...DYNAMIC_BROWSER_ITEM_SELECTORS])};
  const permalinkRe = /${DYNAMIC_BROWSER_PERMALINK_RE_SOURCE}/i;
  const collect = () => {
    let nodes = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
    if (nodes.length < 3) {
      nodes = Array.from(document.querySelectorAll("a[href]")).filter((node) => {
        const href = node.getAttribute("href") || "";
        const text = clean(node.textContent);
        return permalinkRe.test(href) || weigh(text) > 30;
      });
    }
    for (const node of nodes) {
      const link = node.matches?.("a[href]") ? node : node.querySelector?.("a[href]");
      const href = absolute(link?.getAttribute?.("href"));
      const image = node.querySelector?.("img[src]");
      const imageUrl = absolute(image?.getAttribute?.("src"));
      const text = clean(node.innerText || node.textContent || "");
      if (!href && weigh(text) < 25 && !imageUrl) continue;
      const title =
        clean(node.querySelector?.("h1,h2,h3,[class*='title'],[class*='caption']")?.textContent) ||
        clean(link?.textContent) ||
        undefined;
      const key = href || imageUrl || text.slice(0, 180);
      if (!key || seen.has(key)) continue;
      const metrics = metricsFromCounts(node);
      seen.set(key, {
        kind: "dom_item",
        source_url: location.href,
        ...(title ? { title: title.slice(0, 240) } : {}),
        text: (text || title || href || imageUrl || "").slice(0, 2000),
        ...(href ? { url: href } : {}),
        ...(imageUrl ? { image_url: imageUrl } : {}),
        metrics
      });
      if (seen.size >= maxItems) break;
    }
  };

  let lastHeight = -1;
  let stableRounds = 0;
  for (let round = 0; round < 18 && seen.size < maxItems; round++) {
    collect();
    window.scrollTo({ top: document.body.scrollHeight, left: 0, behavior: "instant" });
    await sleep(900);
    collect();
    const height = document.body.scrollHeight;
    if (height === lastHeight) stableRounds += 1;
    else stableRounds = 0;
    lastHeight = height;
    if (stableRounds >= 3) break;
  }
  return {
    url: location.href,
    title: document.title,
    record_count: seen.size,
    records: Array.from(seen.values()).slice(0, maxItems)
  };
}`.trim();
}

export interface DynamicBrowserCollectionOptions {
  webCollectResult: string;
  orchestratorId: string;
  registry: ToolRegistry;
  middlewares: ToolMiddleware[];
  activeToolSnapshot: ToolRequestSnapshot | undefined;
  eventEmitter: AgentEventEmitter;
  /** The files the collect call resolved on the write plane; without them nothing is written. */
  targets: CollectTargets | undefined;
  /** The run's stop: no further navigation, no wait for the engine, no files. */
  abortSignal?: AbortSignal;
}

/** Records one dynamic engine extracted, with how it got them. */
interface CollectedRecords {
  records: WebCollectRecord[];
  engineLabel: string;
  toolsUsed?: { navigate: string; evaluate: string };
  rawPayload: unknown;
  pageTitle?: string | undefined;
}

/** The first page url the static collection saw. */
function resolveCollectionUrl(summary: WebCollectSummary): string | undefined {
  return Array.isArray(summary.urls)
    ? summary.urls.find((candidate): candidate is string => typeof candidate === "string")
    : typeof summary.url === "string"
      ? summary.url
      : undefined;
}

function resolveMaxItems(summary: WebCollectSummary): number {
  return Math.max(
    1,
    Math.min(
      500,
      typeof summary.record_count === "number" && summary.record_count > 0
        ? Math.max(summary.record_count, 100)
        : 100
    )
  );
}

/** A browser MCP (Playwright) is connected — drive it directly. */
async function collectViaBrowserTools(
  options: DynamicBrowserCollectionOptions,
  url: string,
  maxItems: number,
  navigate: string,
  evaluate: string
): Promise<CollectedRecords> {
  const { orchestratorId, registry, middlewares, activeToolSnapshot, eventEmitter } = options;
  const evaluateFunction = buildDynamicBrowserEvaluateScript(maxItems);
  const dynamicCalls: ProviderToolCall[] = [
    {
      id: `dynamic-web-collect-navigate-${randomUUID().slice(0, 8)}`,
      type: "function",
      function: { name: navigate, arguments: JSON.stringify({ url }) }
    },
    {
      id: `dynamic-web-collect-evaluate-${randomUUID().slice(0, 8)}`,
      type: "function",
      function: { name: evaluate, arguments: JSON.stringify({ function: evaluateFunction }) }
    }
  ];

  const dynamicResults = await executeToolCalls(
    dynamicCalls,
    registry,
    middlewares,
    {
      onStart: (tc) => {
        eventEmitter.emit({
          type: "tool_call",
          orchestratorId,
          toolName: tc.function.name,
          toolCallId: tc.id,
          arguments: tc.function.arguments
        });
      },
      onResult: (tc, outputText) => {
        eventEmitter.emit({
          type: "tool_result",
          orchestratorId,
          toolName: tc.function.name,
          toolCallId: tc.id,
          arguments: tc.function.arguments,
          output: outputText
        });
      }
    },
    activeToolSnapshot,
    "off",
    options.abortSignal
  );

  const evaluateOutput = dynamicResults.at(-1)?.content ?? "";
  const parsed = parseJsonObjectFromToolText(evaluateOutput);
  return {
    records: parsed ? coerceDynamicBrowserRecords(parsed, url) : [],
    engineLabel: "dynamic_browser",
    toolsUsed: { navigate, evaluate },
    rawPayload: parsed ?? { raw: evaluateOutput },
    pageTitle: typeof parsed?.title === "string" ? parsed.title : undefined
  };
}

/**
 * No browser MCP — fall back to Crawl4AI's own headless engine (deep scroll
 * + JS). This is what lets chat mode recover dynamic / infinite-scroll pages
 * without any MCP server connected.
 */
async function collectViaCrawl4Ai(url: string, maxItems: number): Promise<CollectedRecords | null> {
  const crawlDeep = await runCrawl4AiDeepCollect(url, maxItems);
  if (!crawlDeep) return null;
  return {
    records: crawlDeep.records,
    engineLabel: "crawl4ai_deep",
    rawPayload: { engine: "crawl4ai_deep", markdown_chars: crawlDeep.markdown.length }
  };
}

function crawlUnavailableResult(summary: WebCollectSummary): string {
  return JSON.stringify({
    ...summary,
    dynamic_browser_attempted: false,
    dynamic_browser_error:
      "Static collection was low-signal and no dynamic engine is available: Crawl4AI is not installed and no browser navigate/evaluate MCP tools are connected.",
    next_step:
      'Install Crawl4AI (pip install -U crawl4ai && crawl4ai-setup) or connect a Playwright MCP server, then re-run web_fetch with mode: "collect". Do not loop screenshots to collect this data.'
  });
}

function noRecordsResult(summary: WebCollectSummary, collected: CollectedRecords): string {
  const { engineLabel, toolsUsed } = collected;
  return JSON.stringify({
    ...summary,
    dynamic_browser_attempted: true,
    dynamic_browser_error: `Dynamic collection (${engineLabel}) ran, but no usable records were extracted.`,
    ...(toolsUsed ? { browser_tools_used: toolsUsed } : { engine: engineLabel }),
    next_step:
      "Do not retry screenshots. Report that the page may require auth, different selectors, or a site-specific extractor."
  });
}

function buildEnhancedSummary(
  summary: WebCollectSummary,
  collected: CollectedRecords,
  url: string,
  paths: CollectTargets,
  recordCount: number
) {
  const { engineLabel, toolsUsed, pageTitle } = collected;
  return {
    ...summary,
    record_count: recordCount,
    output_path: paths.output.rel,
    summary_path: paths.summary.rel,
    raw_browser_json_path: paths.dynamicRaw.rel,
    engines: [...new Set([...(summary.engines ?? []), engineLabel])],
    dynamic_browser_attempted: true,
    dynamic_browser_used: true,
    dynamic_browser_engine: engineLabel,
    dynamic_browser_record_count: recordCount,
    ...(toolsUsed ? { browser_tools_used: toolsUsed } : {}),
    pages: [
      ...(summary.pages ?? []),
      {
        url,
        engine: engineLabel,
        record_count: recordCount,
        ...(pageTitle ? { title: pageTitle } : {})
      }
    ],
    next_step:
      "Analyze the persisted JSONL records. Do not manually scroll or take screenshots to collect this same data."
  };
}

/** Run browser-rendered collection when static collection (`web_fetch` mode collect) recommends it. */
export async function runDynamicBrowserCollection(
  options: DynamicBrowserCollectionOptions
): Promise<string | null> {
  const { webCollectResult, registry, targets, abortSignal } = options;
  if (!targets || abortSignal?.aborted) return null;

  const summary = parseJsonObjectFromToolText(webCollectResult) as WebCollectSummary | null;
  if (!summary?.success || summary.dynamic_browser_recommended !== true) return null;

  const url = resolveCollectionUrl(summary);
  if (!url) return null;

  const maxItems = resolveMaxItems(summary);

  const { navigate, evaluate } = findBrowserCollectionTools(
    registry.all().map((tool) => tool.name)
  );

  let collected: CollectedRecords | null;
  if (navigate && evaluate) {
    collected = await collectViaBrowserTools(options, url, maxItems, navigate, evaluate);
  } else {
    collected = await settleUnlessAborted(
      abortSignal,
      () => collectViaCrawl4Ai(url, maxItems),
      () => null
    );
    if (!collected && !abortSignal?.aborted) return crawlUnavailableResult(summary);
  }

  if (!collected || abortSignal?.aborted) return null;
  if (collected.records.length === 0) return noRecordsResult(summary, collected);

  const normalizedRecords = applySchemaMetricAliases(
    collected.records.map((record, index) => ({
      ...record,
      id: `${index + 1}`
    })),
    summary.schema
  );
  const enhancedSummary = buildEnhancedSummary(
    summary,
    collected,
    url,
    targets,
    normalizedRecords.length
  );

  await Promise.all([
    writeFileAtomicAsync(
      targets.output.abs,
      normalizedRecords.map((record) => JSON.stringify(record)).join("\n") + "\n"
    ),
    writeFileAtomicAsync(targets.summary.abs, JSON.stringify(enhancedSummary, null, 2)),
    writeFileAtomicAsync(
      targets.dynamicRaw.abs,
      JSON.stringify(collected.rawPayload ?? {}, null, 2)
    )
  ]);

  return JSON.stringify(enhancedSummary);
}
