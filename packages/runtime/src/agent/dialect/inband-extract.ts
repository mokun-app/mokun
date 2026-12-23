/**
 * Turning in-band blocks in completed assistant text into provider tool calls.
 *
 * Two callers, one mechanism:
 *
 * - **Dialect mode** — the model was asked for this syntax, so `extractInbandCalls`
 *   with the active dialect is the primary tool-call path.
 * - **Native mode** — the server's chat template leaked a call as text instead of
 *   parsing it. `extractLeakedInbandCalls` tries every dialect's block shape
 *   with a scanner, not a regex, so nested braces, stringified argument objects
 *   and surrounding prose survive.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { Dialect, InbandTool } from "./dialect-types.js";
import { getDialectDefinition } from "./dialect-registry.js";
import { createBlockScanner, type BlockScannerSpec } from "./inband-scanner.js";
import { parseHermesBlock, salvageHermesBlock } from "./dialects/hermes.js";
import { parseGlmBlock, salvageGlmBlock } from "./dialects/glm.js";
import {
  isCompleteQwenXmlBody,
  parseQwenXmlBlock,
  salvageQwenXmlBlock
} from "./dialects/qwen-xml.js";
import { parseXmlBlock, salvageXmlBlock } from "./dialects/xml.js";
import type { InbandDefect, InbandScanner } from "./dialect-types.js";
import { recordInbandCallNotes } from "./inband-call-notes.js";
import { maskQuotedMarkup } from "./quoted-markup.js";

/** A call block the model wrote that did not parse (see `malformedCall`). */
export interface MalformedInbandCall {
  name?: string;
  rawArguments?: string;
  unterminated: boolean;
  raw: string;
  defect?: InbandDefect;
}

export interface InbandExtraction {
  calls: ProviderToolCall[];
  /** Attempted calls that did not parse — removed from `cleaned` like calls. */
  malformed: MalformedInbandCall[];
  /** The text with every recognized block removed. */
  cleaned: string;
}

let counter = 0;

function nextCallId(): string {
  counter = (counter + 1) % 1_000_000;
  return `call_inband_${Date.now().toString(36)}_${counter.toString(36)}`;
}

function runScanner(scanner: InbandScanner, source: string): InbandExtraction {
  const { text, restore, restoreCall } = maskQuotedMarkup(source);
  const calls: ProviderToolCall[] = [];
  const malformed: MalformedInbandCall[] = [];
  const textParts: string[] = [];
  let offset = 0;
  for (const event of [...scanner.feed(text), ...scanner.flush()]) {
    if (event.type === "text") {
      offset += event.text.length;
      textParts.push(event.text);
      continue;
    }
    // A call of a multi-call block carries only its own span, so the block's
    // delimiters between calls are not counted in `offset`: locate the span.
    const found = text.indexOf(event.raw, offset);
    const start = found === -1 ? offset : found;
    offset = start + event.raw.length;
    if (event.type === "malformedCall") {
      const { defect } = event;
      malformed.push({
        ...(event.name ? { name: restore(event.name) } : {}),
        ...(event.rawArguments !== undefined ? { rawArguments: restore(event.rawArguments) } : {}),
        unterminated: event.unterminated,
        raw: restore(event.raw),
        ...(defect
          ? {
              defect: {
                ...defect,
                parameter: restore(defect.parameter),
                ...(defect.raw !== undefined ? { raw: restore(defect.raw) } : {})
              }
            }
          : {})
      });
      continue;
    }
    const id = nextCallId();
    if (event.normalizations) recordInbandCallNotes(id, event.normalizations);
    calls.push(
      restoreCall({
        id,
        type: "function",
        function: { name: event.name, arguments: JSON.stringify(event.arguments) }
      })
    );
  }
  return { calls, malformed, cleaned: restore(textParts.join("").trim()) };
}

/** Parse `text` with one dialect's scanner. */
export function extractInbandCalls(
  text: string,
  dialect: Dialect,
  tools: readonly InbandTool[]
): InbandExtraction {
  if (!text) return { calls: [], malformed: [], cleaned: "" };
  return runScanner(getDialectDefinition(dialect).createScanner(tools), text);
}

/**
 * Every delimited call block a model may write as text, across all dialects
 * (`<tool_call>` is Hermes, GLM and Qwen-Coder XML; `<invoke ` is XML). The
 * leaked-call scanner below and the live prose view (`call-block-prose.ts`)
 * both read this one list.
 */
export const CALL_BLOCK_DELIMITERS = [
  { open: "<tool_call>", close: "</tool_call>" },
  { open: "<functioncall>", close: "</functioncall>" },
  { open: "<invoke ", close: "</invoke>" }
] as const;

const [TOOL_CALL_BLOCK, FUNCTIONCALL_BLOCK, INVOKE_BLOCK] = CALL_BLOCK_DELIMITERS;

/**
 * Parse `text` with every dialect's block shape at once.
 *
 * `<tool_call>` is shared by the Hermes and GLM shapes, so that spec tries the
 * JSON body first and falls back to the arg-key form — a body is unambiguously
 * one or the other. `<functioncall>` is an alias some local templates emit for
 * the Hermes payload.
 */
export function extractLeakedInbandCalls(
  text: string,
  tools: readonly InbandTool[]
): InbandExtraction {
  if (!text) return { calls: [], malformed: [], cleaned: "" };
  const specs: BlockScannerSpec[] = [
    {
      ...TOOL_CALL_BLOCK,
      // Qwen-Coder XML falls back to the Hermes JSON body itself.
      parse: (body, defects) =>
        parseQwenXmlBlock(body, tools, defects) ?? parseGlmBlock(body, tools, defects),
      isComplete: isCompleteQwenXmlBody,
      salvage: (body) => {
        const salvaged = salvageQwenXmlBlock(body);
        return salvaged.name || salvaged.rawArguments !== undefined
          ? salvaged
          : salvageGlmBlock(body);
      }
    },
    {
      ...FUNCTIONCALL_BLOCK,
      parse: (body) => parseHermesBlock(body),
      isComplete: (body) => parseHermesBlock(body) !== null,
      salvage: salvageHermesBlock
    },
    {
      ...INVOKE_BLOCK,
      parse: (body, defects) => parseXmlBlock(body, tools, defects),
      salvage: salvageXmlBlock
    }
  ];
  return runScanner(createBlockScanner(specs), text);
}
