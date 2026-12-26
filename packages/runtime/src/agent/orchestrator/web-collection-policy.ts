import type { SubmitWebIntent } from "../task-harness/task-harness-types.js";
import { parseJsonLenient } from "../dialect/json-repair.js";
import { messageContentText, type ProviderMessage } from "../../provider/openai-provider-types.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { messagesSinceLastUser } from "../turn/tool-call/tool-call-parsing.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { WebCollectRecord } from "../../tools/definitions/handlers/web-collect-records.js";

/** Max times we discard a browser/fetch detour and nudge collection before allowing fallback. */
export const MAX_WEB_COLLECTION_DETOUR_REDIRECTS = 2;

/** `observation_loop` is the steer for a browser/screenshot loop; `detour` the first redirect toward collection. */
export function webCollectionInstruction(
  trigger: "detour" | "observation_loop" = "detour"
): string {
  if (trigger === "observation_loop") {
    return '[WEB COLLECTION MODE] You are stuck in a browser/screenshot observation loop. Stop taking screenshots, stop restating the plan, and call `web_fetch` with {"mode":"collect"}, the target URL(s), a concrete `goal`, and `max_items`. Analyze only from the persisted JSONL/summary it returns. If the URL is unknown, use the current page URL from the last browser context or the user\'s message.';
  }
  return '[WEB COLLECTION MODE] This is a website data collection task. Your next response MUST call `web_fetch` with `{"mode":"collect"}` and the target URL(s), a concrete `goal` such as posts/comments/likes/listings/reviews, and `max_items`. Do not use web_fetch without `mode:"collect"`, take screenshots, scroll manually, or narrate a Playwright plan. Analyze only from the persisted JSONL/summary that this collection call returns.';
}

export function webCollectionBrowserFallbackInstruction(): string {
  return (
    '[WEB COLLECTION MODE] `web_fetch` with `{"mode":"collect"}` already ran but the saved records look incomplete ' +
    "(navigation-only, missing likes/posts, or login-gated). You may now use Playwright/browser MCP " +
    "tools to interact with the page and extract metrics, OR explain clearly what blocked collection " +
    "(login wall, JS-only feed, etc.) and deliver the best partial dashboard from available data. " +
    "Do not repeat the same navigate → re-read JSONL loop — take one decisive browser action or answer the user."
  );
}

// JSON pretty-printing may put whitespace around `:`; the patterns tolerate it
// in place instead of copying every tool result with its whitespace removed.
const COLLECT_TOOL = /"(?:tool|name)"\s*:\s*"web_fetch"/;
const COLLECT_MODE = /"(?:mode|action)"\s*:\s*"collect"/;
// Legacy history entries only; current-turn callsites use isWebFetchCollectionCall.
const LEGACY_COLLECT = /"(?:tool|name)"\s*:\s*"web_collect"|"mode"\s*:\s*"web_collection"/;
const OUTPUT_PATH_KEY = /"output_path"/;

function textShowsWebCollection(text: string): boolean {
  if (COLLECT_TOOL.test(text) && COLLECT_MODE.test(text)) return true;
  if (LEGACY_COLLECT.test(text)) return true;
  return OUTPUT_PATH_KEY.test(text) && text.includes("web-collections");
}

/** Verdict per tool message object, valid while its content is the same string. */
const collectionVerdicts = new WeakMap<
  object,
  { content: ProviderMessage["content"]; shown: boolean }
>();

function messageShowsWebCollection(message: { content?: ProviderMessage["content"] }): boolean {
  const known = collectionVerdicts.get(message);
  if (known && known.content === message.content) return known.shown;
  const text = messageContentText(message.content);
  const shown = text !== "" && textShowsWebCollection(text);
  collectionVerdicts.set(message, { content: message.content, shown });
  return shown;
}

/** True when a collection result is already in this request's working history. */
export function historyIncludesWebCollectionExecution(
  messages: Array<{ role: string; content?: ProviderMessage["content"] }>
): boolean {
  return messagesSinceLastUser(messages).some(
    (message) => message.role === "tool" && messageShowsWebCollection(message)
  );
}

/** True only for the canonical current-turn collection frontdoor call. */
export function isWebFetchCollectionCall(toolCall: {
  function: { name: string; arguments?: string };
}): boolean {
  if (toolCall.function.name !== "web_fetch") return false;
  const parsed = parseJsonLenient(toolCall.function.arguments ?? "", {
    extractFromProse: true,
    expectRoot: "object"
  });
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") return false;
  const args = parsed.value as Record<string, unknown>;
  return args.mode === "collect" || args.action === "collect";
}

const DYNAMIC_BROWSER_RECOMMENDED = /"dynamic_browser_recommended"\s*:\s*true/;

/** True when a recent tool result of this request explicitly recommended dynamic browser collection. */
export function historyRecommendedDynamicBrowser(
  messages: Array<{ role: string; content?: ProviderMessage["content"] }>,
  lookback = 24
): boolean {
  return messagesSinceLastUser(messages)
    .slice(-lookback)
    .some((message) => {
      if (message.role !== "tool") return false;
      return DYNAMIC_BROWSER_RECOMMENDED.test(messageContentText(message.content));
    });
}

export interface WebCollectionDetourInput {
  hasWebCollectionContext: boolean;
  webCollectionAlreadyRan: boolean;
  dynamicBrowserRecommended: boolean;
  detourRedirectCount: number;
  toolCallsIncludeWebFetchCollection: boolean;
  usesStaticWebFetch: boolean;
  usesBrowserQaTool: boolean;
}

/**
 * Whether to discard the turn and redirect toward collection mode instead of
 * executing browser/static-fetch detours. After collection already ran (or
 * redirects are exhausted), browser tools are allowed so the model can fall
 * back to Playwright and the loop guard can terminate true stalls.
 */
export function shouldRedirectWebCollectionDetour(input: WebCollectionDetourInput): boolean {
  if (!input.hasWebCollectionContext) return false;
  if (input.toolCallsIncludeWebFetchCollection) return false;
  if (input.webCollectionAlreadyRan || input.dynamicBrowserRecommended) return false;
  if (input.detourRedirectCount >= MAX_WEB_COLLECTION_DETOUR_REDIRECTS) return false;
  // What the turn did, never what it said: a plain fetch or a browser tool
  // before the collection ran.
  return input.usesStaticWebFetch || input.usesBrowserQaTool;
}

/**
 * Collection steering is a user-submit class. Assistant CoT, leftover
 * `web-collections/` occupancy, and "I'll browser-verify this app" must not
 * arm it — act-first / interrupt-on-evidence.
 */
export function resolveWebCollectionContext(input: {
  hasWebFetchTool: boolean;
  /** Submit snapshot (`TaskHarnessContext.webIntent`) — never re-classified here. */
  webIntent: SubmitWebIntent;
}): boolean {
  return input.hasWebFetchTool && input.webIntent === "collection";
}

/** Loop/repetition recovery may switch to the collection mode only on a collection submit. */
export function shouldOfferWebCollectionLoopRecovery(input: {
  hasWebFetchTool: boolean;
  webIntent: SubmitWebIntent;
  usesBrowserQaTool: boolean;
}): boolean {
  return (
    input.usesBrowserQaTool &&
    resolveWebCollectionContext({
      hasWebFetchTool: input.hasWebFetchTool,
      webIntent: input.webIntent
    })
  );
}

export type WebCollectSummary = {
  success?: boolean;
  urls?: string[];
  url?: string;
  goal?: string;
  output_path?: string;
  summary_path?: string;
  raw_markdown_path?: string;
  /** The caller's declared schema (`metric_order` names the positional counts). */
  schema?: unknown;
  record_count?: number;
  dynamic_browser_recommended?: boolean;
  dynamic_browser_reason?: string;
  engines?: string[];
  pages?: Array<Record<string, unknown>>;
};

export function parseJsonObjectFromToolText(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      const content = obj.content;
      if (Array.isArray(content)) {
        for (const part of content) {
          if (
            part &&
            typeof part === "object" &&
            typeof (part as { text?: unknown }).text === "string"
          ) {
            const nested = parseJsonObjectFromToolText((part as { text: string }).text);
            if (nested) return nested;
          }
        }
      }
      return obj;
    }
  } catch (error) {
    // Continue with embedded JSON extraction below.
    noteSuppressedError("web-collection-policy.parseJsonObjectFromToolText#1", error, "probe");
  }

  const contentMatch = trimmed.match(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (contentMatch?.[1]) {
    try {
      return parseJsonObjectFromToolText(JSON.parse(`"${contentMatch[1]}"`) as string);
    } catch (error) {
      // Continue.
      noteSuppressedError("web-collection-policy.parseJsonObjectFromToolText#2", error, "probe");
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch (error) {
      noteSuppressedError("web-collection-policy.parseJsonObjectFromToolText", error, "probe");
      return null;
    }
  }
  return null;
}

export function coerceDynamicBrowserRecords(
  parsed: Record<string, unknown>,
  sourceUrl: string
): WebCollectRecord[] {
  const candidates = Array.isArray(parsed.records)
    ? parsed.records
    : parsed.result &&
        typeof parsed.result === "object" &&
        Array.isArray((parsed.result as Record<string, unknown>).records)
      ? ((parsed.result as Record<string, unknown>).records as unknown[])
      : [];

  const records: WebCollectRecord[] = [];
  for (const [index, raw] of candidates.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const text = typeof item.text === "string" ? item.text.replace(/\s+/g, " ").trim() : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    const imageUrl = typeof item.image_url === "string" ? item.image_url.trim() : "";
    const metrics =
      item.metrics && typeof item.metrics === "object"
        ? Object.fromEntries(
            Object.entries(item.metrics as Record<string, unknown>).filter(
              (entry): entry is [string, number] => typeof entry[1] === "number"
            )
          )
        : undefined;
    const hasMetrics = Boolean(metrics && Object.keys(metrics).length > 0);
    // A post card can be image/metric-only (empty caption) — mirror the static
    // structured extractor and keep it as long as it carries a permalink, image,
    // or engagement metrics. Only truly empty fragments are dropped.
    if (latinEquivalentLength(text) < 5 && !url && !imageUrl && !hasMetrics) continue;
    records.push({
      id: `${index + 1}`,
      source_url: typeof item.source_url === "string" ? item.source_url : sourceUrl,
      kind: typeof item.kind === "string" ? item.kind : "dom_item",
      ...(typeof item.title === "string" && item.title.trim()
        ? { title: item.title.trim().slice(0, latinEquivalentCutIndex(item.title.trim(), 240)) }
        : {}),
      text: text.slice(0, latinEquivalentCutIndex(text, 2_000)),
      ...(url ? { url } : {}),
      ...(imageUrl ? { image_url: imageUrl } : {}),
      ...(metrics && Object.keys(metrics).length > 0 ? { metrics } : {})
    });
  }
  return records;
}
