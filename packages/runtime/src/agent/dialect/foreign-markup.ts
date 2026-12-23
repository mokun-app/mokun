/**
 * Foreign tool-call / thinking markup → the canonical shapes Mokun parses.
 *
 * A serving stack normally parses a model's native syntax into `tool_calls` /
 * `reasoning_content`. When it does not (older llama.cpp, a missing parser, a
 * GGUF with a community template), the raw syntax leaks into `content`. Rather
 * than one parser per model, every foreign form is rewritten into a shape the
 * existing scanners already read:
 *
 * - Hermes `<tool_call>{"name","arguments"}</tool_call>` — Kimi K2, Harmony
 *   (gpt-oss), Mistral `[TOOL_CALLS]`, Gemma 4, Inkling, Llama `<|python_tag|>`
 * - `<invoke name><parameter name>` — DeepSeek DSML (V4/V4.1), Kimi K3 XTML,
 *   MiniMax M2/M3
 * - GLM `<tool_call>NAME<arg_key>` — Hy (`:opensource` tags)
 * - Qwen3-Coder XML — Seed-OSS `<seed:tool_call>`
 * - `<think>` — `<seed:think>`, `<think:opensource>`, `<mm:think>`, `[THINK]`
 *
 * Syntax verified against each family's official chat template / encoder.
 * A new family is one table row, never a new code path.
 */

import { takeJsonValue } from "../formatters/react-text-tool-markup.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { CallBlock } from "./dialect-types.js";

type Rewrite = (text: string) => string;

/** The balanced JSON object/array at the start of `text`, if any. */
function leadingJson(text: string): string | undefined {
  return takeJsonValue(text, 0)?.raw;
}

function hermesCall(name: string, argumentsJson: string): string {
  const args = argumentsJson.trim() || "{}";
  return `<tool_call>{"name":${JSON.stringify(name.trim())},"arguments":${args}}</tool_call>`;
}

const GEMMA_STRING_DELIMITER = '<|"|>';
const BARE_KEY = /[A-Za-z_][\w-]*/y;

/** Index just past the JSON string literal that opens at `start`. */
function endOfJsonString(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length && source[i] !== '"') i += source[i] === "\\" ? 2 : 1;
  return Math.min(i + 1, source.length);
}

/**
 * Gemma 4 argument syntax (bare keys, strings delimited by `<|"|>`) as JSON.
 * Strings are copied whole, so no character inside one is ever read as syntax.
 */
export function gemmaArgumentsToJson(source: string): string {
  let json = "";
  let i = 0;
  while (i < source.length) {
    if (source.startsWith(GEMMA_STRING_DELIMITER, i)) {
      const from = i + GEMMA_STRING_DELIMITER.length;
      const close = source.indexOf(GEMMA_STRING_DELIMITER, from);
      const end = close < 0 ? source.length : close;
      json += JSON.stringify(source.slice(from, end));
      i = close < 0 ? source.length : close + GEMMA_STRING_DELIMITER.length;
      continue;
    }
    const ch = source[i]!;
    if (ch === '"') {
      const end = endOfJsonString(source, i);
      json += source.slice(i, end);
      i = end;
      continue;
    }
    BARE_KEY.lastIndex = i;
    const key = BARE_KEY.exec(source)?.[0];
    const afterKey = key === undefined ? -1 : skipSpaces(source, i + key.length);
    const opensKey = /[{,]$/.test(json.trimEnd());
    if (key !== undefined && opensKey && source[afterKey] === ":") {
      json += JSON.stringify(key);
      i += key.length;
      continue;
    }
    if (key !== undefined) {
      json += key;
      i += key.length;
      continue;
    }
    json += ch;
    i += 1;
  }
  return json;
}

function skipSpaces(source: string, from: number): number {
  let i = from;
  while (i < source.length && /\s/.test(source[i]!)) i += 1;
  return i;
}

/** `[{"name":…}, …]` → named calls; anything else is not a call array. */
function parseCallArray(raw: string): Array<Record<string, unknown>> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    noteSuppressedError("foreign-markup.parseCallArray", error, "probe");
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;
  const calls = parsed.filter(
    (call): call is Record<string, unknown> =>
      Boolean(call) &&
      typeof call === "object" &&
      typeof (call as { name?: unknown }).name === "string"
  );
  return calls.length ? calls : undefined;
}

/** Mistral has no closing token: the JSON object after `[ARGS]` ends the call. */
function rewriteMistral(text: string): string {
  if (!text.includes("[TOOL_CALLS]")) return text;
  let out = "";
  let cursor = 0;
  const marker = /\[TOOL_CALLS\]\s*/g;
  let match: RegExpExecArray | null;
  while ((match = marker.exec(text)) !== null) {
    out += text.slice(cursor, match.index);
    const rest = text.slice(match.index + match[0].length);
    const named = /^([A-Za-z_][\w.-]*)\s*\[ARGS\]\s*/.exec(rest);
    if (named) {
      const json = leadingJson(rest.slice(named[0].length));
      if (json) {
        out += hermesCall(named[1]!, json);
        cursor = match.index + match[0].length + named[0].length + json.length;
        marker.lastIndex = cursor;
        continue;
      }
    }
    // Pre-v11: `[TOOL_CALLS][{"name":…,"arguments":…}, …]`
    const array = rest.startsWith("[") ? leadingJson(rest) : undefined;
    if (array) {
      const calls = parseCallArray(array);
      if (calls) {
        out += calls
          .map((call) =>
            hermesCall(String(call.name), JSON.stringify(call.arguments ?? call.parameters ?? {}))
          )
          .join("");
        cursor = match.index + match[0].length + array.length;
        marker.lastIndex = cursor;
        continue;
      }
    }
    out += match[0];
    cursor = match.index + match[0].length;
  }
  return out + text.slice(cursor);
}

/** MiniMax M3 spells parameters as elements (`<path>…</path>`). */
function elementParamsToParameters(body: string): string {
  if (/<parameter\s/i.test(body)) return body;
  return body.replace(
    /<([A-Za-z_][\w-]*)>([\s\S]*?)<\/\1>/g,
    (_all, key: string, value: string) => `<parameter name="${key}">${value}</parameter>`
  );
}

/**
 * One family of leaked tool-call syntax: `signal` finds its markers in text,
 * `rewrite` turns it into the canonical shapes. Parsing, detection and display
 * stripping all read this table, so a markup the parser accepts is also
 * detected and hidden. `blocks` are the extents of the family's own calls.
 */
interface ForeignToolMarkup {
  signal: RegExp;
  rewrite: Rewrite;
  blocks: readonly CallBlock[];
}

const DSML_TAG = "[｜|]DSML[｜|]\\s?(?:function_calls|tool_calls|invoke)";

const FOREIGN_TOOL_MARKUP: readonly ForeignToolMarkup[] = [
  // MiniMax M3 namespace token.
  {
    signal: /\]<\]minimax\[>\[/,
    rewrite: (text) => text.replace(/\]<\]minimax\[>\[/g, ""),
    blocks: []
  },
  // DeepSeek DSML (V4 `<｜DSML｜…`, V4.1 `<｜DSML｜ …`, ASCII `<|DSML|…`).
  {
    signal: /<\/?[｜|]?DSML|｜DSML｜/,
    rewrite: (text) =>
      text
        .replace(/<(\/?)[｜|]DSML[｜|]\s?/g, "<$1")
        .replace(/(<parameter\s+name="[^"]*")\s+string="(?:true|false)"/g, "$1")
        .replace(/<\/?(?:tool_)?calls>/g, ""),
    blocks: [{ open: `<${DSML_TAG}`, close: `</${DSML_TAG}>` }]
  },
  // Kimi K3 XTML.
  {
    signal: /<\|open\|>/,
    rewrite: (text) =>
      text
        .replace(/<\|open\|>call\s+tool="([^"]+)"[^<]*<\|sep\|>/g, '<invoke name="$1">')
        .replace(/<\|open\|>argument\s+key="([^"]+)"[^<]*<\|sep\|>/g, '<parameter name="$1">')
        .replace(/<\|close\|>argument<\|sep\|>/g, "</parameter>")
        .replace(/<\|close\|>call<\|sep\|>/g, "</invoke>")
        .replace(/<\|(?:open|close)\|>tools<\|sep\|>/g, ""),
    blocks: [
      { open: "<\\|open\\|>(?:call|tools)\\b", close: "<\\|close\\|>(?:call|tools)<\\|sep\\|>" }
    ]
  },
  // `<invoke>` wrappers (DSML, XTML, MiniMax M2/M3), elements as parameters.
  {
    signal: /<invoke\b|<minimax:tool_call>/,
    rewrite: (text) =>
      text
        .replace(/<(?:minimax:)?tool_call>\s*(?=<invoke\b)/g, "")
        .replace(/(<\/invoke>)\s*<\/(?:minimax:)?tool_call>/g, "$1")
        .replace(
          /<invoke\s+name="([^"]+)">([\s\S]*?)<\/invoke>/g,
          (_all, name: string, body: string) =>
            `<invoke name="${name}">${elementParamsToParameters(body)}</invoke>`
        ),
    blocks: [{ open: "<minimax:tool_call>", close: "</minimax:tool_call>" }]
  },
  // Kimi K2 sections.
  {
    signal: /<\|tool_calls?_(?:section_)?(?:begin|end)\|>/,
    rewrite: (text) =>
      text
        .replace(
          /<\|tool_call_begin\|>\s*(?:functions\.)?([\w.-]+?)(?::\d+)?\s*<\|tool_call_argument_begin\|>([\s\S]*?)<\|tool_call_end\|>/g,
          (_all, name: string, args: string) => hermesCall(name, args)
        )
        .replace(/<\|tool_calls_section_(?:begin|end)\|>/g, ""),
    blocks: [
      {
        open: "<\\|tool_calls?_(?:section_)?begin\\|>",
        close: "<\\|tool_calls?_(?:section_)?end\\|>"
      }
    ]
  },
  // Harmony (gpt-oss): either token order before `<|message|>`. A closing token
  // that is also the stop token never reaches the text, so end of text closes too.
  {
    signal:
      /to=functions\.[\w.-]+\s*(?:<\|channel\|>commentary)?\s*(?:<\|constrain\|>)?\s*(?:json)?\s*<\|message\|>/,
    rewrite: (text) =>
      text.replace(
        /(?:<\|start\|>assistant\s*)?(?:<\|channel\|>commentary\s*)?to=functions\.([\w.-]+)\s*(?:<\|channel\|>commentary)?\s*(?:<\|constrain\|>)?\s*(?:json)?\s*<\|message\|>([\s\S]*?)(?:<\|call\|>|$)/g,
        (_all, name: string, args: string) => hermesCall(name, args)
      ),
    blocks: [
      { open: "to=functions\\.(?=[\\w.-]+[^\\n]{0,64}<\\|message\\|>)", close: "<\\|call\\|>" }
    ]
  },
  // Gemma 4.
  {
    signal: /<\|tool_call>/,
    rewrite: (text) =>
      text.replace(
        /<\|tool_call>\s*call:([\w.-]+)\s*(\{[\s\S]*?\})\s*(?:<tool_call\|>|$)/g,
        (_all, name: string, args: string) => hermesCall(name, gemmaArgumentsToJson(args))
      ),
    blocks: [{ open: "<\\|tool_call>", close: "<tool_call\\|>" }]
  },
  // Inkling / Llama 3 python tag: a Hermes payload behind another delimiter.
  {
    signal: /<\|content_invoke_tool_json\|>|<\|python_tag\|>/,
    rewrite: (text) =>
      text
        .replace(
          /(?:<\|message_model\|>[\w.-]*)?<\|content_invoke_tool_json\|>([\s\S]*?)(?:<\|end_message\|>|$)/g,
          (_all, body: string) => `<tool_call>${body}</tool_call>`
        )
        .replace(
          /<\|python_tag\|>\s*(\{[\s\S]*?\})\s*(?:<\|eom_id\|>|<\|eot_id\|>|$)/g,
          (_all, body: string) => `<tool_call>${body}</tool_call>`
        ),
    blocks: [
      { open: "<\\|content_invoke_tool_json\\|>", close: "<\\|end_message\\|>" },
      { open: "<\\|python_tag\\|>", close: "<\\|(?:eom_id|eot_id)\\|>" }
    ]
  },
  // Mistral: a call is `[TOOL_CALLS]name[ARGS]{…}` or the pre-v11 array.
  {
    signal: /\[TOOL_CALLS\]\s*(?:[A-Za-z_][\w.-]*\s*\[ARGS\]|\[|$)/,
    rewrite: rewriteMistral,
    blocks: [{ open: "\\[TOOL_CALLS\\](?=\\s*(?:[\\w.-]+\\s*\\[ARGS\\]|\\[\\s*\\{))" }]
  },
  // Hy (`:opensource`) → GLM arg_key/arg_value; a bare `<tool_calls>` wrapper goes too.
  {
    signal: /<\/?(?:tool_calls?|arg_key|arg_value|tool_sep):opensource>|<\/?tool_calls>/,
    rewrite: (text) =>
      text
        .replace(/<(\/?)(tool_calls?|arg_key|arg_value):opensource>/g, "<$1$2>")
        .replace(/<tool_sep:opensource>/g, "\n")
        .replace(/<\/?tool_calls>/g, ""),
    blocks: [
      { open: "<tool_call:opensource>", close: "</tool_call:opensource>" },
      { open: "<tool_calls>(?=\\s*<)", close: "</tool_calls>" }
    ]
  },
  // Seed-OSS → Qwen3-Coder XML.
  {
    signal: /<\/?seed:tool_call>/,
    rewrite: (text) => text.replace(/<(\/?)seed:tool_call>/g, "<$1tool_call>"),
    blocks: [{ open: "<seed:tool_call>", close: "</seed:tool_call>" }]
  }
];

/** Every foreign family's call shapes, as written before any rewrite. */
export const FOREIGN_CALL_BLOCKS: readonly CallBlock[] = FOREIGN_TOOL_MARKUP.flatMap(
  (row) => row.blocks
);

/** The canonical shapes the parsers read; tags the rewrites above produce. */
const CANONICAL_TOOL_MARKUP_SIGNAL =
  /<\/?tool_call>|<\/?functioncall>|<function\s*=|<\/function>|<parameter[=\s]|<\/parameter>/;

/** Every marker of a leaked tool call: foreign families and canonical tags. */
export const FOREIGN_TOOL_CALL_SIGNAL_RE = new RegExp(
  [
    ...FOREIGN_TOOL_MARKUP.map((row) => row.signal.source),
    CANONICAL_TOOL_MARKUP_SIGNAL.source
  ].join("|"),
  "i"
);

/** True when text carries leaked tool-call syntax of any family the parsers read. */
export function hasForeignToolCallMarkup(text: string): boolean {
  return FOREIGN_TOOL_CALL_SIGNAL_RE.test(text);
}

/** Rewrite leaked foreign tool-call syntax into canonical shapes. Idempotent. */
export function normalizeForeignToolMarkup(text: string): string {
  if (!text) return text;
  return FOREIGN_TOOL_MARKUP.reduce(
    (current, row) => (row.signal.test(current) ? row.rewrite(current) : current),
    text
  );
}

const CANONICAL_TOOL_CALL_BLOCKS = [
  /<tool_call>[\s\S]*?<\/tool_call>/gi,
  /<function\s*=[^>]*>[\s\S]*?<\/function>/gi,
  /<functioncall>[\s\S]*?<\/functioncall>/gi,
  /<invoke\b[^>]*>[\s\S]*?<\/invoke>/gi,
  /<parameter[=\s][^>]*>[\s\S]*?<\/parameter>/gi
];

const CANONICAL_TOOL_CALL_OPEN =
  /<(?:tool_call|functioncall|function\s*=|invoke\b|parameter[=\s])/i;

const STRAY_TOOL_CALL_TAGS = /<\/?(?:tool_call|functioncall|function|invoke|parameter)\b[^>]*>/gi;

/**
 * Display text without leaked tool-call syntax: whole calls are removed, an
 * unfinished call (a stream still writing it) cuts the text at its opener, and
 * stray tags go. Reads the same table the parsers do.
 */
export function stripForeignToolCallMarkup(text: string): string {
  let result = normalizeForeignToolMarkup(text);
  for (const block of CANONICAL_TOOL_CALL_BLOCKS) result = result.replace(block, "");
  const cut = [CANONICAL_TOOL_CALL_OPEN, ...FOREIGN_TOOL_MARKUP.map((row) => row.signal)]
    .map((re) => result.search(re))
    .filter((index) => index >= 0);
  if (cut.length > 0) result = result.slice(0, Math.min(...cut));
  return result.replace(STRAY_TOOL_CALL_TAGS, "");
}

/** Rewrite foreign thinking delimiters to `<think>` / `</think>`. */
export function normalizeForeignThinkingMarkup(text: string): string {
  if (!text) return text;
  return text
    .replace(/<(\/?)(?:seed:think|think:opensource|mm:think)>/g, "<$1think>")
    .replace(/\[THINK\]/g, "<think>")
    .replace(/\[\/THINK\]/g, "</think>");
}
