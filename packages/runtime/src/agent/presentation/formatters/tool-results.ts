/**
 * Logic for formatting tool execution results into clean summaries. The
 * per-family summaries live in `tool-result-*-formatters.ts`; this module
 * owns the order they are tried in. A summary is a catalog phrase (Mokun's
 * words as keys, the tool's data as args): the stored text is its base-language
 * rendering, the wire shows it in the client's language.
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import { resolveEffectiveArtifactToolName } from "../../../tools/artifact/artifact-actions.js";
import { resolveEffectiveSessionToolName } from "../../../tools/session-actions.js";
import { truncate, sanitizeTerminalOutput } from "../../../utils/text-utils.js";
import { formatGitResult } from "./git-formatters.js";
import { formatToon } from "./toon-formatters.js";
import { formatWebSearchResult } from "./web-search-result.js";
import {
  parseToolResultEnvelope,
  summarizeToolResultEnvelope
} from "../../../tools/tool-result/tool-result-envelope.js";
import { parseJsonLenient } from "../../dialect/json-repair.js";
import { looksLikePolicyBlockContent } from "../../../tools/tool-result/tool-result-outcome.js";
import { renderBasePhrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { chromePhrase, failurePhrase } from "../../../tools/tool-result/result-phrase.js";
import {
  parseToolDiagnosticEnvelope,
  summarizeToolDiagnosticEnvelope
} from "../../../tools/tool-result/tool-diagnostic-envelope.js";
import { stripToolVisionMarker } from "../../../tools/tool-result-vision.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  formatFollowUpDiagnostics,
  formatVerificationResult
} from "./tool-result-verify-formatters.js";
import {
  formatWorkspaceListingResult,
  formatWorkspaceReplaceResult,
  formatWorkspaceWriteResult
} from "./tool-result-workspace-formatters.js";
import {
  formatArtifactResult,
  formatInlineWidgetResult
} from "./tool-result-artifact-formatters.js";
import { formatShellExecResult, formatShellTaskResult } from "./tool-result-shell-formatters.js";
import { formatSessionMessageResult } from "./tool-result-session-formatters.js";
import { formatUserInputResult } from "./tool-result-user-input-formatters.js";

interface FormatResultConfig {
  toolName: string;
  rawOutput: string;
  args?: Record<string, unknown> | undefined;
}

/** A JSON object body, or null when the output is not one (prose, truncated JSON). */
function parseJsonRecord(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(leadingJsonText(text)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("tool-results.parseJsonRecord", error, "probe");
    return null;
  }
}

/** `git` frontdoor results read per action. */
function formatGitFrontdoorResult(
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase | null {
  const action = typeof args?.action === "string" ? args.action.trim() : "";
  const parsedResult = parseJsonLenient(rawOutput, { expectRoot: "object" });
  if (!parsedResult.ok) return null;
  const parsed = parsedResult.value as Record<string, unknown>;
  if (parsed.success === false) return failurePhrase(parsed.error, "result.operation_failed");
  return formatGitResult(action, parsed);
}

// Free-text / JSON-array tools (web_search fanout, result rows) often contain
// the substring "error" inside snippets — that is not a tool failure. Only
// leading error framing counts; dedicated web_* branches handle structured
// { success:false } envelopes.
const LEADING_ERROR_EXEMPT_TOOLS: ReadonlySet<string> = new Set([
  "read_skill_file",
  "workspace_read",
  "workspace_glob",
  "workspace_ls",
  "web_search",
  "web_fetch",
  "web_collect"
]);

function formatLeadingError(toolName: string, rawOutput: string): DisplayPhrase | null {
  if (
    LEADING_ERROR_EXEMPT_TOOLS.has(toolName) ||
    !(
      rawOutput.startsWith("<error>") ||
      (!rawOutput.startsWith("{") &&
        !rawOutput.startsWith("[") &&
        /^(?:\s*(?:error|failed)\b|\[blocked:)/i.test(rawOutput))
    )
  ) {
    return null;
  }
  const clean = rawOutput
    .replace(
      /<error>|<\/error>|<message>|<\/message>|<tool>|<\/tool>|<hint>|<\/hint>|<path>|<\/path>|<command>|<\/command>/gi,
      ""
    )
    .trim();
  return chromePhrase("failure", truncate(clean, 500));
}

function formatWebFetchResult(
  config: FormatResultConfig,
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase | null {
  if (config.toolName !== "web_fetch" || !rawOutput.startsWith("{")) return null;
  const mode =
    typeof args?.mode === "string"
      ? args.mode.trim().toLowerCase()
      : typeof args?.action === "string"
        ? args.action.trim().toLowerCase()
        : "fetch";
  if (mode === "collect" || mode === "scrape") {
    return formatToolResultPhrase({
      ...config,
      toolName: mode === "collect" ? "web_collect" : "web_scrape"
    });
  }
  const parsed = parseJsonRecord(rawOutput);
  if (parsed?.success) return textPhrase(formatToon(parsed));
  if (parsed) return failurePhrase(parsed.error, "result.operation_failed");
  return null;
}

/** The result as a catalog phrase: Mokun's own words as keys, the tool's data as args. */
export function formatToolResultPhrase(config: FormatResultConfig): DisplayPhrase {
  const { toolName, args } = config;
  const rawOutput = stripToolVisionMarker(sanitizeTerminalOutput(config.rawOutput));

  // Policy / craft blocks must not be summarized as successful reads/listings.
  // Keep `[BLOCKED:` / craft leads intact — they are the outcome chrome.
  if (looksLikePolicyBlockContent(rawOutput)) {
    return textPhrase(truncate(rawOutput.trim().replace(/\s+/g, " "), 500));
  }

  const diagnostic = parseToolDiagnosticEnvelope(rawOutput);
  if (diagnostic) {
    return summarizeToolDiagnosticEnvelope(diagnostic);
  }

  const envelope = parseToolResultEnvelope(rawOutput);
  if (envelope) {
    return summarizeToolResultEnvelope(envelope);
  }

  const verification = formatVerificationResult(toolName, rawOutput);
  if (verification) return verification;

  if (toolName === "git" && rawOutput.startsWith("{")) {
    const frontdoor = formatGitFrontdoorResult(rawOutput, args);
    if (frontdoor) return frontdoor;
  }

  const followUpSummary = formatFollowUpDiagnostics(rawOutput);
  if (followUpSummary) return followUpSummary;

  const leadingError = formatLeadingError(toolName, rawOutput);
  if (leadingError) return leadingError;

  if (toolName === "web_search") {
    const webSummary = formatWebSearchResult(rawOutput);
    if (webSummary) return webSummary;
  }

  const structured =
    formatWorkspaceReplaceResult(toolName, rawOutput) ??
    formatInlineWidgetResult(toolName, rawOutput) ??
    formatUserInputResult(toolName, rawOutput, args) ??
    formatSessionMessageResult(resolveEffectiveSessionToolName(toolName, args), rawOutput) ??
    formatArtifactResult(resolveEffectiveArtifactToolName(toolName, args), rawOutput) ??
    formatWorkspaceWriteResult(toolName, rawOutput) ??
    formatWebFetchResult(config, rawOutput, args) ??
    formatWorkspaceListingResult(toolName, rawOutput, args);
  if (structured !== null) return structured;

  if (toolName === "shell_exec") return formatShellExecResult(rawOutput, args);

  const shellTask = formatShellTaskResult(toolName, rawOutput, args, (delegated) =>
    formatToolResultPhrase({ ...config, toolName: delegated })
  );
  if (shellTask !== null) return shellTask;

  // GUI summaries always read as TOON (`key: value` lines); the TOON setting
  // governs model context only.
  if (rawOutput.startsWith("{")) {
    try {
      return textPhrase(formatToon(JSON.parse(rawOutput)));
    } catch {
      return textPhrase(truncate(rawOutput, 200));
    }
  }

  return textPhrase(truncate(rawOutput, 200));
}

/**
 * The result body as stored text plus, where the text holds Mokun prose around
 * tool data, the phrase behind it. A body that is all data carries no phrase:
 * every language shows it as is.
 */
export function formatToolResultBody(config: FormatResultConfig): {
  text: string;
  phrase?: DisplayPhrase;
} {
  const body = formatToolResultPhrase(config);
  const text = renderBasePhrase(body);
  if (body.key === "text") return { text };
  // A phrase a tool's unexpected data cannot fill renders to nothing: show the output as it is.
  return text === "" ? { text: truncate(config.rawOutput, 200) } : { text, phrase: body };
}

export function formatToolResult(config: FormatResultConfig): string {
  return formatToolResultBody(config).text;
}
