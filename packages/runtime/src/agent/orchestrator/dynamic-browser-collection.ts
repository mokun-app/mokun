import { randomUUID } from "node:crypto";

import type { CollectTargets } from "../../utils/tool-call-context.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { AgentEventEmitter } from "../events.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ToolRegistry } from "../tool-registry.js";
import {
  applySchemaMetricAliases,
  runCrawl4AiDeepCollect,
  type WebCollectRecord
} from "../../tools/definitions/handlers/web-tool-handlers.js";
import { executeToolCalls, settleUnlessAborted } from "../turn/tool-call/tool-executor.js";
import type { ToolRequestSnapshot } from "../turn/tool-call/tool-snapshot.js";
import {
  coerceDynamicBrowserRecords,
  parseJsonObjectFromToolText,
  type WebCollectSummary
} from "./web-collection-policy.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { buildDynamicBrowserEvaluateScript } from "./dynamic-browser-evaluate-script.js";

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
      onResult: (tc, outputText, _modelOutput, display) => {
        eventEmitter.emit({
          type: "tool_result",
          orchestratorId,
          toolName: tc.function.name,
          toolCallId: tc.id,
          arguments: tc.function.arguments,
          output: outputText,
          ...(display?.simulated ? { simulated: true as const } : {})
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
