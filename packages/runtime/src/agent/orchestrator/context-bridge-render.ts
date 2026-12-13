/**
 * Rendering and fidelity for the deterministic Context Bridge.
 *
 * The seed plane (context-bridge.ts) parses the compacted region into a
 * StructuredBridgeSeed; this module turns that seed into the bridge document
 * served to the model, verifies a model-authored summary against it, and builds
 * the compaction prompt. Kept separate from extraction so the seed module stays
 * under the structural-debt ceiling as extraction grows.
 */

import { looksLikeInBandToolCall } from "../warm-side-call.js";
import type { StructuredBridgeSeed } from "./context-bridge.js";
import { renderConfigKeysBullet } from "./context-bridge-config-keys.js";

/**
 * The user's own messages, verbatim and newest first, carry their constraints
 * and preferences across compaction in any language.
 */
export const USER_WORDS_SECTION = "User Words (verbatim)";

/** The bridge's own placeholders for a section without content; display digests drop them. */
export const BRIDGE_EMPTY_MARKER = "(none)";
export const BRIDGE_UNKNOWN_MARKER = "(unknown)";

/** Heading of the section that lists the identifiers a model summary dropped. */
export const FIDELITY_ANCHORS_SECTION = "Fidelity Anchors (deterministic)";

/** Sections whose items are identifiers rather than prose. */
export const RELEVANT_FILES_SECTION = "Relevant Files";
export const TOOL_RECEIPTS_SECTION = "Tool Receipts";

export const BRIDGE_SECTION_HEADINGS = [
  "Goal",
  "Constraints & Preferences",
  "Progress",
  "Done",
  "In Progress",
  "Blocked",
  "Key Decisions",
  "Next Steps",
  "Critical Context",
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION
] as const;

/** Markdown bridge built without an LLM — used as the fidelity baseline. */
export function formatStructuredContextBridge(seed: StructuredBridgeSeed): string {
  const bullets = (items: string[], empty = BRIDGE_EMPTY_MARKER) =>
    items.length > 0 ? items.map((i) => `- ${i}`).join("\n") : `- ${empty}`;

  return [
    "## Goal",
    bullets(seed.goals, BRIDGE_UNKNOWN_MARKER),
    "",
    "## Constraints & Preferences",
    bullets(seed.constraints),
    "",
    "## Progress",
    "### Done",
    bullets(seed.done),
    "",
    "### In Progress",
    bullets(seed.inProgress),
    "",
    "### Blocked",
    bullets(seed.blocked),
    "",
    "## Key Decisions",
    bullets(seed.decisions),
    "",
    "## Next Steps",
    bullets(seed.nextSteps),
    "",
    "## Critical Context",
    bullets([
      ...seed.criticalFacts,
      ...(seed.envConfigNames.length > 0 ? [renderConfigKeysBullet(seed.envConfigNames)] : [])
    ]),
    "",
    "## Relevant Files",
    bullets(seed.files.map((f) => `${f}: referenced in compacted region`)),
    "",
    "## Tool Receipts",
    bullets(seed.toolReceipts)
  ].join("\n");
}

export interface BridgeFidelityResult {
  accepted: boolean;
  mergedSummary: string;
  missingIdentifiers: string[];
}

/**
 * Verify that a model-generated summary preserves critical identifiers from the
 * structured seed. Missing paths/errors cause those seed bullets to be
 * re-injected; if too many are missing, reject the model summary entirely.
 */
export function verifyContextBridgeFidelity(
  modelSummary: string,
  seed: StructuredBridgeSeed
): BridgeFidelityResult {
  // Shape gate, before any identifier accounting.
  //
  // The append-turn form of the bridge sends the LIVE tool block so the prefix
  // stays warm. `tool_choice: "none"` stops a native call, but a small model can
  // still emit one in-band as plain text, and the whole compacted window would
  // be replaced by that `<tool_call>` blob. The identifier check cannot catch
  // it — when the seed carries no paths, errors or constraints, `required` is
  // empty, the miss ratio is 0, and anything the model says is accepted.
  //
  // A summary that is not shaped like a bridge is not a bridge. The deterministic
  // seed is always available and always correct, so there is nothing to lose by
  // insisting on the structure the prompt asked for.
  const looksLikeToolCall = looksLikeInBandToolCall(modelSummary);
  const headingCount = BRIDGE_SECTION_HEADINGS.filter((heading) =>
    new RegExp(`^#{2,3}\\s*${heading}\\s*$`, "im").test(modelSummary)
  ).length;
  if (looksLikeToolCall || headingCount < 2) {
    return {
      accepted: false,
      mergedSummary: formatStructuredContextBridge(seed),
      missingIdentifiers: []
    };
  }

  // The user's words are appended verbatim below, so the model summary is
  // judged on paths, errors and config key names only.
  const required = [
    ...seed.files.slice(0, 20),
    ...seed.errors.slice(0, 8),
    ...seed.envConfigNames.slice(0, 12)
  ].filter((id): id is string => typeof id === "string" && id.length >= 4);

  const missing = required.filter((id) => !includesIdentifier(modelSummary, id));
  const missRatio = required.length === 0 ? 0 : missing.length / required.length;

  if (missRatio > 0.35 || missing.length > 8) {
    return {
      accepted: false,
      mergedSummary: formatStructuredContextBridge(seed),
      missingIdentifiers: missing
    };
  }

  let merged = modelSummary.trim();
  if (missing.length > 0) {
    merged += `\n\n## ${FIDELITY_ANCHORS_SECTION}\n` + missing.map((id) => `- ${id}`).join("\n");
  }
  if (seed.constraints.length > 0) {
    merged +=
      `\n\n## ${USER_WORDS_SECTION}\n` + seed.constraints.map((words) => `- ${words}`).join("\n");
  }

  // Never let the model invent "Done" that empties structured in-progress/blocked.
  if (
    seed.inProgress.length + seed.blocked.length > 0 &&
    /### Done\n(?:- .+\n)+### In Progress\n- \(none\)/i.test(merged) &&
    seed.done.length === 0
  ) {
    merged = formatStructuredContextBridge(seed);
    return { accepted: false, mergedSummary: merged, missingIdentifiers: missing };
  }

  return { accepted: true, mergedSummary: merged, missingIdentifiers: missing };
}

export function buildCompactionSummaryPrompt(
  seed: StructuredBridgeSeed,
  options: {
    /**
     * The prompt is appended as a user turn to the LIVE conversation instead of
     * being sent as a side request with its own system prompt. Everything a
     * bridge system prompt would say has to travel inside this message, because
     * there is no second system prompt — and the message sits at the very end of
     * the prompt, so it is cache-neutral no matter how long it gets.
     */
    appendTurn?: boolean;
  } = {}
): string {
  const structured = formatStructuredContextBridge(seed);
  const preamble = options.appendTurn
    ? `[CONTEXT BRIDGE TURN] /no_think Do not call any tool on this turn and do
not reason at length. Reply with the Context Bridge document below and nothing
else. Treat the deterministic seed as ground truth.

`
    : "";
  return `${preamble}${`
You are compressing conversation history into a Context Bridge.
A deterministic seed is provided below — treat it as ground truth for paths,
errors, constraints, config keys, progress, and tool receipts. You may only add
terse narrative polish; do not mark work done unless the seed lists it under
Done; do not drop or rewrite exact paths, error strings, config key names, or
constraints.

Output exactly this Markdown structure and keep every section:

## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context
## Relevant Files

Rules:
- Reply in under 650 words.
- Use terse bullets, not prose paragraphs.
- Preserve exact file paths, commands, error strings, and identifiers from the seed.
- Distinguish completed work from planned work; never mark unverified work as done.
- Do not mention that you are summarizing or that context was compacted.

### DETERMINISTIC SEED (ground truth)
${structured}
`.trim()}`;
}

function includesIdentifier(haystack: string, id: string): boolean {
  if (haystack.includes(id)) return true;
  const base = id.split("/").pop();
  return Boolean(base && base.length >= 5 && haystack.includes(base));
}
