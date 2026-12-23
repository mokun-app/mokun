/**
 * Qwen-Coder XML dialect — the block Qwen3-Coder, Qwen3.5/3.6 and their
 * trainees (Nemotron 3, MiMo, Step) were trained on, verbatim from their chat
 * templates:
 *
 *   <tool_call>
 *   <function=read>
 *   <parameter=path>
 *   src/a.ts
 *   </parameter>
 *   </function>
 *   </tool_call>
 *
 * Like GLM and XML it carries values UNQUOTED and types them from the schema,
 * so a long string argument needs no JSON escaping — the failure class of a
 * large Hermes payload written without a grammar. The `<tool_call>` tag is
 * shared with Hermes, so a model that falls back to a JSON body still parses.
 */

import { normalizeXmlParameterRecord } from "../../../tools/tool-arg-normalize.js";
import type { DialectDefinition, InbandDefect, InbandTool } from "../dialect-types.js";
import {
  coerceInbandValue,
  collectInbandParameter,
  createBlockScanner,
  propertySchema,
  rekeyStrayParameterOpen,
  type ParsedInbandCall
} from "../inband-scanner.js";
import { parseHermesBlock, salvageHermesBlock } from "./hermes.js";

const OPEN = "<tool_call>";
const CLOSE = "</tool_call>";
const RESULT_OPEN = "<tool_response>";
const RESULT_CLOSE = "</tool_response>";

const FUNCTION_RE = /<function=([^>\s]+)\s*>/;
const PARAM_RE = /<parameter=([^>]+?)\s*>([\s\S]*?)<\/parameter>/g;
/** Normalization note: parameters after a closed element, read as a further call of it. */
export const PARAMETERS_AFTER_CLOSE_NOTE = "parameters_after_function_close:";

const STRAY_OPEN_RE = /^\s*<parameter=([^>]+?)\s*>/;

const SYNTAX_PROMPT = `## Tool calls

Call a tool by emitting exactly this block — nothing after it:

${OPEN}
<function=TOOL_NAME>
<parameter=ARG>
VALUE
</parameter>
</function>
${CLOSE}

Rules:
- Values are written **plain, without quotes**. A string argument is taken verbatim, so paths, shell commands and multi-line text need no escaping.
- Objects, arrays, numbers and booleans are written as JSON (\`50\`, \`true\`, \`["a","b"]\`, \`{"k": 1}\`).
- Required parameters MUST be specified.
- For several independent actions emit several blocks back to back, one per tool call.
- NEVER write a ${RESULT_OPEN} block. Results are delivered to you; inventing one is a hallucination and the turn will be discarded.
- After emitting your calls, stop. Wait for the results before continuing.`;

function trimBlockNewlines(value: string): string {
  return value.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

/** One call's text inside a block: a `<function>` element, or parameters left after one closed. */
interface FunctionSegment {
  name: string;
  /** Text holding the call's parameters. */
  inner: string;
  /** The segment as written, from its opener (or first parameter) to its closer. */
  raw: string;
  afterClose: boolean;
}

const FUNCTION_TOKEN_RE = /<function=([^>\s]+)\s*>|<\/function>/g;

/**
 * Reads a block as a sequence of function elements: each `<function=NAME>` is a
 * call. Parameters that follow a closed element without a new opener are a
 * further call of the function that element named. Text between elements
 * (a nested `<tool_call>`, a stray closer) carries no call.
 */
function functionSegments(body: string): FunctionSegment[] {
  const segments: FunctionSegment[] = [];
  let open: { name: string; start: number; innerStart: number } | undefined;
  let lastClosed: string | undefined;
  let pos = 0;
  const closeOpen = (end: number, rawEnd: number): void => {
    if (!open) return;
    segments.push({
      name: open.name,
      inner: body.slice(open.innerStart, end),
      raw: body.slice(open.start, rawEnd),
      afterClose: false
    });
    lastClosed = open.name;
    open = undefined;
  };
  const takeTail = (end: number): void => {
    const tail = body.slice(pos, end);
    PARAM_RE.lastIndex = 0;
    if (lastClosed && PARAM_RE.test(tail)) {
      segments.push({ name: lastClosed, inner: tail, raw: tail.trim(), afterClose: true });
    }
  };
  FUNCTION_TOKEN_RE.lastIndex = 0;
  let token: RegExpExecArray | null;
  while ((token = FUNCTION_TOKEN_RE.exec(body)) !== null) {
    const end = token.index + token[0].length;
    if (token[1] === undefined) {
      if (open) closeOpen(token.index, end);
      else takeTail(token.index);
    } else {
      if (open) closeOpen(token.index, token.index);
      else takeTail(token.index);
      open = { name: token[1].trim(), start: token.index, innerStart: end };
    }
    pos = end;
  }
  if (open) closeOpen(body.length, body.length);
  else takeTail(body.length);
  return segments;
}

function parseFunctionSegment(
  segment: FunctionSegment,
  tools: readonly InbandTool[],
  defects: InbandDefect[]
): ParsedInbandCall | null {
  const { name } = segment;
  if (!name) return null;
  const tool = tools.find((entry) => entry.name === name);

  const typed: Record<string, unknown> = {};
  const untyped: Record<string, string | string[]> = {};
  const normalizations: string[] = [];
  if (segment.afterClose) normalizations.push(`${PARAMETERS_AFTER_CLOSE_NOTE}${name}`);
  const refusal = { tool: name, defects };
  PARAM_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PARAM_RE.exec(segment.inner)) !== null) {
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
    if (schema?.type !== undefined) {
      // A repeated array parameter concatenates; any other repeat is malformed.
      const coerced = schema.type === "string" ? value : coerceInbandValue(value, schema.type);
      if (!collectInbandParameter(typed, key, coerced, schema.type, normalizations, refusal))
        return null;
      continue;
    }
    const existing = untyped[key];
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

/** A block of several function elements yields several calls; one yields one. */
export function parseQwenXmlBlock(
  body: string,
  tools: readonly InbandTool[],
  defects: InbandDefect[] = []
): ParsedInbandCall | ParsedInbandCall[] | null {
  if (!FUNCTION_RE.test(body)) return parseHermesBlock(body);
  const segments = functionSegments(body);
  const several = segments.length > 1;
  const calls: ParsedInbandCall[] = [];
  for (const segment of segments) {
    const before = defects.length;
    const call = parseFunctionSegment(segment, tools, defects);
    if (call) calls.push(several ? { ...call, raw: segment.raw } : call);
    else if (several && defects.length > before) {
      defects[before] = { ...defects[before]!, raw: segment.raw };
      defects.length = before + 1;
    }
  }
  if (calls.length === 0) return null;
  return calls.length === 1 && !several ? calls[0]! : calls;
}

/** A body is whole once its `<function>` element closed (or its JSON parses). */
export function isCompleteQwenXmlBody(body: string): boolean {
  if (FUNCTION_RE.test(body)) return /<\/function>\s*$/.test(body);
  return parseHermesBlock(body) !== null;
}

export function salvageQwenXmlBlock(body: string): { name?: string; rawArguments?: string } {
  const fn = FUNCTION_RE.exec(body);
  if (fn) return { name: fn[1]!.trim() };
  return salvageHermesBlock(body);
}

function renderValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? null);
}

export const qwenXmlDialect: DialectDefinition = {
  dialect: "qwen_xml",
  resultOpenTokens: [RESULT_OPEN],
  callMarkup: {
    closers: ["</parameter>", "</function>", CLOSE],
    openers: [/<tool_call>/, /<function=[^>\s]+\s*>/, /<parameter=[^>\n]+?\s*>/],
    blocks: [
      // A value that mentions `</tool_call>` does not end the block; a call that
      // never closes its function still ends at the last closer before the next call.
      {
        open: `${OPEN}(?=[^\`~]*?<function=)`,
        close: `</function>\\s*${CLOSE}|${CLOSE}(?!(?:(?!${OPEN})[\\s\\S])*</function>\\s*${CLOSE})`
      },
      // Also read without the wrapper (`xml-function-calls.ts`).
      { open: "<function=[^>\\n]+>(?=[^`~]*?<parameter[=\\s])", close: "</function>" }
    ]
  },
  syntaxPrompt: SYNTAX_PROMPT,
  createScanner(tools: readonly InbandTool[]) {
    return createBlockScanner([
      {
        open: OPEN,
        close: CLOSE,
        parse: (body, defects) => parseQwenXmlBlock(body, tools, defects),
        isComplete: isCompleteQwenXmlBody,
        salvage: salvageQwenXmlBlock
      }
    ]);
  },
  renderToolCall(name, args) {
    const params = Object.entries(args)
      .map(([key, value]) => `<parameter=${key}>\n${renderValue(value)}\n</parameter>\n`)
      .join("");
    return `${OPEN}\n<function=${name}>\n${params}</function>\n${CLOSE}`;
  },
  renderToolResult(name, text, isError) {
    const status = isError ? ' status="error"' : "";
    return `${RESULT_OPEN}\n${name}${status}\n${text}\n${RESULT_CLOSE}`;
  },
  renderThinking(text) {
    return `<think>\n${text}\n</think>`;
  }
};
