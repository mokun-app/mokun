import type {
  ProviderToolCall,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { parseToolArgumentsJson } from "../../tools/tool-arg-normalize.js";
import { renderHarnessAnswer } from "../airlock/outcome-renderer.js";

/**
 * Synthetic completion tool used in forced tool mode (small-model profiles).
 * Small models are unreliable at choosing between plain text and a tool call;
 * keeping them permanently in tool-calling mode (`tool_choice: "required"`)
 * and giving them an explicit "I'm done" tool removes that ambiguity. The
 * orchestrator converts a `final_answer` call back into a normal final text
 * response — the tool never executes anything.
 */
export const FINAL_ANSWER_TOOL_NAME = "final_answer";
export const FINAL_ANSWER_TOOL_SPEC: ProviderToolDefinition = {
  type: "function",
  function: {
    name: FINAL_ANSWER_TOOL_NAME,
    description:
      "Deliver your final response to the user and end this task. Call this when the work is complete and verified, or when your reply is a plain text answer rather than another tool action. Do not call this together with other tools.",
    parameters: {
      type: "object",
      properties: {
        answer: {
          type: "string",
          description: "The complete final response for the user, in Markdown."
        }
      },
      required: ["answer"]
    }
  }
};

/**
 * Structured tool mode (grammar-constrained decoding).
 * The orchestrator can stop sending native `tools` and instead constrain the
 * entire response to this envelope via `response_format: json_schema` —
 * llama.cpp / LM Studio enforce the schema with a grammar during generation,
 * making malformed tool JSON structurally impossible. Used both reactively
 * (after native tool JSON fails repeatedly) and proactively for model profiles
 * that prefer it (`preferStructuredToolCalls`).
 *
 * The envelope carries a `reasoning` field (so the model still plans under the
 * grammar instead of losing its thinking channel) and a `tool_calls` array (so
 * batched/parallel calls survive). The legacy single `tool`/`arguments` shape
 * is still parsed for backward compatibility.
 */
export const STRUCTURED_TOOL_ENVELOPE_RESPONSE_FORMAT: Record<string, unknown> = {
  type: "json_schema",
  json_schema: {
    name: "mokun_tool_envelope",
    schema: {
      type: "object",
      properties: {
        reasoning: {
          type: ["string", "null"],
          description:
            "Brief plan or reasoning before acting. Keep it short — this is your thinking for the turn."
        },
        tool_calls: {
          type: ["array", "null"],
          description:
            "Tools to call this turn. Include several entries for independent parallel work (batched reads, multiple spawns). Null or empty when the task is finished.",
          items: {
            type: "object",
            properties: {
              tool: { type: "string", description: "Tool name." },
              arguments: {
                type: "object",
                description: "Arguments for the tool as a JSON object."
              }
            },
            required: ["tool"]
          }
        },
        final_message: {
          type: ["string", "null"],
          description: "The final user-facing answer (Markdown) when there are no tool_calls."
        }
      },
      required: [],
      additionalProperties: false
    }
  }
};

interface StructuredEnvelopeCall {
  tool?: unknown;
  name?: unknown;
  arguments?: unknown;
}

/**
 * Parameter notes for the catalog: `path → description` for every described
 * property (nested `properties` / array `items` as dotted paths). The schema
 * itself stays on the wire.
 */
function parameterNotes(schema: unknown, prefix = "", depth = 0): Record<string, string> {
  const notes: Record<string, string> = {};
  if (!schema || typeof schema !== "object" || depth > 3) return notes;
  const record = schema as { properties?: Record<string, unknown>; items?: unknown };
  for (const [name, child] of Object.entries(record.properties ?? {})) {
    const path = prefix ? `${prefix}.${name}` : name;
    const description = (child as { description?: unknown } | null)?.description;
    if (typeof description === "string" && description.trim()) notes[path] = description;
    Object.assign(notes, parameterNotes(child, path, depth + 1));
    const items = (child as { items?: unknown } | null)?.items;
    if (items) Object.assign(notes, parameterNotes(items, `${path}[]`, depth + 1));
  }
  return notes;
}

/**
 * Usage catalog: names, descriptions and parameter notes — never the
 * parameter schemas, which ship on the wire. A full-schema catalog doubled
 * tens of kB of prefix.
 */
function structuredToolCatalog(toolSpecs: readonly ProviderToolDefinition[]): string {
  return JSON.stringify(
    toolSpecs.map((spec) => {
      const notes = parameterNotes(spec.function.parameters);
      return {
        name: spec.function.name,
        ...(spec.function.description ? { description: spec.function.description } : {}),
        ...(Object.keys(notes).length > 0 ? { args: notes } : {})
      };
    })
  );
}

/**
 * How much of the tool block the notice repeats. The orchestrator's request
 * keeps the run's tool block (wire `tools` or the in-band catalog) in the
 * prompt head, so there the notice names the tools and nothing more. A
 * sub-agent sends no tool block under structured output: its notice carries
 * the usage catalog.
 */
export type StructuredToolNoticeDetail = "names" | "catalog";

function structuredToolListing(
  toolSpecs: readonly ProviderToolDefinition[],
  detail: StructuredToolNoticeDetail
): string {
  return detail === "catalog"
    ? `Available tools (name, description, argument notes): ${structuredToolCatalog(toolSpecs)}`
    : `Available tools (definitions are in the tool block): ${toolSpecs.map((spec) => spec.function.name).join(", ")}`;
}

/**
 * System message that teaches the model the envelope contract when structured
 * tool mode is active. Argument schemas are the tool definitions, never
 * repeated here.
 */
export function buildStructuredToolModeInstruction(
  toolSpecs: ProviderToolDefinition[],
  reason: "reactive" | "proactive",
  detail: StructuredToolNoticeDetail = "names"
): string {
  const preamble =
    reason === "reactive"
      ? "Your native tool-call JSON failed repeatedly, so structured output mode is now active. "
      : "Structured output mode is active for reliable tool calls on this model. ";
  return (
    `[STRUCTURED TOOL MODE] ${preamble}` +
    "Respond ONLY with a single JSON object — no prose, no code fences. Shape: " +
    '{"reasoning": "<brief plan>", "tool_calls": [{"tool": "<name>", "arguments": { ... }}], "final_message": null}. ' +
    "Put one or more tools in `tool_calls` (several entries to run independent work in parallel). " +
    'When the task is complete, return {"reasoning": "<why done>", "tool_calls": null, "final_message": "<final answer in Markdown>"}. ' +
    "Argument names and types follow the tool definitions. " +
    structuredToolListing(toolSpecs, detail)
  );
}

/** Append-only delta when tools join the offered set mid-run (MCP): only the new tool names. */
export function buildStructuredToolCatalogDelta(addedToolSpecs: ProviderToolDefinition[]): string {
  return (
    "[STRUCTURED TOOL MODE] More tools are now available (same envelope). " +
    structuredToolListing(addedToolSpecs, "names")
  );
}

export interface StructuredToolEnvelope {
  reasoning?: string | null;
  tool_calls?: StructuredEnvelopeCall[] | null;
  /** Legacy single-call shape. */
  tool?: string | null;
  arguments?: Record<string, unknown> | null;
  final_message?: string | null;
}

/** Parse a structured tool envelope from model output (tolerates code fences / leading prose). */
export function tryParseStructuredToolEnvelope(text: string): StructuredToolEnvelope | undefined {
  let candidate = text.trim();
  if (!candidate) return undefined;
  candidate = candidate.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const envelope = parsed as StructuredToolEnvelope;
    const hasToolCalls = Array.isArray(envelope.tool_calls);
    const hasLegacyTool = "tool" in envelope;
    const hasFinalMessage = typeof envelope.final_message === "string";
    if (!hasToolCalls && !hasLegacyTool && !hasFinalMessage) return undefined;
    if (hasLegacyTool && envelope.tool !== null && typeof envelope.tool !== "string") {
      return undefined;
    }
    return envelope;
  } catch (error) {
    noteSuppressedError("structured-tool-mode.tryParseStructuredToolEnvelope", error, "probe");
    return undefined;
  }
}

export interface ResolvedModelToolCalls {
  toolCalls: ProviderToolCall[];
  structuredFinalMessage?: string;
  /** Reasoning carried inside the grammar envelope (preserves thinking). */
  structuredReasoning?: string;
  finalAnswerFromTool?: string;
  /** When final_answer was dropped because other tools ran. */
  finalAnswerIgnoredNote?: string;
}

/** Parse grammar-constrained structured output into synthetic tool calls or a final message. */
/**
 * Arguments out of a structured envelope, tolerating the stringified form.
 *
 * Local models routinely JSON-stringify object/array arguments, and handlers
 * must accept both forms. A string that failed `typeof === "object"` and was
 * replaced by `{}` would reach the tool with NO arguments at all. Handler-level
 * `coerceObject` cannot rescue that — the payload is already gone by then, and
 * the tool sees a well-formed empty call rather than an error it could report.
 *
 * It matters here more than anywhere: the grammar-constrained envelope is the
 * transport for the A3B MoE family, i.e. exactly the models that produce this
 * shape.
 */
function coerceEnvelopeArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch (error) {
      // Not JSON — fall through to the empty object, same as before.
      noteSuppressedError("structured-tool-mode.coerceEnvelopeArguments", error, "probe");
    }
  }
  return {};
}

export function resolveStructuredToolEnvelope(
  rawContent: string,
  turnCount: number
): Pick<ResolvedModelToolCalls, "toolCalls" | "structuredFinalMessage" | "structuredReasoning"> {
  const envelope = tryParseStructuredToolEnvelope(rawContent);
  if (!envelope) return { toolCalls: [] };

  const reasoning =
    typeof envelope.reasoning === "string" && envelope.reasoning.trim().length > 0
      ? envelope.reasoning.trim()
      : undefined;
  const withReasoning = <T extends object>(value: T): T =>
    reasoning ? { ...value, structuredReasoning: reasoning } : value;

  const calls: ProviderToolCall[] = [];
  if (Array.isArray(envelope.tool_calls)) {
    envelope.tool_calls.forEach((entry, index) => {
      const name =
        typeof entry?.tool === "string" && entry.tool.length > 0
          ? entry.tool
          : typeof entry?.name === "string" && entry.name.length > 0
            ? entry.name
            : "";
      if (!name) return;
      const args = coerceEnvelopeArguments(entry?.arguments);
      calls.push({
        id: `structured_${turnCount}_${index}`,
        type: "function",
        function: { name, arguments: JSON.stringify(args) }
      });
    });
  }
  // Legacy single-call shape.
  if (calls.length === 0 && typeof envelope.tool === "string" && envelope.tool.length > 0) {
    calls.push({
      id: `structured_${turnCount}_0`,
      type: "function",
      function: {
        name: envelope.tool,
        arguments: JSON.stringify(coerceEnvelopeArguments(envelope.arguments))
      }
    });
  }

  if (calls.length > 0) {
    return withReasoning({ toolCalls: calls });
  }
  if (typeof envelope.final_message === "string" && envelope.final_message.trim().length > 0) {
    return withReasoning({ toolCalls: [], structuredFinalMessage: envelope.final_message });
  }
  return withReasoning({ toolCalls: [] });
}

/**
 * Forced tool mode: convert a solo `final_answer` call back into plain text.
 * The synthetic tool exists only so small models never have to choose between
 * text output and tool calling.
 */
export function resolveForcedFinalAnswerTool(
  toolCalls: ProviderToolCall[]
): Pick<ResolvedModelToolCalls, "toolCalls" | "finalAnswerFromTool" | "finalAnswerIgnoredNote"> {
  if (!toolCalls.some((tc) => tc.function.name === FINAL_ANSWER_TOOL_NAME)) {
    return { toolCalls };
  }
  const finalCall = toolCalls.find((tc) => tc.function.name === FINAL_ANSWER_TOOL_NAME)!;
  const otherCalls = toolCalls.filter((tc) => tc.function.name !== FINAL_ANSWER_TOOL_NAME);
  const extractAnswer = (): string => {
    try {
      const parsed: unknown = parseToolArgumentsJson(finalCall.function.arguments);
      if (
        parsed !== null &&
        typeof parsed === "object" &&
        "answer" in parsed &&
        typeof parsed.answer === "string"
      ) {
        return parsed.answer;
      }
      if (typeof parsed === "string") return parsed;
    } catch {
      return (finalCall.function.arguments ?? "").trim();
    }
    return (finalCall.function.arguments ?? "").trim();
  };
  if (otherCalls.length > 0) {
    const answer = extractAnswer().trim();
    return {
      toolCalls: otherCalls,
      ...(answer.length > 0
        ? {
            finalAnswerIgnoredNote: renderHarnessAnswer({
              status: "not_run",
              code: "final_answer_ignored",
              fields: { other_tools: otherCalls.length },
              body: "Other tools ran in this turn; re-issue final_answer alone when done."
            })
          }
        : {})
    };
  }
  const answer = extractAnswer();
  return {
    toolCalls: [],
    ...(answer.trim().length > 0 ? { finalAnswerFromTool: answer } : {})
  };
}
