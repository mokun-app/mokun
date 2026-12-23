/**
 * XML dialect — Anthropic-style `<invoke>` / `<parameter>` attribute XML.
 *
 * The fallback for every family without a dialect of its own, and the mapping
 * for gpt-oss: harmony control tokens cannot be emitted as assistant *content*
 * (llama.cpp / LM Studio wrap content inside the harmony envelope their chat
 * template builds, which would nest the tokens), while this tag shape collides
 * with no chat template and is widely represented in instruction data.
 *
 * Like GLM this carries values verbatim and types them from the schema.
 */

import { normalizeXmlParameterRecord } from "../../../tools/tool-arg-normalize.js";
import type { DialectDefinition, InbandDefect, InbandTool } from "../dialect-types.js";
import {
  coerceInbandValue,
  createBlockScanner,
  propertySchema,
  refuseRepeatedParameter,
  rekeyStrayParameterOpen,
  type ParsedInbandCall
} from "../inband-scanner.js";

const OPEN = "<invoke ";
const CLOSE = "</invoke>";
const RESULT_OPEN = "<invoke_result>";
const RESULT_CLOSE = "</invoke_result>";

const NAME_RE = /^name\s*=\s*"([^"]+)"|^name\s*=\s*'([^']+)'/;
const PARAM_RE = /<parameter\s+name\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/parameter>/g;
const STRAY_OPEN_RE = /^\s*<parameter\s+name\s*=\s*["']([^"']+)["']\s*>/;

const SYNTAX_PROMPT = `## Tool calls

Call a tool by emitting exactly this block:

<invoke name="TOOL_NAME">
<parameter name="ARG">VALUE</parameter>
</invoke>

Rules:
- Values are written **plain, without quotes**. A string argument is taken verbatim, so paths, shell commands and multi-line file contents need no escaping.
- Numbers, booleans and arrays are written as JSON (\`50\`, \`true\`, \`["a","b"]\`).
- For several independent actions emit several blocks back to back, one per tool call.
- NEVER write a ${RESULT_OPEN} block. Results are delivered to you; inventing one is a hallucination and the turn will be discarded.
- After emitting your calls, stop. Wait for the results before continuing.`;

function trimBlockNewlines(value: string): string {
  return value.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

export function parseXmlBlock(
  body: string,
  tools: readonly InbandTool[],
  defects: InbandDefect[] = []
): ParsedInbandCall | null {
  const headEnd = body.indexOf(">");
  if (headEnd === -1) return null;
  const nameMatch = NAME_RE.exec(body.slice(0, headEnd).trim());
  const name = (nameMatch?.[1] ?? nameMatch?.[2] ?? "").trim();
  if (!name) return null;
  const tool = tools.find((entry) => entry.name === name);

  const typed: Record<string, unknown> = {};
  const untyped: Record<string, string | string[]> = {};
  const normalizations: string[] = [];
  PARAM_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PARAM_RE.exec(body)) !== null) {
    if (!match[1]!.trim()) continue;
    const read = rekeyStrayParameterOpen(
      tool,
      match[1]!.trim(),
      match[2]!,
      STRAY_OPEN_RE,
      normalizations
    );
    const key = read.key;
    const value = trimBlockNewlines(read.value);
    const schema = propertySchema(tool, key);
    if (schema?.type === "string") {
      // A repeated string parameter is ambiguous: malformed, never last-wins.
      if (Object.prototype.hasOwnProperty.call(typed, key)) {
        refuseRepeatedParameter({ tool: name, defects }, key);
        return null;
      }
      typed[key] = coerceInbandValue(value, "string");
      continue;
    }
    // Repeated parameters are how this shape spells an array — for an array
    // (or undeclared) parameter. A declared scalar or object holds one value.
    const existing = untyped[key];
    if (existing !== undefined && !repeatSpellsArray(schema?.type)) {
      refuseRepeatedParameter({ tool: name, defects }, key);
      return null;
    }
    if (existing === undefined) untyped[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else untyped[key] = [existing, value];
  }
  return {
    name,
    arguments: { ...normalizeXmlParameterRecord(untyped), ...typed },
    ...(normalizations.length > 0 ? { normalizations } : {})
  };
}

function repeatSpellsArray(schemaType: unknown): boolean {
  const type: unknown = Array.isArray(schemaType)
    ? (schemaType as unknown[]).find((entry) => entry !== "null")
    : schemaType;
  return type === undefined || type === "array";
}

/** Tool name of an `<invoke>` body `parseXmlBlock` rejected. */
export function salvageXmlBlock(body: string): { name?: string } {
  const headEnd = body.indexOf(">");
  const nameMatch = NAME_RE.exec((headEnd === -1 ? body : body.slice(0, headEnd)).trim());
  const name = (nameMatch?.[1] ?? nameMatch?.[2] ?? "").trim();
  return name ? { name } : {};
}

function renderValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? null);
}

export const xmlDialect: DialectDefinition = {
  dialect: "xml",
  resultOpenTokens: [RESULT_OPEN],
  callMarkup: {
    closers: ["</parameter>", CLOSE],
    openers: [
      /<invoke\s+name\s*=\s*["'][^"'\n]+["']\s*>/,
      /<parameter\s+name\s*=\s*["'][^"'\n]+["']\s*>/
    ],
    blocks: [
      {
        open: "<invoke\\s+name\\s*=\\s*[\"'][^\"'\\n]+[\"'][^>\\n]*>(?=[^`~]*?<(?:parameter\\b|/invoke>))",
        close: CLOSE
      },
      // Templates that wrap the element in the Hermes tag.
      { open: "<tool_call>(?=[^`~]*?<invoke\\b)", close: "</tool_call>" }
    ]
  },
  syntaxPrompt: SYNTAX_PROMPT,
  createScanner(tools: readonly InbandTool[]) {
    return createBlockScanner([
      {
        open: OPEN,
        close: CLOSE,
        parse: (body, defects) => parseXmlBlock(body, tools, defects),
        salvage: salvageXmlBlock
      }
    ]);
  },
  renderToolCall(name, args) {
    const params = Object.entries(args)
      .map(([key, value]) => `<parameter name="${key}">${renderValue(value)}</parameter>`)
      .join("\n");
    return params
      ? `<invoke name="${name}">\n${params}\n${CLOSE}`
      : `<invoke name="${name}">\n${CLOSE}`;
  },
  renderToolResult(name, text, isError) {
    const status = isError ? ' status="error"' : "";
    return `${RESULT_OPEN}\n${name}${status}\n${text}\n${RESULT_CLOSE}`;
  },
  renderThinking(text) {
    return `<thinking>\n${text}\n</thinking>`;
  }
};
