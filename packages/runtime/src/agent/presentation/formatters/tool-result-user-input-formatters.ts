/** Summary of a `request_user_input` result: each question the user saw, then their answer. */

import { normalizeRequestUserInputArgs } from "../../../tools/user-input-request.js";
import { parseJsonLenient } from "../../dialect/json-repair.js";
import { asRecord } from "../../../utils/unknown-record.js";
import { textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";

function answerText(answer: Record<string, unknown>): string {
  if (typeof answer.answer === "string" && answer.answer.trim()) return answer.answer.trim();
  const labels = Array.isArray(answer.selected_options)
    ? answer.selected_options
        .map((option) => asRecord(option)?.label)
        .filter((label): label is string => typeof label === "string" && label.trim().length > 0)
    : [];
  return labels.join(", ");
}

/**
 * The Q&A recap the GUI shows for a settled ask; null for any other tool and
 * for a cancelled or failed ask, which keep the generic summary. The question
 * text comes from the call's own arguments (the prompt the user answered), so a
 * step id never reaches the display; without arguments only the answers show.
 */
export function formatUserInputResult(
  toolName: string,
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase | null {
  if (toolName !== "request_user_input" || !rawOutput.startsWith("{")) return null;
  const parsed = parseJsonLenient(rawOutput, { expectRoot: "object" });
  if (!parsed.ok) return null;
  const result = parsed.value as Record<string, unknown>;
  if (result.success !== true || !Array.isArray(result.answers)) return null;

  const normalized = args ? normalizeRequestUserInputArgs(args) : null;
  const prompts = new Map<string, string>();
  if (normalized?.ok) for (const step of normalized.steps) prompts.set(step.id, step.question);

  const blocks: string[] = [];
  for (const entry of result.answers) {
    const answer = asRecord(entry);
    if (!answer) continue;
    const text = answerText(answer);
    if (!text) continue;
    const prompt = typeof answer.step_id === "string" ? prompts.get(answer.step_id) : undefined;
    blocks.push(prompt ? `${prompt}\n→ ${text}` : text);
  }
  return blocks.length > 0 ? textPhrase(blocks.join("\n\n")) : null;
}
