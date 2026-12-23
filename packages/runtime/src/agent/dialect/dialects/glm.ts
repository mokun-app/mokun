/**
 * GLM dialect — the arg-key/arg-value block GLM-4.5 / 4.6 were trained on.
 *
 *   <tool_call>read
 *   <arg_key>path</arg_key>
 *   <arg_value>src/a.ts</arg_value>
 *   </tool_call>
 *
 * Values are carried UNQUOTED and verbatim, so a path, a shell command or a
 * whole file body needs no JSON escaping — the biggest practical win over the
 * Hermes envelope for edit-heavy work. The price is that typing comes from the
 * schema: a `string` parameter keeps its text as-is, everything else is JSON.
 */

import type { DialectDefinition, InbandDefect, InbandTool } from "../dialect-types.js";
import {
  coerceInbandValue,
  collectInbandParameter,
  createBlockScanner,
  propertySchema,
  type ParsedInbandCall
} from "../inband-scanner.js";

const OPEN = "<tool_call>";
const CLOSE = "</tool_call>";
const RESULT_OPEN = "<tool_response>";
const RESULT_CLOSE = "</tool_response>";

const PAIR_RE = /<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/g;

const SYNTAX_PROMPT = `## Tool calls

Call a tool by emitting exactly this block — the tool name on the first line, then one key/value pair per argument:

${OPEN}TOOL_NAME
<arg_key>ARG</arg_key>
<arg_value>VALUE</arg_value>
${CLOSE}

Rules:
- Values are written **plain, without quotes**. A string argument is taken verbatim, so paths, shell commands and multi-line file contents need no escaping. Writing "value" would include the quote characters.
- Numbers, booleans and arrays are written as JSON (\`50\`, \`true\`, \`["a","b"]\`).
- For several independent actions emit several blocks back to back, one per tool call.
- NEVER write a ${RESULT_OPEN} block. Results are delivered to you; inventing one is a hallucination and the turn will be discarded.
- After emitting your calls, stop. Wait for the results before continuing.`;

/** Strips the single block-delimiting newline the renderer adds on each side. */
function trimBlockNewlines(value: string): string {
  return value.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

export function parseGlmBlock(
  body: string,
  tools: readonly InbandTool[],
  defects: InbandDefect[] = []
): ParsedInbandCall | null {
  const newlineIdx = body.indexOf("\n");
  const head = (newlineIdx === -1 ? body : body.slice(0, newlineIdx)).trim();
  if (!head) return null;
  const name = head.split(/\s+/)[0]!;
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) return null;
  const tool = tools.find((entry) => entry.name === name);

  // Schema-typed strings are final the moment they are captured — running them
  // back through the loose normalizer would turn a verbatim "4" into the number
  // 4 and undo the whole point of schema-driven typing. Everything else may
  // still be a stringified array/object, which the shared normalizer unwraps.
  const verbatim: Record<string, unknown> = {};
  const loose: Record<string, unknown> = {};
  const normalizations: string[] = [];
  const refusal = { tool: name, defects };
  PAIR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PAIR_RE.exec(body)) !== null) {
    const key = match[1]!.trim();
    if (!key) continue;
    const schema = propertySchema(tool, key);
    const value = trimBlockNewlines(match[2]!);
    // A repeated array key concatenates; any other repeat is malformed, never last-wins.
    const stored =
      schema?.type === "string"
        ? collectInbandParameter(verbatim, key, value, schema.type, normalizations, refusal)
        : collectInbandParameter(
            loose,
            key,
            coerceInbandValue(value, schema?.type),
            schema?.type,
            normalizations,
            refusal
          );
    if (!stored) return null;
  }
  // A repeated twin scalar (a string, so verbatim) fills its plural here while a
  // written plural sits in `loose`: both lists are the call's, so they join.
  for (const [key, value] of Object.entries(verbatim)) {
    const written = loose[key];
    if (Array.isArray(value) && Array.isArray(written)) {
      verbatim[key] = [...(written as unknown[]), ...(value as unknown[])];
    }
  }
  return {
    name,
    arguments: { ...loose, ...verbatim },
    ...(normalizations.length > 0 ? { normalizations } : {})
  };
}

/** Tool name of a GLM body `parseGlmBlock` rejected. */
export function salvageGlmBlock(body: string): { name?: string } {
  const head = body.trimStart().split(/\s+/)[0] ?? "";
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(head) ? { name: head } : {};
}

function renderValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? null);
}

export const glmDialect: DialectDefinition = {
  dialect: "glm",
  resultOpenTokens: [RESULT_OPEN],
  callMarkup: {
    closers: ["</arg_key>", "</arg_value>", CLOSE],
    openers: [/<tool_call>/, /<arg_key>/, /<arg_value>/],
    blocks: [{ open: `${OPEN}(?=\\s*[\\w.-]+\\s*<arg_key>)`, close: CLOSE }]
  },
  syntaxPrompt: SYNTAX_PROMPT,
  createScanner(tools: readonly InbandTool[]) {
    return createBlockScanner([
      {
        open: OPEN,
        close: CLOSE,
        parse: (body, defects) => parseGlmBlock(body, tools, defects),
        salvage: salvageGlmBlock
      }
    ]);
  },
  renderToolCall(name, args) {
    const pairs = Object.entries(args)
      .map(
        ([key, value]) => `<arg_key>${key}</arg_key>\n<arg_value>${renderValue(value)}</arg_value>`
      )
      .join("\n");
    return pairs ? `${OPEN}${name}\n${pairs}\n${CLOSE}` : `${OPEN}${name}\n${CLOSE}`;
  },
  renderToolResult(name, text, isError) {
    const status = isError ? ' status="error"' : "";
    return `${RESULT_OPEN}\n${name}${status}\n${text}\n${RESULT_CLOSE}`;
  },
  renderThinking(text) {
    return `<think>\n${text}\n</think>`;
  }
};
