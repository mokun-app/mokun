import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  latinEquivalentCutIndex,
  latinEquivalentLength,
  segmentWords
} from "../../../utils/text-segmentation.js";
import { readIdentity } from "../../../tools/tool-effects-read-targets.js";
import {
  parseNormalizedToolArguments,
  parseToolArgumentsStrict
} from "../../dialect/tool-arg-normalize.js";

/** Shortest turn text (Latin-equivalent characters) that gets a fingerprint. */
const MIN_TURN_TEXT_FINGERPRINT_LEN = 80;

/**
 * Bigram Jaccard over ICU words at/above which two same-tool-pattern turns
 * count as the same reasoning cycle. Small local models rarely repeat a plan
 * verbatim — they restate it with minor edits. Calibrated on
 * `embeddings/calibration/packs-turn-cycle.ts` (invented turns, en de es fr ru
 * ar ja zh th): repeats with ticking counters, one restated phrase, an
 * appended clause or a retry prefix score min 0.70 / p10 0.84 / median 0.93
 * (tune, n=105) and min 0.81 (held-out, n=55); progress pairs of one turn
 * template score median 0.56 / p90 0.81 / max 0.82 (tune, n=76) and max 0.78
 * (held-out, n=40). The classes overlap on tune (8 progress pairs of two
 * search families that restate a long task preamble, 6 counter or clause
 * repeats); on held-out 0.8 separates them. Scripts written without spaces
 * score alike: repeats min 0.78 / median 0.93 (tune, n=22), min 0.82
 * (held-out, n=16); progress max 0.61 (tune, n=16), max 0.70 (held-out, n=12).
 * @provenance calibrated
 */
export const TURN_CYCLE_SIMILARITY_THRESHOLD = 0.8;

function normalizeTurnText(value: string | undefined): string {
  return (value ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export interface TurnCycleFingerprint {
  toolPattern: string;
  shingles: Set<string>;
}

/** ICU-word bigrams of the normalized text — robust to small wording edits, in any script. */
function textShingles(text: string): Set<string> {
  const words = segmentWords(text);
  const shingles = new Set<string>();
  for (let i = 0; i < words.length - 1; i += 1) {
    shingles.add(`${words[i]} ${words[i + 1]}`);
  }
  // Single-word texts still get a usable fingerprint.
  if (shingles.size === 0 && words.length === 1) shingles.add(words[0]!);
  return shingles;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const shingle of a) {
    if (b.has(shingle)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Tools whose target path is part of what makes the call a distinct decision.
 * Reads are included for symmetry with writes: paging a large file is a
 * different shape per path, and re-reading one path repeatedly is caught by the
 * signature guard, not the cycle guard.
 */
const PATH_SHAPED_TOOLS = new Set([
  "workspace_create",
  "workspace_replace",
  "workspace_append",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "notebook_edit",
  "workspace_delete",
  "workspace_read",
  "workspace_read_symbol",
  "workspace_navigate",
  "workspace_read_skeleton",
  "workspace_reduce"
]);

/**
 * What a path-shaped call targets. A read is identified by its targets AND its
 * window (`readIdentity`): paging a 1,800-line file at offsets 700 → 900 → 1100,
 * or reading a repo in batches of two `paths`, is a sweep, not a "cycle", even
 * with restated reasoning.
 */
function toolCallTarget(call: ProviderToolCall): string | undefined {
  const parsed = parseNormalizedToolArguments(call.function.arguments, {
    toolName: call.function.name
  });
  const read = readIdentity(call.function.name, parsed);
  if (read) return read;
  return typeof parsed.path === "string" && parsed.path.trim()
    ? parsed.path.trim().replace(/\\/g, "/")
    : undefined;
}

/**
 * The *shape* of a call — its name plus a numerically-normalized command, for
 * tools whose command is the whole intent.
 *
 * The tool NAME alone is too coarse: eight consecutive `shell_exec` turns that
 * differ only in a sleep duration stay below the text-similarity threshold and
 * the cycle guard never fires. Two commands that
 * differ only in a number are the same intent: `sleep 30 && ls X` and
 * `sleep 180 && ls X` are one loop, not two decisions.
 *
 * Only literal numbers are collapsed. Paths, flags and subcommands stay, so
 * `read a.ts` and `read b.ts` remain distinct — that distinction is real work.
 */
function toolCallShape(call: ProviderToolCall): string {
  const name = call.function.name;
  // Different target path = different work. Mechanical series work — the same
  // correction applied across many files — is the most productive thing a code
  // agent does, and it produces one identical `toolPattern` per turn plus near
  // identical reasoning ("Now I apply the same fix to …/a.ts" vs "…/b.ts"),
  // which sails past the 0.8 bigram threshold. Without the path the cycle guard
  // would discard the edits from the SECOND such turn onward. Reads follow the
  // same rule.
  if (PATH_SHAPED_TOOLS.has(name)) {
    const target = toolCallTarget(call);
    return target ? `${name}:${target}` : name;
  }
  if (!name.startsWith("shell_")) return name;
  const parsedArgs = parseToolArgumentsStrict(call.function.arguments ?? "", { toolName: name });
  const command = parsedArgs.ok
    ? typeof parsedArgs.args.command === "string"
      ? parsedArgs.args.command
      : ""
    : (call.function.arguments ?? "");
  if (!command) return name;
  const normalized = command
    .replace(/\b\d+(?:\.\d+)?\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return `${name}:${normalized}`;
}

export interface TurnCycleInput {
  content?: string | undefined;
  reasoningContent?: string | undefined;
  toolCalls: ProviderToolCall[];
}

export function turnCycleFingerprint(input: TurnCycleInput): TurnCycleFingerprint | null {
  if (input.toolCalls.length === 0) return null;

  const turnText = normalizeTurnText(
    input.reasoningContent && input.reasoningContent.trim().length > 0
      ? input.reasoningContent
      : input.content
  );
  if (latinEquivalentLength(turnText) < MIN_TURN_TEXT_FINGERPRINT_LEN) return null;

  return {
    toolPattern: input.toolCalls.map(toolCallShape).join("|"),
    shingles: textShingles(turnText.slice(0, latinEquivalentCutIndex(turnText, 1200)))
  };
}

/** Two turns are the same cycle when tools match and reasoning is near-identical. */
export function isSameTurnCycle(a: TurnCycleFingerprint, b: TurnCycleFingerprint): boolean {
  return (
    a.toolPattern === b.toolPattern &&
    jaccardSimilarity(a.shingles, b.shingles) >= TURN_CYCLE_SIMILARITY_THRESHOLD
  );
}

/**
 * How alike two turns are to the cycle check: the bigram Jaccard of their text
 * and whether it makes them one cycle; null when either has no fingerprint.
 */
export function compareTurnCycles(
  a: TurnCycleInput,
  b: TurnCycleInput
): { similarity: number; cycle: boolean } | null {
  const left = turnCycleFingerprint(a);
  const right = turnCycleFingerprint(b);
  if (!left || !right) return null;
  return {
    similarity: jaccardSimilarity(left.shingles, right.shingles),
    cycle: isSameTurnCycle(left, right)
  };
}
