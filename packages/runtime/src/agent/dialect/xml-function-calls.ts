/**
 * Qwen-style `<function=NAME><parameter=KEY>VALUE</parameter></function>` calls
 * in plain text, with or without a `<tool_call>` wrapper. The delimited dialect
 * blocks (`<tool_call>{json}`, `<invoke>`) go through `inband-extract.ts`.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { normalizeXmlParameterRecord } from "../../tools/tool-arg-normalize.js";
import { maskQuotedMarkup } from "./quoted-markup.js";

const WRAPPED_FUNCTION_RE =
  /<tool_call>\s*<function=([^>]+)>([\s\S]*?)<\/function>\s*<\/tool_call>/gi;
const ORPHAN_FUNCTION_RE =
  /(?:<tool_call>\s*)?<function=([^>]+)>([\s\S]*?)<\/function>\s*(?:<\/tool_call>)?/gi;

export function parseXmlParameterBody(body: string): Record<string, string | string[]> {
  const rawArgs: Record<string, string | string[]> = {};
  const paramRe = /<parameter=([^>]+)>([\s\S]*?)<\/parameter>/gi;
  let paramMatch: RegExpExecArray | null;
  while ((paramMatch = paramRe.exec(body)) !== null) {
    const key = paramMatch[1]?.trim();
    const val = paramMatch[2]?.trim() ?? "";
    if (!key) continue;
    if (rawArgs[key] === undefined) rawArgs[key] = val;
    else if (Array.isArray(rawArgs[key])) rawArgs[key].push(val);
    else rawArgs[key] = [rawArgs[key], val];
  }
  return rawArgs;
}

export interface XmlFunctionExtraction {
  calls: ProviderToolCall[];
  /** The text with every extracted call removed. */
  cleaned: string;
}

/**
 * `wrapped` reads only `<tool_call><function=…>` calls (any parameter count);
 * `orphan` also reads a bare `<function=…>` block, which needs at least one
 * `<parameter=…>` so prose that names a function is not taken for a call.
 */
export function extractXmlFunctionCalls(
  text: string,
  mode: "wrapped" | "orphan"
): XmlFunctionExtraction {
  const calls: ProviderToolCall[] = [];
  const quoted = maskQuotedMarkup(text);
  let cleaned = quoted.text;
  for (const match of quoted.text.matchAll(
    mode === "wrapped" ? WRAPPED_FUNCTION_RE : ORPHAN_FUNCTION_RE
  )) {
    const name = match[1]?.trim() ?? "";
    const body = match[2] ?? "";
    if (!name) continue;
    if (mode === "orphan" && !/<parameter=/i.test(body)) continue;
    const args = normalizeXmlParameterRecord(parseXmlParameterBody(body));
    if (mode === "orphan" && Object.keys(args).length === 0) continue;
    calls.push(
      quoted.restoreCall({
        id: `call_xml_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        type: "function",
        function: { name, arguments: JSON.stringify(args) }
      })
    );
    cleaned = cleaned.replace(match[0], "").trim();
  }
  return { calls, cleaned: quoted.restore(cleaned) };
}
