import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { skillBodiesIn } from "../../../skills/skill-history.js";
import { graphemeCutIndex } from "../../../utils/text-segmentation.js";
import { PASSAGE_GAP_MARKER } from "../../../tools/web/web-passage-select.js";
import { trimLeading, trimTrailing } from "../../../utils/char-trim.js";

/** Longest identifier kept in the closet (chars). @provenance cap */
const MAX_IDENTIFIER_LENGTH = 180;

interface ToolResultIdentifier {
  kind: "path" | "url" | "sha" | "uuid" | "port" | "env" | "id";
  value: string;
}

const IDENTIFIER_PATTERNS: Array<{
  kind: ToolResultIdentifier["kind"];
  re: RegExp;
}> = [
  {
    kind: "url",
    re: /\bhttps?:\/\/[^\s"'<>)]{6,}/gi
  },
  {
    kind: "path",
    re: /(?:^|[\s"'`(])((?:\.{1,2}\/|\/)?(?:[\w@.+-]+\/)+[\w@.+-]+\.[A-Za-z0-9]{1,12})(?=$|[\s"'`),:;])/g
  },
  {
    kind: "sha",
    re: /\b[0-9a-f]{7,40}\b/gi
  },
  {
    kind: "uuid",
    re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
  },
  {
    kind: "port",
    re: /\b(?:port|localhost:|127\.0\.0\.1:)(\d{2,5})\b/gi
  },
  {
    kind: "env",
    re: /\b[A-Z][A-Z0-9_]{2,}\b/g
  },
  {
    kind: "id",
    re: /\b(?:call|toolu|msg|run|task|rail|changelog|session|instance)[-_][A-Za-z0-9_-]{4,}\b/gi
  }
];

function normalizeIdentifier(value: string): string {
  return trimLeading(trimTrailing(value, "\"'`),.;:", true), "\"'`(", true).trim();
}

function extractToolResultIdentifiers(text: string, maxItems = 80): ToolResultIdentifier[] {
  const seen = new Set<string>();
  const identifiers: ToolResultIdentifier[] = [];

  for (const { kind, re } of IDENTIFIER_PATTERNS) {
    re.lastIndex = 0;
    for (const match of text.matchAll(re)) {
      const raw = kind === "port" && match[1] ? match[1] : (match[1] ?? match[0]);
      const value = normalizeIdentifier(raw);
      if (!value || value.length > MAX_IDENTIFIER_LENGTH) continue;
      if (kind === "env" && value.length < 4) continue;
      const key = `${kind}:${value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      identifiers.push({ kind, value });
      if (identifiers.length >= maxItems) return identifiers;
    }
  }

  return identifiers;
}

export interface TailToolResultSlimConfig {
  enabled: boolean;
  charLimit: number;
  keepRecentResults: number;
  excerptChars: number;
  maxIdentifiers: number;
}

/**
 * Dump-size slim for oversized tool bodies in a provider keep/tail window.
 * Char thresholds are about dump size, not model window (AGENTS.md): a 30kB
 * fixture is expensive on local *and* remote. The compaction keep window
 * (`COMPACTION_KEEP_TOOL_SLIM`) is built on it — do not invent a second stubbing voice.
 */
export const DEFAULT_TAIL_TOOL_RESULT_SLIM: TailToolResultSlimConfig = {
  enabled: true,
  /** Slim tool results larger than this many chars (≈1.5k tokens). */
  charLimit: 6_000,
  /** Keep the newest N tool messages verbatim (multi-tool turns). */
  keepRecentResults: 3,
  excerptChars: 1_500,
  maxIdentifiers: 40
};

function excerptText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const headChars = Math.max(200, Math.floor(maxChars * 0.6));
  const tailChars = Math.max(200, maxChars - headChars);
  return [
    text.slice(0, graphemeCutIndex(text, headChars)).trimEnd(),
    "",
    `[... ${Math.max(0, text.length - headChars - tailChars).toLocaleString()} chars folded ...]`,
    "",
    text.slice(-tailChars).trimStart()
  ].join("\n");
}

const MARKDOWN_HEADING_RE = /^#{1,6}\s/;

/** The passages of a goal-ranked excerpt (`selectGoalPassages` joins them with a gap marker line). */
function rankedPassages(content: string): string[] {
  const passages = content
    .split(/\r?\n/)
    .reduce<string[][]>(
      (groups, line) => {
        if (line.trim() === PASSAGE_GAP_MARKER) groups.push([]);
        else groups.at(-1)!.push(line);
        return groups;
      },
      [[]]
    )
    .map((lines) => lines.join("\n").trim())
    .filter(Boolean);
  return passages.length >= 3 ? passages : [];
}

/**
 * A goal-ranked excerpt keeps its first passage and the heading (else first
 * line) of every later one, so the slim still names each place the page
 * answered from; null when the content is not such an excerpt.
 */
function passageOutline(content: string, maxChars: number): string | null {
  const passages = rankedPassages(content);
  if (passages.length === 0) return null;
  const leadOf = (passage: string): string => {
    const lines = passage.split("\n");
    const line = lines.find((entry) => MARKDOWN_HEADING_RE.test(entry)) ?? lines[0]!;
    return line.trim().slice(0, graphemeCutIndex(line.trim(), 120));
  };
  const first = excerptText(passages[0]!, Math.floor(maxChars * 0.4));
  const parts = [first];
  let used = first.length;
  for (const [index, passage] of passages.slice(1).entries()) {
    const lead = `${PASSAGE_GAP_MARKER} ${leadOf(passage)}`;
    if (used + lead.length + 1 > maxChars) {
      parts.push(`${PASSAGE_GAP_MARKER} ${passages.length - 1 - index} more passage(s)`);
      break;
    }
    parts.push(lead);
    used += lead.length + 1;
  }
  return parts.join("\n");
}

function renderSlimmedToolResult(content: string, config: TailToolResultSlimConfig): string {
  const identifiers = extractToolResultIdentifiers(content, config.maxIdentifiers);
  return [
    "[MOKUN TOOL RESULT FOLD - provider-view only]",
    `Original tool result was ${content.length.toLocaleString()} chars and was compacted for the provider request.`,
    "Raw transcript is still held by Mokun. Re-run or re-read the tool when exact current contents are needed.",
    "",
    "Coordinate Closet (exact identifiers preserved):",
    identifiers.length > 0
      ? identifiers.map((identifier) => `- ${identifier.kind}: ${identifier.value}`).join("\n")
      : "- none",
    "",
    "Excerpt:",
    passageOutline(content, config.excerptChars) ?? excerptText(content, config.excerptChars)
  ].join("\n");
}

/**
 * Indexes of tool messages that stay verbatim. `keepRecentResults <= 0` means
 * keep none — must not use `slice(-0)`, which in JS is `slice(0)` (the whole
 * array) and would keep every result.
 */
export function resolveKeptToolResultIndexes(
  toolIndexes: readonly number[],
  keepRecentResults: number
): Set<number> {
  const keep = Math.floor(keepRecentResults);
  if (keep <= 0 || toolIndexes.length === 0) return new Set();
  return new Set(toolIndexes.slice(-keep));
}

export function slimTailToolResults(
  messages: ProviderMessage[],
  config: TailToolResultSlimConfig
): ProviderMessage[] {
  if (!config.enabled || config.charLimit <= 0) {
    return messages.map((message) => ({ ...message }));
  }

  const toolIndexes = messages.flatMap((message, index) =>
    message.role === "tool" && typeof message.content === "string" ? [index] : []
  );
  const keptIndexes = resolveKeptToolResultIndexes(toolIndexes, config.keepRecentResults);

  return messages.map((message, index) => {
    if (message.role !== "tool" || typeof message.content !== "string") {
      return { ...message };
    }
    // A loaded skill body is guidance the run still follows, not a bulky read.
    if (
      message.content.length <= config.charLimit ||
      keptIndexes.has(index) ||
      skillBodiesIn(message.content).length > 0
    ) {
      return { ...message };
    }
    return { ...message, content: renderSlimmedToolResult(message.content, config) };
  });
}
