/**
 * Recovery copy for a call of any other tool that the output limit (or a
 * server runaway guard) cut open.
 */

import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";
import { isRecord } from "../../../utils/unknown-record.js";

/**
 * A call of any tool outside {@link WRITE_COMPLETION_TOOLS} that the output
 * limit cut open, or of any tool a server runaway guard cut
 * (`StreamAccumulator.cutToolCall`). It never runs, repaired or not. A cut text write lands its prefix as a first chunk and continues with
 * append (above); a structured call has no such prefix — the repaired arguments
 * of a cut `create_document` would run without their `blocks` and the tool's
 * "needs blocks" error would never say why. So the model is told plainly that
 * the call did not run and, when the offered schema has an append mode, to send
 * the deliverable in parts.
 */
export interface CutToolCallRecoveryInput {
  toolName: string;
  path?: string | undefined;
  /** The offered parameter schema of the cut tool; undefined when not offered. */
  parameters?: unknown;
  /** Output tokens the provider reported for the cut response. */
  outputTokens?: number | undefined;
  /** `max_tokens` sent with the request. */
  outputLimit?: number | undefined;
  /** The server's runaway reason (`serverRunawayReason`) when its guard made the cut. */
  runaway?: string | undefined;
}

export interface CutToolCallRecovery {
  /** Budget subject: the target path when the call named one, else the tool. */
  subject: string;
  mode: RecoveryModeState;
  /** Where the output stopped — the line both steering levels render. */
  evidence: string;
}

/**
 * Below this share of `max_tokens` the server ended the output itself, not the
 * limit — a server that cuts without saying why (Splash's runaway cut reported
 * `length` after 907 of 32,768 tokens before it named the cause).
 * @provenance design
 */
const EARLY_STOP_SHARE = 0.95;

function schemaProperties(parameters: unknown): Record<string, unknown> {
  return isRecord(parameters) && isRecord(parameters.properties) ? parameters.properties : {};
}

/**
 * The server named the cut a runaway: degenerate output, not a full budget.
 * Its own reason is the evidence; the parts route is offered only for content
 * that really is that long.
 */
function runawayCutRecovery(
  input: CutToolCallRecoveryInput,
  tool: string,
  inParts: boolean,
  pathHint: string
): CutToolCallRecovery {
  const path = input.path?.trim() || undefined;
  return {
    subject: path ?? input.toolName,
    evidence: `The cut ${tool} call did not run: the server stopped it (${input.runaway}).`,
    mode: {
      kind: "stream_retry",
      summary:
        `Your ${tool} call did not run: the server stopped it while its arguments were still streaming (${input.runaway}). Nothing changed. ` +
        `Call ${tool} again with complete arguments that do not repeat themselves.` +
        (inParts
          ? ` If the content really is that long, send it in parts: the first part now, then ${tool} with mode "append"${pathHint} for the rest.`
          : ""),
      requiredNextAction: "retry_tool_with_valid_json",
      exitCondition: `${tool} runs with complete arguments`,
      forbiddenPatterns: ["repeating the same text inside an argument"],
      ...(input.parameters !== undefined ? { suggestedTools: [input.toolName] } : {}),
      ...(path ? { subjectPaths: [path] } : {}),
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.cutToolCall
    }
  };
}

function formatTokens(count: number): string {
  return Math.round(count).toLocaleString("en-US");
}

export function buildCutToolCallRecovery(input: CutToolCallRecoveryInput): CutToolCallRecovery {
  const tool = `\`${input.toolName}\``;
  const properties = schemaProperties(input.parameters);
  const mode = properties.mode;
  const inParts = isRecord(mode) && Array.isArray(mode.enum) && mode.enum.includes("append");
  const pathHint = inParts && "path" in properties ? " and the `path` its result returns" : "";
  if (input.runaway !== undefined) return runawayCutRecovery(input, tool, inParts, pathHint);
  const { outputTokens, outputLimit } = input;
  const known =
    typeof outputTokens === "number" && typeof outputLimit === "number" && outputLimit > 0;
  const stoppedEarly = known && outputTokens < outputLimit * EARLY_STOP_SHARE;
  // The fact first: a minimal steering render keeps only the first 160 chars.
  const evidence = `The cut ${tool} call did not run: ${
    !known
      ? 'the output stopped inside it (finish_reason "length").'
      : stoppedEarly
        ? `the server ended the output inside it after ${formatTokens(outputTokens)} of ${formatTokens(outputLimit)} allowed tokens (finish_reason "length").`
        : `the output reached the ${formatTokens(outputLimit)}-token limit inside it.`
  }`;
  const path = input.path?.trim() || undefined;
  return {
    subject: path ?? input.toolName,
    evidence,
    mode: {
      kind: "stream_retry",
      summary:
        `Your ${tool} call was cut off before its arguments were complete, so it did not run and nothing changed. ` +
        (inParts
          ? `Send it in parts: ${tool} with the first part of the content now, then ${tool} with mode "append"${pathHint} for the rest, a few items per call.`
          : `Call ${tool} again with arguments short enough to finish in one response.`),
      requiredNextAction: "retry_tool_with_valid_json",
      exitCondition: inParts
        ? `${tool} runs with complete arguments: the first part now, the rest with mode "append"`
        : `${tool} runs with complete arguments short enough to finish in one response`,
      forbiddenPatterns: [
        inParts ? "the whole deliverable in one call" : "the same oversized arguments again",
        ...(stoppedEarly ? ["repeating the same text inside an argument"] : [])
      ],
      ...(input.parameters !== undefined ? { suggestedTools: [input.toolName] } : {}),
      ...(path ? { subjectPaths: [path] } : {}),
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.cutToolCall
    }
  };
}
