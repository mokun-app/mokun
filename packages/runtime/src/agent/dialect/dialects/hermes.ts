/**
 * Hermes dialect — `<tool_call>{"name":…,"arguments":{…}}</tool_call>`.
 *
 * The training format of Qwen2.5/Qwen3, Hermes, Mistral-family and most
 * OpenAI-compatible open models. Arguments ride as JSON, so this dialect needs
 * no schema: only the envelope changes relative to native tool calling.
 */

import { parseNormalizedToolArguments } from "../../../tools/tool-arg-normalize.js";
import type { DialectDefinition, InbandTool } from "../dialect-types.js";
import { createBlockScanner, type ParsedInbandCall } from "../inband-scanner.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const OPEN = "<tool_call>";
const CLOSE = "</tool_call>";
const RESULT_OPEN = "<tool_response>";
const RESULT_CLOSE = "</tool_response>";

const SYNTAX_PROMPT = `## Tool calls

Call a tool by emitting exactly this block — nothing else on the line before or after it:

${OPEN}
{"name": "TOOL_NAME", "arguments": {"ARG": "VALUE"}}
${CLOSE}

Rules:
- \`arguments\` is a JSON object matching the tool's schema. Never a JSON string.
- For several independent actions emit several blocks back to back, one per tool call.
- NEVER write a ${RESULT_OPEN} block. Results are delivered to you; inventing one is a hallucination and the turn will be discarded.
- After emitting your calls, stop. Wait for the results before continuing.`;

/** Accepts the `arguments` alias local models use most often. */
function readArgumentsField(payload: Record<string, unknown>): Record<string, unknown> {
  for (const key of ["arguments", "parameters", "args", "input"]) {
    const value = payload[key];
    if (typeof value === "string") {
      const parsed = parseNormalizedToolArguments(value);
      if (Object.keys(parsed).length > 0) return parsed;
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  }
  return {};
}

export function parseHermesBlock(body: string): ParsedInbandCall | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    // Models occasionally wrap the JSON in prose or a fence; take the outermost
    // brace span before giving up.
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      payload = JSON.parse(trimmed.slice(start, end + 1));
    } catch (error) {
      noteSuppressedError("hermes.parseHermesBlock", error, "probe");
      return null;
    }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  const name = record.name ?? record.tool ?? record.function;
  if (typeof name !== "string" || !name.trim()) return null;
  return { name: name.trim(), arguments: readArgumentsField(record) };
}

const NAME_FIELD_RE = /"(?:name|tool|function)"\s*:\s*"([^"\\]+)"/;
const ARGUMENTS_FIELD_RE = /"(?:arguments|parameters|args|input)"\s*:/;

/** `}` minus `{` outside JSON strings — how many closers `text` has to spare. */
function surplusClosingBraces(text: string): number {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return -depth;
}

/**
 * Name and raw `arguments` text of a body that is not valid JSON, so the
 * shared repair plane (`preferStreamedToolArgumentsJson`) sees exactly what a
 * malformed native tool call would carry.
 */
export function salvageHermesBlock(body: string): { name?: string; rawArguments?: string } {
  const name = NAME_FIELD_RE.exec(body)?.[1]?.trim();
  const argsMatch = ARGUMENTS_FIELD_RE.exec(body);
  if (!argsMatch) return name ? { name } : {};
  let rawArguments = body.slice(argsMatch.index + argsMatch[0].length).trim();
  // Drop the envelope's own closer when the arguments text has one to spare.
  if (rawArguments.endsWith("}") && surplusClosingBraces(rawArguments) > 0) {
    rawArguments = rawArguments.slice(0, -1).trimEnd();
  }
  return { ...(name ? { name } : {}), rawArguments };
}

/** Spec for every `<tool_call>{json}</tool_call>` shape (Hermes, leaked JSON). */
export const HERMES_BLOCK_SPEC = {
  open: OPEN,
  close: CLOSE,
  parse: parseHermesBlock,
  isComplete: (body: string) => parseHermesBlock(body) !== null,
  salvage: salvageHermesBlock
};

export const hermesDialect: DialectDefinition = {
  dialect: "hermes",
  resultOpenTokens: [RESULT_OPEN],
  callMarkup: {
    closers: [CLOSE],
    openers: [/<tool_call>/],
    blocks: [
      // The parser also accepts the JSON body inside a fence.
      { open: `${OPEN}(?=[^\`~{]*(?:\`{3}[\\w-]*\\s*)?\\{\\s*")`, close: CLOSE },
      // The alias some local templates emit for the same payload.
      { open: "<functioncall>(?=\\s*\\{)", close: "</functioncall>" }
    ]
  },
  syntaxPrompt: SYNTAX_PROMPT,
  createScanner(_tools: readonly InbandTool[]) {
    return createBlockScanner([HERMES_BLOCK_SPEC]);
  },
  renderToolCall(name, args) {
    return `${OPEN}\n${JSON.stringify({ name, arguments: args })}\n${CLOSE}`;
  },
  renderToolResult(name, text, isError) {
    const status = isError ? ' status="error"' : "";
    return `${RESULT_OPEN}\n${name}${status}\n${text}\n${RESULT_CLOSE}`;
  },
  renderThinking(text) {
    return `<think>\n${text}\n</think>`;
  }
};
