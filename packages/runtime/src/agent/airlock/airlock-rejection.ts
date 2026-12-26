/**
 * Why the airlock refuses a call before it runs, and the refusal it answers with.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type { InterventionEvidence } from "../policy/types.js";
import { leakedCallMarkupArguments, leakedCallMarkupAt } from "./leaked-call-markup.js";
import { capErrorLines, type validateToolArguments } from "./schema-validator.js";
import { attributeRepairedContainerErrors } from "./string-container.js";
import { truncatedQuoteArguments } from "./truncated-quote.js";
import type { AirlockInputReport, AirlockMode, PreparedAirlockCall, ToolOutcome } from "./types.js";
import type { WireNormalizationResult } from "./wire-normalizer.js";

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
export const AIRLOCK_REJECTION = {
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

export function reject(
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

/** The refusal for arguments that must not run, if these are such arguments. */
export function rejectUnrunnableArguments(checked: {
  toolCall: ProviderToolCall;
  input: AirlockInputReport;
  wire: WireNormalizationResult;
  finalValidation: ReturnType<typeof validateToolArguments>;
  mode: AirlockMode;
}): PreparedAirlockCall | undefined {
  const { toolCall, input, wire, finalValidation, mode } = checked;
  const wireArgs = wire.value;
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
  return undefined;
}
