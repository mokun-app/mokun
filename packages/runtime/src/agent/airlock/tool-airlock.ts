import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type {
  NormalizationAggressiveness,
  ResultRendering
} from "../../models/model-runtime-profile.js";
import type { InterventionEvidence } from "../policy/types.js";
import { applyDeclaredArgumentRules } from "./declared-argument-rules.js";
import { adaptLegacyToolOutcome, notExecutedOutcome } from "./compatibility-shim.js";
import { appendModelAttachments, splitDualChannelTrailer } from "./dual-channel.js";
import { deriveDefaultDualChannel } from "./default-dual-channel.js";
import {
  normalizeIntentPreservingToolArguments,
  normalizeSemanticToolArguments
} from "./semantic-normalizer.js";
import { renderModelContent } from "./outcome-renderer.js";
import {
  capErrorLines,
  undeclaredArgumentKeys,
  validateToolArguments
} from "./schema-validator.js";
import { attributeRepairedContainerErrors } from "./string-container.js";
import type {
  AirlockExecutionResult,
  AirlockInputReport,
  AirlockMode,
  ToolOutcome
} from "./types.js";
import { leakedCallMarkupArguments, leakedCallMarkupAt } from "./leaked-call-markup.js";
import { truncatedQuoteArguments } from "./truncated-quote.js";
import {
  foreclosedTargetNotes,
  foreclosedTargets,
  normalizeWireArguments,
  unrecoveredMangledArguments
} from "./wire-normalizer.js";
import {
  formatTargetKeys,
  toolCompanionKeys,
  toolTargetKeys
} from "../../tools/tool-arg-targets.js";
import { inbandCallNotes } from "../dialect/inband-call-notes.js";
import { resolveToolAirlockMode } from "./converted-tools.js";

export interface PreparedAirlockCall {
  toolCall: ProviderToolCall;
  args: Record<string, unknown>;
  requestedArgs: Record<string, unknown>;
  input: AirlockInputReport;
  semanticNormalizations: string[];
  /** Top-level keys the tool's schema does not declare (they reach the handler, which may ignore them). */
  undeclaredArguments?: string[];
  rejectedOutcome?: ToolOutcome;
}

export interface AirlockPrepareOptions {
  /** How aggressively to apply lossy semantic normalization. */
  normalization?: NormalizationAggressiveness;
  /**
   * The call came over a native tool channel whose server compiles the schema
   * into a grammar that writes keys in declared order. Only there is a missing
   * target next to a later-declared key the grammar's doing, not the model's.
   */
  orderEnforcingGrammar?: boolean;
}

export function prepareToolCallThroughAirlock(
  toolCall: ProviderToolCall,
  schema: Record<string, unknown> | undefined,
  mode: AirlockMode,
  options?: AirlockPrepareOptions
): PreparedAirlockCall {
  const normalization = options?.normalization ?? "standard";
  const input: AirlockInputReport = {
    rawArguments: toolCall.function.arguments,
    validationErrors: [],
    normalizations: []
  };
  const wire = normalizeWireArguments(toolCall.function.arguments, schema);
  if (!wire)
    return reject(
      toolCall,
      input,
      AIRLOCK_REJECTION.invalidJson,
      "Tool arguments must be a JSON object.",
      mode
    );
  const wireArgs = wire.value;
  const initialValidation = validateToolArguments(schema, wireArgs);
  // Strict: skip *lossy* semantic rules so the model sees real validation
  // errors — but always apply intent-preserving rules (e.g. inferred_regex
  // for `|` queries). Aggressive/standard: full named semantic set.
  const semantic =
    normalization === "strict"
      ? normalizeIntentPreservingToolArguments(toolCall.function.name, wireArgs)
      : normalizeSemanticToolArguments(toolCall.function.name, wireArgs);
  const declared = applyDeclaredArgumentRules(toolCall.function.name, semantic.value, schema);
  semantic.normalizations.push(...declared);
  const finalValidation = validateToolArguments(schema, semantic.value);
  input.canonicalArguments = JSON.stringify(semantic.value);
  // An in-band call arrives as clean JSON; the dialect's own repairs ride along by call id.
  input.normalizations = [
    ...inbandCallNotes(toolCall.id),
    ...wire.normalizations,
    ...(options?.orderEnforcingGrammar
      ? foreclosedTargetNotes(
          wireArgs,
          schema,
          toolTargetKeys(toolCall.function.name),
          toolCompanionKeys(toolCall.function.name)
        )
      : []),
    ...semantic.normalizations
  ];
  input.validationErrors = finalValidation.errors;
  // Text a straight quote cut off never runs: the call would write half a sentence.
  const cut = truncatedQuoteArguments(input.normalizations);
  if (mode === "enforce" && cut.length > 0) {
    const tail = asScalarString(valueAt(wireArgs, cut[0]!)).slice(-40);
    return reject(
      toolCall,
      input,
      AIRLOCK_REJECTION.truncatedQuote,
      `${cut.map((name) => `\`${name}\``).join(", ")} ${cut.length === 1 ? "ends" : "end"} right after an opening quotation mark ("…${tail}"): a straight " inside the text ended the string there, so the rest of the text never arrived. Nothing was run. Re-send the call with the full text and close quotations with their own mark („…“ “…” »…«) or write \\" for a straight quote.`,
      mode
    );
  }
  // A call block's own delimiters at the end of a value would be written as content.
  const leaked = leakedCallMarkupArguments(input.normalizations);
  if (mode === "enforce" && leaked.length > 0) {
    const name = leaked[0]!;
    const leak = leakedCallMarkupAt(asScalarString(valueAt(wireArgs, name)));
    return reject(
      toolCall,
      input,
      AIRLOCK_REJECTION.leakedCallMarkup,
      `\`${name}\` ends in tool-call markup (\`${leak?.token ?? ""}\` at character ${leak?.index ?? 0}): the call block was closed inside the value, so the rest of the call was read as text. Nothing was run. Re-send the call with the complete value and without call delimiters in it.`,
      mode
    );
  }
  if (mode === "enforce" && !finalValidation.valid && !finalValidation.unsupported) {
    return reject(
      toolCall,
      input,
      AIRLOCK_REJECTION.schemaValidation,
      `Invalid arguments — fix them and retry this tool (do not invent unrelated params): ${capErrorLines(
        attributeRepairedContainerErrors(
          finalValidation.errors,
          wire.normalizations,
          toolCall.function.arguments
        )
      )
        .map((error) => `${error.path} ${error.message}`)
        .join("; ")}`,
      mode
    );
  }
  // Observe mode records the canonical candidate but preserves byte-for-byte
  // legacy execution. Enforce mode executes only the validated canonical form.
  const executedArguments =
    mode === "enforce" ? input.canonicalArguments : toolCall.function.arguments;
  const undeclared = undeclaredArgumentKeys(schema, semantic.value);
  return {
    toolCall: { ...toolCall, function: { ...toolCall.function, arguments: executedArguments } },
    args: mode === "enforce" ? semantic.value : wireArgs,
    requestedArgs: wireArgs,
    input: {
      ...input,
      validationErrors: initialValidation.valid ? finalValidation.errors : initialValidation.errors
    },
    semanticNormalizations: semantic.normalizations,
    ...(undeclared.length > 0 ? { undeclaredArguments: undeclared } : {})
  };
}

function undeclaredArgumentNotice(prepared: PreparedAirlockCall): string[] {
  const keys = prepared.undeclaredArguments ?? [];
  if (keys.length === 0) return [];
  const names = keys.map((key) => `\`${key}\``).join(", ");
  const one = keys.length === 1;
  return [
    `[${names} ${one ? "is not a declared parameter" : "are not declared parameters"} of \`${prepared.toolCall.function.name}\`: the tool may have ignored ${one ? "it" : "them"}. Use only its declared parameters.]`
  ];
}

export interface AirlockFinalizeOptions {
  /** How verbose the model-facing outcome rendering is (per ModelRuntimeProfile). */
  rendering: ResultRendering;
  /**
   * Only enforce mode changes what the model reads; observe mode must stay
   * byte-identical to the unwrapped output, so observing carries no behavior risk.
   */
  deliverToModel: boolean;
  /** The harness answered this call without running it (denied, refused, superseded, cancelled). */
  notExecuted?: boolean;
}

export function finalizeToolCallThroughAirlock(
  prepared: PreparedAirlockCall,
  rawContent: string,
  options?: AirlockFinalizeOptions
): AirlockExecutionResult {
  const { body, channel: attached } = splitDualChannelTrailer(rawContent);
  const channel = deriveDefaultDualChannel({
    toolName: prepared.toolCall.function.name,
    body,
    args: prepared.args,
    existing: attached
  });
  const outcome =
    prepared.rejectedOutcome ??
    (options?.notExecuted
      ? notExecutedOutcome(body)
      : adaptLegacyToolOutcome(
          prepared.toolCall.function.name,
          prepared.requestedArgs,
          body,
          prepared.semanticNormalizations
        ));
  const bodyForModel = appendModelAttachments(body, channel.modelAttachments);
  const rendered = options?.deliverToModel
    ? renderModelContent(bodyForModel, outcome, prepared.input, options.rendering)
    : bodyForModel;
  // The model cannot see its own corrupted call: it sent `code`, the handler got
  // `"code] ": []` and answered as if no program was given.
  const lost = unrecoveredMangledArguments(prepared.input.normalizations);
  const transportNotices = [
    ...(lost.length > 0
      ? [
          `[arguments ${lost.map((name) => `\`${name}\``).join(", ")} arrived corrupted (the key was mangled in transport) and were NOT used — re-send this call with ${lost.length === 1 ? "that argument" : "those arguments"} as ${lost.length === 1 ? "its own key" : "their own keys"}.]`
        ]
      : []),
    // It wrote `path` in its reasoning and sees "requires path": without the
    // cause it re-sends the same call.
    ...foreclosedTargets(prepared.input.normalizations).map(
      ({ targets, after }) =>
        `[${formatTargetKeys(targets)} never arrived: this endpoint writes tool arguments in their declared order, and \`${after}\`, declared after ${targets.length === 1 ? "it" : "them"}, was written first — no earlier key could follow. Re-send the call with ${formatTargetKeys(targets)} written before \`${after}\`.]`
    ),
    // It sent `startup_wait_ms` to a tool without that parameter and read the
    // result as if the wait had happened.
    ...undeclaredArgumentNotice(prepared)
  ];
  const modelContent =
    options?.deliverToModel && transportNotices.length > 0
      ? `${rendered}\n\n${transportNotices.join("\n")}`
      : rendered;
  return {
    // Keep trailer-stripped body as the authoritative post-effect / GUI parse
    // surface; the trailer is harness chrome only.
    rawContent: body,
    modelContent,
    outcome,
    input: prepared.input,
    ...(channel.displaySummary ? { displaySummary: channel.displaySummary } : {}),
    ...(channel.displaySummary && channel.displayPhrase
      ? { displayPhrase: channel.displayPhrase }
      : {}),
    ...(channel.displayActions?.length ? { displayActions: channel.displayActions } : {}),
    ...(channel.sources?.length ? { sources: channel.sources } : {}),
    ...(channel.mcpApp ? { mcpApp: channel.mcpApp } : {}),
    ...(channel.detail ? { detail: channel.detail } : {}),
    ...(channel.modelAttachments?.length ? { modelAttachments: channel.modelAttachments } : {}),
    ...(channel.structuredEvidence?.failingTests?.length
      ? { structuredEvidence: channel.structuredEvidence }
      : {})
  };
}

/** The value at an argument path (`ops/0/find`). */
function valueAt(args: Record<string, unknown>, path: string): unknown {
  return path
    .split("/")
    .filter(Boolean)
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined,
      args
    );
}

/** Why the airlock refuses a call before it runs: the `code` of the refusal envelope. */
const AIRLOCK_REJECTION = {
  invalidJson: "invalid_json",
  truncatedQuote: "truncated_quote",
  leakedCallMarkup: "leaked_call_markup",
  schemaValidation: "schema_validation_failed"
} as const;

type AirlockRejectionCode = (typeof AIRLOCK_REJECTION)[keyof typeof AIRLOCK_REJECTION];

/** Why each refusal exists; pinned by intervention-surface.inventory.test.ts. */
export const AIRLOCK_REJECTION_EVIDENCE: Readonly<
  Record<AirlockRejectionCode, InterventionEvidence>
> = {
  invalid_json: {
    kind: "safety",
    note: "Arguments that do not parse would run a different call than the model wrote."
  },
  truncated_quote: {
    kind: "safety",
    note: "A cut-off quoted string would write a silently narrowed value."
  },
  leaked_call_markup: {
    kind: "safety",
    note: "A value that ends in the call's own wire markup would be written as file content."
  },
  schema_validation_failed: {
    kind: "safety",
    note: "A call outside the tool schema must not run with silently dropped fields."
  }
};

function reject(
  toolCall: ProviderToolCall,
  input: AirlockInputReport,
  code: AirlockRejectionCode,
  message: string,
  mode: AirlockMode
): PreparedAirlockCall {
  const outcome: ToolOutcome = { status: "error", error: { code, message, retryable: true } };
  return {
    toolCall,
    args: {},
    requestedArgs: {},
    input: { ...input, validationErrors: [{ path: "/", message }] },
    semanticNormalizations: [],
    ...(mode === "enforce" ? { rejectedOutcome: outcome } : {})
  };
}

/** The airlock settings of one tool-call executor: the parent loop and every sub-agent run. */
export interface AirlockExecutionOptions {
  mode: AirlockMode;
  /** Model-facing outcome verbosity (per ModelRuntimeProfile). */
  resultRendering?: ResultRendering;
  /** Lossy semantic normalization aggressiveness (per ModelRuntimeProfile). */
  normalization?: NormalizationAggressiveness;
  /** Native calls whose server grammar writes keys in declared order (airlock order evidence). */
  orderEnforcingGrammar?: boolean;
}

export function resolveAirlockOptions(
  airlock: AirlockMode | AirlockExecutionOptions
): Required<AirlockExecutionOptions> {
  if (typeof airlock === "string") {
    return {
      mode: airlock,
      resultRendering: "full",
      normalization: "standard",
      orderEnforcingGrammar: false
    };
  }
  return {
    mode: airlock.mode,
    resultRendering: airlock.resultRendering ?? "full",
    normalization: airlock.normalization ?? "standard",
    orderEnforcingGrammar: airlock.orderEnforcingGrammar ?? false
  };
}

export interface AirlockCallPlan {
  /** Undefined when the airlock is off for this tool: the call runs as the model sent it. */
  prepared?: PreparedAirlockCall;
  finalizeOptions: AirlockFinalizeOptions;
}

/**
 * Prepare one call for execution: the per-tool mode (converted tools and
 * bridged MCP are demoted to observe), the prepare step against the schema the
 * model was shown, and the matching finalize options.
 */
export function planToolCallAirlock(
  toolCall: ProviderToolCall,
  schema: Record<string, unknown> | undefined,
  airlock: AirlockMode | AirlockExecutionOptions
): AirlockCallPlan {
  const { mode, resultRendering, normalization, orderEnforcingGrammar } =
    resolveAirlockOptions(airlock);
  const effectiveMode = resolveToolAirlockMode(toolCall.function.name, mode);
  const finalizeOptions: AirlockFinalizeOptions = {
    rendering: resultRendering,
    deliverToModel: effectiveMode === "enforce"
  };
  return {
    ...(effectiveMode === "off"
      ? {}
      : {
          prepared: prepareToolCallThroughAirlock(toolCall, schema, effectiveMode, {
            normalization,
            orderEnforcingGrammar
          })
        }),
    finalizeOptions
  };
}

/** The airlock refused the call before it ran: the tool-result body and the model-facing answer. */
export function refuseThroughAirlock(
  prepared: PreparedAirlockCall,
  error: { message: string; code: string },
  finalizeOptions: AirlockFinalizeOptions
): { output: string; result: AirlockExecutionResult } {
  const output = JSON.stringify({ success: false, error: error.message, code: error.code });
  return { output, result: finalizeToolCallThroughAirlock(prepared, output, finalizeOptions) };
}
