/**
 * The title of an MCP step in a person's words. A gateway server exposes a few
 * generic tools (call, list, describe) that proxy to the apps behind it, so the
 * outer tool name says nothing: the step is named from the inner action the
 * arguments carry and the app the arguments or the result name, and a listing of
 * actions reads as one calm phrase. Structure only — no server or app is known.
 */

import { parseJsonLenient } from "../dialect/json-repair.js";
import { asRecord } from "../../utils/unknown-record.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { oneLine } from "./loose-list.js";
import {
  appName,
  humanizeIdentifier,
  identifierWords,
  isActionDescriptor,
  mcpToolParts,
  parseMcpJson,
  resultRows
} from "./mcp-result-records.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/** Characters of the app names joined into a lookup step's subtitle. @provenance cap */
const SUBTITLE_MAX_CHARS = 72;

const INNER_TOOL_KEYS = ["tool_name", "toolName", "tool"] as const;
const PARAMS_KEYS = ["arguments", "args", "params", "parameters", "input", "payload"];

/**
 * Cursor-style MCP rail title: "Workflow · Search", not "Calling tool". The
 * server is resolved against the live server ids (an id may contain `_`), not
 * read off the first `_`.
 */
export function resolveMcpRailTitle(toolName: string, knownServerIds?: Iterable<string>): string {
  const parts = mcpToolParts(toolName, knownServerIds);
  if (!parts) return humanizeIdentifier(toolName);
  const action = parts.words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return action ? `${parts.server} · ${action}` : parts.server;
}

export interface McpStepPhrases {
  title?: DisplayPhrase;
  subtitle?: DisplayPhrase;
}

/**
 * The display name of the MCP server a bridged `mcp_<server>_<tool>` call
 * belongs to ("my-docs" → "My docs"). The server id itself may contain `_`, so
 * the owner is resolved against the live servers, not read off the first `_`.
 */
export function mcpServerLabel(toolName: string): string | undefined {
  return mcpToolParts(toolName)?.server;
}

export function isMcpStepTool(toolName: string): boolean {
  return toolName.startsWith("mcp_") || toolName === "call_mcp_tool";
}

/**
 * The inner tool a proxy call names: a tool-name argument, or `name` beside a
 * parameters object. `call_mcp_tool` declares `name` as the inner tool and its
 * `arguments` optional (and a model may send them as a JSON string), so there
 * `name` alone is enough — the row keeps its title from the first streamed
 * chunk to the settled call.
 */
function innerToolName(toolName: string, args: Record<string, unknown>): string | undefined {
  for (const key of INNER_TOOL_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const named = args.name;
  const hasParams =
    toolName === "call_mcp_tool" || PARAMS_KEYS.some((key) => asRecord(args[key]) !== undefined);
  return typeof named === "string" && named.trim() && hasParams ? named.trim() : undefined;
}

/** The action words of an inner tool, without the app's own name in front. */
function actionWords(innerTool: string, app: string | undefined): string {
  const words = identifierWords(innerTool).map((word) => word.toLowerCase());
  const appWords = app ? identifierWords(app).map((word) => word.toLowerCase()) : [];
  const leads = appWords.length > 0 && appWords.every((word, index) => words[index] === word);
  const rest = leads && words.length > appWords.length ? words.slice(appWords.length) : words;
  const text = rest.join(" ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : humanizeIdentifier(innerTool);
}

function resultRecord(output: string | undefined): Record<string, unknown> | undefined {
  if (!output?.trim().startsWith("{")) return undefined;
  const parsed = parseJsonLenient(output, { extractFromProse: true, expectRoot: "object" });
  return parsed.ok ? asRecord(parsed.value) : undefined;
}

/** "Outlook Mail · List folders" for a proxy call; the action alone when no app is named. */
function proxyTitle(
  toolName: string,
  args: Record<string, unknown>,
  settledOutput: string | undefined
): DisplayPhrase | undefined {
  const inner = innerToolName(toolName, args);
  if (!inner) return undefined;
  const result = resultRecord(settledOutput);
  const app = appName(args) ?? appName(result) ?? appName(asRecord(result?.result));
  const action = actionWords(inner, app);
  return textPhrase(app ? `${app} · ${action}` : action);
}

/** A listing or description of callable actions reads as one phrase, naming the apps it covers. */
function lookupPhrases(settledOutput: string | undefined): McpStepPhrases | undefined {
  const value = settledOutput ? parseMcpJson(settledOutput) : undefined;
  const found = value === undefined ? undefined : resultRows(value);
  if (!found || found.total < 1 || !found.rows.every(isActionDescriptor)) return undefined;
  const apps = [
    ...new Set(found.rows.map((row) => appName(row)).filter((app) => app !== undefined))
  ];
  const subtitle = oneLine(apps.join(", "), SUBTITLE_MAX_CHARS);
  return {
    title: phrase("title.mcp_looked_up_actions"),
    ...(subtitle ? { subtitle: textPhrase(subtitle) } : {})
  };
}

/**
 * Title (and subtitle) of an MCP step; empty when the rail's own name already fits. The title of a
 * failed or stopped step says only that, so the connector and the action stand under it.
 */
export function mcpStepPhrases(
  toolName: string,
  args: Record<string, unknown>,
  settledOutput: string | undefined,
  stopped = false
): McpStepPhrases {
  if (!isMcpStepTool(toolName)) return {};
  const title = proxyTitle(toolName, args, settledOutput);
  if (stopped) return { subtitle: title ?? textPhrase(resolveMcpRailTitle(toolName)) };
  if (title) return { title };
  return lookupPhrases(settledOutput) ?? {};
}
