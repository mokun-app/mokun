/**
 * Rendering half of the dialect plane: catalog into the prompt, and the
 * conversation history re-encoded into the same syntax.
 *
 * The history rewrite is not cosmetic. A model that sees its own prior calls as
 * native `tool_calls` objects while being asked to emit `<tool_call>` text is
 * being shown two contradictory formats, and small models copy whichever they
 * saw last. In dialect mode the transcript must speak one language.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import type { Dialect, InbandTool } from "../dialect/dialect-types.js";
import { renderParameterShape } from "../dialect/wire-spec-shapes.js";
import { canonicalizeSchemaText } from "../../tools/wire-tool-specs.js";
import { getDialectDefinition } from "../dialect/dialect-registry.js";

export function toInbandTools(specs: readonly ProviderToolDefinition[]): InbandTool[] {
  return specs.map((spec) => ({
    name: spec.function.name,
    ...(spec.function.description ? { description: spec.function.description } : {}),
    ...(spec.function.parameters ? { parameters: spec.function.parameters } : {})
  }));
}

/** One line that makes the shape notation self-explanatory to the model. */
const PARAMETER_NOTATION =
  "Parameters are shapes: `name?` is optional, `a|b` is a choice, `[T]` a list, `/*…*/` a note, `<same as path>` repeats an earlier shape of that tool.";

/**
 * The tool catalog plus the dialect's call syntax, as one system-prompt block.
 * It leads the first system message, so it gets the native wire's ASCII
 * canonicalization.
 */
export function renderInbandToolPrompt(tools: readonly InbandTool[], dialect: Dialect): string {
  const definition = getDialectDefinition(dialect);
  const entries = tools.map((tool) => {
    const lines = [`### ${tool.name}`];
    if (tool.description) lines.push(tool.description);
    if (tool.parameters) lines.push(`Parameters: ${renderParameterShape(tool.parameters)}`);
    return lines.join("\n");
  });
  const catalog = [
    "# Tools",
    "",
    definition.syntaxPrompt,
    "",
    "## Available tools",
    "",
    PARAMETER_NOTATION,
    "",
    entries.join("\n\n")
  ].join("\n");
  return canonicalizeSchemaText(catalog);
}

/**
 * Rewrite a provider history so every tool call and tool result is expressed in
 * `dialect`.
 *
 * Assistant `tool_calls` become rendered text on the assistant message; `tool`
 * messages become user messages carrying the rendered result. Consecutive
 * results merge into one message so a parallel batch reads as one block, the
 * way the model produced it.
 */
export function encodeInbandToolHistory(
  messages: readonly ProviderMessage[],
  dialect: Dialect,
  tools: readonly InbandTool[]
): ProviderMessage[] {
  const definition = getDialectDefinition(dialect);
  const nameById = new Map<string, string>();
  const out: ProviderMessage[] = [];
  let pendingResults: string[] = [];

  const flushResults = (): void => {
    if (pendingResults.length === 0) return;
    out.push({ role: "user", content: pendingResults.join("\n") });
    pendingResults = [];
  };

  for (const message of messages) {
    if (message.role === "tool") {
      const name =
        (message.tool_call_id && nameById.get(message.tool_call_id)) ?? message.name ?? "tool";
      const text = messageContentText(message.content);
      // The wire has no error flag on tool messages; mokun marks failures in the
      // rendered envelope, so detect the marker the airlock writes.
      const isError = /^\s*(?:\[error\]|error:)/i.test(text);
      pendingResults.push(definition.renderToolResult(name, text, isError));
      continue;
    }
    flushResults();
    if (message.role === "assistant" && message.tool_calls?.length) {
      for (const call of message.tool_calls) {
        nameById.set(call.id, call.function.name);
      }
      const rendered = message.tool_calls
        .map((call) =>
          definition.renderToolCall(
            call.function.name,
            parseNormalizedToolArguments(call.function.arguments),
            tools
          )
        )
        .join("\n");
      const prose = messageContentText(message.content);
      const { tool_calls: _dropped, ...rest } = message;
      out.push({ ...rest, content: prose ? `${prose}\n${rendered}` : rendered });
      continue;
    }
    out.push(message);
  }
  flushResults();
  return out;
}

/** Separator between the catalog and the system prompt — the native template's own. */
const CATALOG_SYSTEM_SEPARATOR = "\n\n";

/**
 * Seat the dialect catalog and re-encode native tool history into one
 * dialect-speaking request view. The only placement of the catalog.
 *
 * In the text transport the catalog IS the tool block, so it sits where the
 * template puts native tools: first, ahead of the chat's system prompt, inside
 * the same system turn. Qwen templates render `<|im_start|>system\n# Tools…`
 * then `\n\n` + the system prompt; leading the first system message with the
 * catalog reproduces that order. The system prompt ends with per-chat content
 * (workspace / chat storage), so a catalog placed after it left new chats only
 * the prompt's ~2k-token constant head in common — below a recurrent server's
 * checkpoint grid, so every new chat on the text transport prefilled cold
 * (Splash: `cached 0` of ~22k tokens; natively 27,776 of 27,933).
 * Merging instead of adding a message keeps the native request's shape, so
 * templates that read only `messages[0..1]` as system (Unsloth Qwen3.6 drops
 * any later one) or raise on a second system row behave as they do natively.
 *
 * Compaction / payload-relief rebuilds from `buildRequestMessages` (native
 * history). Call this after every rebuild so the model never sees the catalog
 * instruction over native `tool_calls`/`tool` messages. Idempotent: a view
 * that already leads with this catalog is only re-encoded.
 */
export function applyInbandDialectToRequest(
  messages: readonly ProviderMessage[],
  dialect: Dialect,
  tools: readonly InbandTool[]
): ProviderMessage[] {
  if (tools.length === 0) return [...messages];
  const catalog = renderInbandToolPrompt(tools, dialect);
  const [first, ...rest] = messages;
  let withCatalog: ProviderMessage[];
  if (first?.role !== "system") {
    withCatalog = [{ role: "system", content: catalog }, ...messages];
  } else {
    // System turns are text-only in every chat template (images raise), so
    // flattening a parts array loses nothing.
    const systemText = messageContentText(first.content);
    withCatalog = systemText.startsWith(catalog)
      ? [...messages]
      : [
          {
            ...first,
            content: systemText ? `${catalog}${CATALOG_SYSTEM_SEPARATOR}${systemText}` : catalog
          },
          ...rest
        ];
  }
  return encodeInbandToolHistory(withCatalog, dialect, tools);
}
