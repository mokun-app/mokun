/**
 * The one reading of a tool's result text that the expanded body
 * (`deriveStepDetail`) and the collapsed outcome (`deriveStepOutcome`) share:
 * terminal escapes and vision markers removed, a thrown-failure wrapper opened,
 * the JSON record parsed once.
 */

import { parseToolVisionMarker, type ToolVisionRef } from "../../tools/tool-result-vision.js";
import { sanitizeTerminalOutput } from "../../utils/text-utils.js";
import { readResultRecord } from "./display-detail-facts.js";
import { withoutThrownFailureWrapper } from "./display-detail-output.js";

export interface StepDetailInput {
  toolName: string;
  /** The tool's own result (`modelText ?? text` of a stored message). */
  output: string;
  args?: Record<string, unknown> | undefined;
  failed: boolean;
}

export interface StepResult {
  body: string;
  record: Record<string, unknown> | null;
  refs: ToolVisionRef[];
}

/** The result read once; undefined when the tool printed nothing. */
export function readStepResult(output: string): StepResult | undefined {
  const { text, refs } = parseToolVisionMarker(sanitizeTerminalOutput(output));
  const body = withoutThrownFailureWrapper(text.trim());
  return body ? { body, record: readResultRecord(body), refs } : undefined;
}
