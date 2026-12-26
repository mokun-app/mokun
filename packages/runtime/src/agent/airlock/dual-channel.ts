/**
 * Dual-channel tool results.
 *
 * Display (GUI / StoreMessage) and model history are different audiences.
 * Tools may attach a trailing `<!--mokun-channel{...}-->` envelope; the airlock
 * strips it from `modelContent` and surfaces `displaySummary` / `displayActions`
 * for the presentation plane. When no trailer is present, `default-dual-channel.ts`
 * derives the GUI channel for **every** tool (F1-1) — extend that plane instead
 * of patching each handler. Never rehydrate history from store summaries.
 */
import { randomBytes } from "node:crypto";
import { parseMcpAppChannel, type McpAppChannel } from "../../contracts/mcp-app-meta.js";
import { isFaviconDataUrl } from "../../utils/favicon-image.js";
import { truncateWithin } from "../../utils/text-utils.js";
import { parseStepDetail, phraseOf } from "../presentation/step-detail.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepDetail } from "../../contracts/step-detail-types.js";

export interface DualChannelModelAttachment {
  mediaType: string;
  text: string;
}

/**
 * A GUI source chip — never model history: a local document or folder file,
 * or a web page the result loaded, carrying its site's icon.
 */
export interface DualChannelSource {
  url: string;
  title?: string;
  snippet?: string;
  /** The site's icon as a raster `data:` URL (`browser-pane-favicon-image.ts`). */
  favicon?: string;
}

export interface DualChannelPayload {
  displaySummary?: string;
  /** Catalog phrase behind `displaySummary`: the wire shows it in the client's language. */
  displayPhrase?: DisplayPhrase;
  /** Local sources this result read from (file URL + unit anchor) for citations. */
  sources?: DualChannelSource[];
  displayActions?: string[];
  modelAttachments?: DualChannelModelAttachment[];
  /** Harness-only machine evidence; stripped before model history. */
  structuredEvidence?: {
    failingTests?: string[];
  };
  /**
   * MCP App view of this result (binding + preserved `CallToolResult`) —
   * presentation only, never model history (`contracts/mcp-app-meta.ts`).
   */
  mcpApp?: McpAppChannel;
  /** Expanded-row body of this result (`display-detail.ts`); a handler's value wins over the default. */
  detail?: StepDetail;
}

export interface DualChannelSplit {
  /** Body without the channel trailer — default GUI / raw parse surface. */
  body: string;
  channel: DualChannelPayload | null;
}

/**
 * Per-process nonce in the trailer marker. A tool body (a web page, an MCP
 * result) can carry a lookalike `<!--mokun-channel{…}-->`, but it cannot know
 * this nonce, so a forged trailer never matches and never spoofs the display
 * channel. `attach` and `split` run in the same process, so no caller threads it.
 */
const CHANNEL_NONCE = randomBytes(8).toString("hex");
export const CHANNEL_TRAILER_MARKER = `<!--mokun-channel:${CHANNEL_NONCE}`;
const CHANNEL_TRAILER_RE = new RegExp(`${CHANNEL_TRAILER_MARKER}(\\{[\\s\\S]*?\\})-->\\s*$`);

const MAX_CHANNEL_SOURCES = 12; // @provenance cap

function sanitizeSources(raw: unknown[]): DualChannelSource[] {
  const out: DualChannelSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.url !== "string" || !/^(?:file|https?):/i.test(record.url)) continue;
    out.push({
      url: record.url,
      ...(typeof record.title === "string" && record.title.trim()
        ? { title: record.title.trim() }
        : {}),
      ...(typeof record.snippet === "string" && record.snippet.trim()
        ? { snippet: truncateWithin(record.snippet.trim(), 240) }
        : {}),
      ...(isFaviconDataUrl(record.favicon) ? { favicon: record.favicon } : {})
    });
    if (out.length >= MAX_CHANNEL_SOURCES) break;
  }
  return out;
}

/** Serialize display/model sidecar fields as a stripable trailer. */
export function attachDualChannelTrailer(body: string, channel: DualChannelPayload): string {
  const payload: DualChannelPayload = {};
  if (channel.displaySummary?.trim()) {
    payload.displaySummary = channel.displaySummary.trim();
    if (channel.displayPhrase) payload.displayPhrase = channel.displayPhrase;
  }
  if (channel.displayActions?.length) {
    payload.displayActions = channel.displayActions
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 24);
  }
  if (channel.modelAttachments?.length) {
    payload.modelAttachments = channel.modelAttachments
      .filter((item) => item.text.trim().length > 0)
      .slice(0, 4)
      .map((item) => ({
        mediaType: item.mediaType.trim() || "text/plain",
        text: item.text
      }));
  }
  if (channel.sources?.length) payload.sources = sanitizeSources(channel.sources);
  if (channel.structuredEvidence?.failingTests?.length) {
    payload.structuredEvidence = {
      failingTests: channel.structuredEvidence.failingTests
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, 32)
    };
  }
  const mcpApp = channel.mcpApp ? parseMcpAppChannel(channel.mcpApp) : null;
  if (mcpApp) payload.mcpApp = mcpApp;
  const detail = parseStepDetail(channel.detail);
  if (detail) payload.detail = detail;
  if (
    !payload.displaySummary &&
    !payload.displayActions?.length &&
    !payload.sources?.length &&
    !payload.modelAttachments?.length &&
    !payload.structuredEvidence?.failingTests?.length &&
    !payload.mcpApp &&
    !payload.detail
  ) {
    return body;
  }
  return `${body.trimEnd()}\n\n${CHANNEL_TRAILER_MARKER}${JSON.stringify(payload)}-->`;
}

/** Split body from an optional dual-channel trailer. */
export function splitDualChannelTrailer(raw: string): DualChannelSplit {
  const match = CHANNEL_TRAILER_RE.exec(raw);
  if (!match?.[1]) return { body: raw, channel: null };
  try {
    const parsed = JSON.parse(match[1]) as DualChannelPayload;
    const channel: DualChannelPayload = {};
    if (typeof parsed.displaySummary === "string" && parsed.displaySummary.trim()) {
      channel.displaySummary = parsed.displaySummary.trim();
      const phrase = phraseOf(parsed.displayPhrase);
      if (phrase) channel.displayPhrase = phrase;
    }
    if (Array.isArray(parsed.displayActions)) {
      channel.displayActions = parsed.displayActions
        .filter((line): line is string => typeof line === "string")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 24);
    }
    if (Array.isArray(parsed.modelAttachments)) {
      channel.modelAttachments = parsed.modelAttachments
        .filter(
          (item): item is DualChannelModelAttachment =>
            Boolean(item) && typeof item === "object" && typeof item.text === "string"
        )
        .map((item) => ({
          mediaType:
            typeof item.mediaType === "string" && item.mediaType.trim()
              ? item.mediaType.trim()
              : "text/plain",
          text: item.text
        }))
        .filter((item) => item.text.trim().length > 0)
        .slice(0, 4);
    }
    if (Array.isArray(parsed.sources)) {
      const sources = sanitizeSources(parsed.sources);
      if (sources.length) channel.sources = sources;
    }
    if (Array.isArray(parsed.structuredEvidence?.failingTests)) {
      channel.structuredEvidence = {
        failingTests: parsed.structuredEvidence.failingTests
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 32)
      };
    }
    const mcpApp = parseMcpAppChannel(parsed.mcpApp);
    if (mcpApp) channel.mcpApp = mcpApp;
    const detail = parseStepDetail(parsed.detail);
    if (detail) channel.detail = detail;
    const hasChannel =
      Boolean(channel.displaySummary) ||
      Boolean(channel.displayActions?.length) ||
      Boolean(channel.sources?.length) ||
      Boolean(channel.modelAttachments?.length) ||
      Boolean(channel.structuredEvidence?.failingTests?.length) ||
      Boolean(channel.mcpApp) ||
      Boolean(channel.detail);
    return {
      body: raw.slice(0, match.index).trimEnd(),
      channel: hasChannel ? channel : null
    };
  } catch {
    return { body: raw, channel: null };
  }
}

/** Append model-only attachments after the body. */
export function appendModelAttachments(
  body: string,
  attachments: DualChannelModelAttachment[] | undefined
): string {
  if (!attachments?.length) return body;
  const blocks = attachments.map((item) => {
    const fence = item.mediaType.includes("json")
      ? "json"
      : item.mediaType.includes("markdown")
        ? "markdown"
        : "text";
    return `\n\n[tool attachment: ${item.mediaType}]\n\`\`\`${fence}\n${item.text.trimEnd()}\n\`\`\``;
  });
  return `${body.trimEnd()}${blocks.join("")}`;
}
