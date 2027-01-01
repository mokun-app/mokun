/**
 * Rendering and fidelity for the deterministic Context Bridge.
 *
 * The seed plane (context-bridge.ts) parses the compacted region into a
 * StructuredBridgeSeed; this module turns that seed into the bridge document
 * served to the model, verifies a model-authored summary against it, and builds
 * the compaction prompt. Kept separate from extraction so the seed module stays
 * under the structural-debt ceiling as extraction grows.
 */

import { looksLikeInBandToolCall } from "../side-call/warm-side-call.js";
import type { StructuredBridgeSeed } from "./context-bridge.js";
import { renderConfigKeysBullet } from "./context-bridge-config-keys.js";
import {
  BRIDGE_EMPTY_MARKER,
  BRIDGE_SECTION_HEADINGS,
  BRIDGE_UNKNOWN_MARKER,
  FIDELITY_ANCHORS_SECTION,
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION,
  USER_WORDS_SECTION
} from "../../contracts/context-bridge-sections.js";

interface SeedSection {
  title: string;
  level: "##" | "###";
  items: string[];
}

/** The seed under the headings of the bridge document, in its order. */
function seedSections(seed: StructuredBridgeSeed): SeedSection[] {
  const keys = seed.envConfigNames.length > 0 ? [renderConfigKeysBullet(seed.envConfigNames)] : [];
  return [
    { level: "##", title: "Goal", items: seed.goals },
    { level: "##", title: "Constraints & Preferences", items: seed.constraints },
    { level: "##", title: "Progress", items: [] },
    { level: "###", title: "Done", items: seed.done },
    { level: "###", title: "In Progress", items: seed.inProgress },
    { level: "###", title: "Blocked", items: seed.blocked },
    { level: "##", title: "Key Decisions", items: seed.decisions },
    { level: "##", title: "Next Steps", items: seed.nextSteps },
    { level: "##", title: "Critical Context", items: [...seed.criticalFacts, ...keys] },
    {
      level: "##",
      title: RELEVANT_FILES_SECTION,
      items: seed.files.map((file) => `${file}: referenced in compacted region`)
    },
    { level: "##", title: TOOL_RECEIPTS_SECTION, items: seed.toolReceipts }
  ];
}

/** Markdown bridge built without an LLM — used as the fidelity baseline. */
export function formatStructuredContextBridge(seed: StructuredBridgeSeed): string {
  const blocks = seedSections(seed).map(({ level, title, items }) => {
    const head = `${level} ${title}`;
    if (title === "Progress") return head;
    const empty = title === "Goal" ? BRIDGE_UNKNOWN_MARKER : BRIDGE_EMPTY_MARKER;
    const lines = (items.length > 0 ? items : [empty]).map((item) => `- ${item}`);
    return `${[head, ...lines].join("\n")}\n`;
  });
  return blocks.join("\n").trimEnd();
}

/** Sections a merge restores in another form: the user's words and the identifiers a reply dropped. */
const RESTORED_ELSEWHERE: ReadonlySet<string> = new Set([
  "Constraints & Preferences",
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION
]);

const EMPTY_LINES: ReadonlySet<string> = new Set([
  "",
  `- ${BRIDGE_EMPTY_MARKER}`,
  `- ${BRIDGE_UNKNOWN_MARKER}`
]);

/** The reply with the seed's items under every heading it left out or empty. */
function fillEmptySections(reply: string, seed: StructuredBridgeSeed): string {
  const lines = reply.trim().split("\n");
  for (const { level, title, items } of seedSections(seed)) {
    if (items.length === 0 || RESTORED_ELSEWHERE.has(title)) continue;
    const bullets = items.map((item) => `- ${item}`);
    const at = lines.findIndex((line) => new RegExp(`^#{2,3}\\s*${title}\\s*$`, "i").test(line));
    if (at < 0) {
      lines.push("", `${level} ${title}`, ...bullets);
      continue;
    }
    const next = lines.findIndex((line, index) => index > at && line.startsWith("#"));
    const end = next < 0 ? lines.length : next;
    if (lines.slice(at + 1, end).some((line) => !EMPTY_LINES.has(line.trim()))) continue;
    lines.splice(at + 1, end - at - 1, ...bullets, ...(next < 0 ? [] : [""]));
  }
  return lines.join("\n");
}

export interface BridgeFidelityResult {
  accepted: boolean;
  mergedSummary: string;
  missingIdentifiers: string[];
}

/**
 * Merge a model-written summary with the structured seed. Only a reply that is
 * no bridge, or claims work the seed knows to be open, is refused. What a
 * bridge left out — sections, paths, errors, config keys, the user's words —
 * is put back from the seed: a reply that names few files still holds what no
 * seed can know, such as why the user turned something down.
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

  // Never let the model invent "Done" that empties structured in-progress/blocked.
  if (
    seed.inProgress.length + seed.blocked.length > 0 &&
    /### Done\n(?:- .+\n)+### In Progress\n- \(none\)/i.test(modelSummary) &&
    seed.done.length === 0
  ) {
    return {
      accepted: false,
      mergedSummary: formatStructuredContextBridge(seed),
      missingIdentifiers: []
    };
  }

  let merged = fillEmptySections(modelSummary, seed);
  const required = [
    ...seed.files.slice(0, 20),
    ...seed.errors.slice(0, 8),
    ...seed.envConfigNames.slice(0, 12)
  ].filter((id): id is string => typeof id === "string" && id.length >= 4);

  const missing = required.filter((id) => !includesIdentifier(merged, id));
  if (missing.length > 0) {
    merged += `\n\n## ${FIDELITY_ANCHORS_SECTION}\n` + missing.map((id) => `- ${id}`).join("\n");
  }
  if (seed.constraints.length > 0) {
    merged +=
      `\n\n## ${USER_WORDS_SECTION}\n` + seed.constraints.map((words) => `- ${words}`).join("\n");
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
errors, constraints, config keys, progress, and tool receipts. Add from the
conversation what the seed cannot know; do not mark work done unless the seed
lists it under Done; do not drop or rewrite exact paths, error strings, config
key names, or constraints.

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
- Under Key Decisions, record what was settled and why: above all what the user
  asked to change, objected to or turned down, with the limits they gave.
- What the user asked for is not what happened. The brackets behind a message in the
  seed name the files changed after it. Write down as changed only what was changed;
  say so when a request needed no change. A correction does not prove an earlier
  mistake: state one only if the conversation shows it.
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
