/**
 * Evidence map for deep_research: the run's key claims, each tied to every
 * source label that states it, plus the points where sources disagree and the
 * aspects no source covered.
 *
 * Per-source findings left the cross-check to the synthesizing model, which
 * on a small local model meant: the first source that said something won, and
 * a disagreement between sources never reached the user. One capped planner
 * call over the labeled findings produces the map; the tool result shows it
 * above the findings, and corroboration (claims confirmed by two or more
 * distinct sites) feeds the confidence verdict. A failed or unparsable reply
 * degrades to "not cross-checked" — never a blocked run.
 */

import { parseJsonLenient } from "../../../agent/dialect/json-repair.js";
import {
  describePlannerFailure,
  type ResearchPlanner,
  type ResearchPlannerDiagnostics
} from "../../web/web-digest.js";
import type { ResearchCorroboration } from "../../web/web-research-confidence.js";
import { scaleToolBudget } from "../../../utils/tool-call-context.js";
import { unseenWordsIn } from "./deep-research-term-support.js";

import { truncate } from "../../../utils/text-utils.js";
export interface EvidenceClaim {
  claim: string;
  sources: string[];
  /** Words of the claim the run searched for and never found (`markUnseenClaims`). */
  unseen?: string[];
}

export interface EvidenceConflict {
  issue: string;
  sources: string[];
}

export interface EvidenceMap {
  claims: EvidenceClaim[];
  conflicts: EvidenceConflict[];
  gaps: string[];
  /** Labels of sources whose text holds nothing on the topic (an error page, an empty shell, a namesake). */
  unusable: string[];
}

const MAX_CLAIMS = 10; // @provenance cap
const MAX_CONFLICTS = 6; // @provenance cap
const MAX_GAPS = 5; // @provenance cap
/**
 * Answer budget for the map (the warm call adds its thinking surcharge on
 * top). The cross-check reasons over every source at once; a 1,200-token
 * budget came back without an answer on a 22-source run, so the map gets
 * room — it is one call per run.
 * @provenance measured
 */
const EVIDENCE_REPLY_TOKENS = 4_000;
/** Brief cap at the default window (Latin-character equivalents): findings pool plus topic. */
const EVIDENCE_MAX_INPUT_BASE_CHARS = 16_000; // @provenance derived

export const EVIDENCE_SYSTEM_PROMPT = `You cross-check research findings. /no_think Do not reason at length.
You get the user's request, numbered sources (S1, S2, …) and what each one says. Reply with ONLY one JSON object:
{"unusable":["S3"],"claims":[{"claim":"…","sources":["S1","S4"]}],"conflicts":[{"issue":"…","sources":["S2","S5"]}],"gaps":["…"]}
- unusable: sources whose text holds nothing on the topic — an error, access or consent page, an empty page shell, or a different subject that only shares a name or a word with it; [] when every source is usable. A source about another person, group or thing that shares a name with one in the topic or the request is unusable: list it here, never under gaps. A short source or one that disagrees is not unusable.
- claims: the 5-10 most important factual statements for the topic, each under 25 words. List EVERY source label whose text states the claim. Copy numbers, dates and names exactly as the sources write them.
- conflicts: where sources disagree (different numbers, dates, verdicts, facts) — name both sides; [] when none.
- gaps: important aspects of the topic that no source covers; [] when none.
Claims, conflicts and gaps leave unusable sources out. Use only the given labels. Write claims in the language of the topic. No prose outside the JSON.`;

const LABELED_ITEMS = (field: string) => ({
  type: "array",
  items: {
    type: "object",
    properties: {
      [field]: { type: "string" },
      sources: { type: "array", items: { type: "string" } }
    },
    required: [field, "sources"]
  }
});

/** The map's shape as a decoding grammar; key order is the order the prompt shows. */
export const EVIDENCE_REPLY_SCHEMA = {
  name: "evidence_map",
  schema: {
    type: "object",
    properties: {
      unusable: { type: "array", items: { type: "string" } },
      claims: LABELED_ITEMS("claim"),
      conflicts: LABELED_ITEMS("issue"),
      gaps: { type: "array", items: { type: "string" } }
    },
    required: ["unusable", "claims", "conflicts", "gaps"]
  }
};

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cleanLabels(value: unknown, validLabels: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  const labels: string[] = [];
  for (const entry of value) {
    const label =
      typeof entry === "string"
        ? entry
            .trim()
            .replace(/^\[|\]$/g, "")
            .toUpperCase()
        : "";
    if (validLabels.has(label) && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

/** Lenient parse; labels outside the run's source list are dropped. */
export function parseEvidenceMap(
  raw: string,
  validLabels: ReadonlySet<string>
): EvidenceMap | null {
  const parsed = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "any" });
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") return null;
  const record = parsed.value as Record<string, unknown>;
  const claims = (Array.isArray(record.claims) ? record.claims : [])
    .map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      return { claim: cleanText(item.claim, 300), sources: cleanLabels(item.sources, validLabels) };
    })
    .filter((entry) => entry.claim && entry.sources.length > 0)
    .slice(0, MAX_CLAIMS);
  const conflicts = (Array.isArray(record.conflicts) ? record.conflicts : [])
    .map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      return { issue: cleanText(item.issue, 300), sources: cleanLabels(item.sources, validLabels) };
    })
    .filter((entry) => entry.issue)
    .slice(0, MAX_CONFLICTS);
  const gaps = (Array.isArray(record.gaps) ? record.gaps : [])
    .map((entry) => cleanText(entry, 200))
    .filter(Boolean)
    .slice(0, MAX_GAPS);
  if (claims.length === 0 && conflicts.length === 0) return null;
  // A gap that names a source says that source does not cover the topic.
  const namedInGaps = gaps.flatMap((gap) => gap.match(/\bS\d+\b/gi) ?? []);
  const declared: unknown[] = Array.isArray(record.unusable) ? (record.unusable as unknown[]) : [];
  const unusable = cleanLabels([...declared, ...namedInGaps], validLabels);
  return { claims, conflicts, gaps, unusable };
}

/**
 * Drop the sources the cross-check judged unusable and renumber the rest, so
 * the source list, the confidence and the labels the model cites hold only
 * pages that say something on the topic. A source a claim or conflict still
 * cites stays (the reply contradicts itself there), and a verdict that would
 * empty the list is ignored.
 */
export function withoutUnusableSources<T>(
  sources: readonly T[],
  map: EvidenceMap | null
): { sources: T[]; map: EvidenceMap | null; dropped: number } {
  if (!map || map.unusable.length === 0) return { sources: [...sources], map, dropped: 0 };
  const cited = new Set([...map.claims, ...map.conflicts].flatMap((entry) => entry.sources));
  const drop = new Set(map.unusable.filter((label) => !cited.has(label)));
  const kept = sources.filter((_, index) => !drop.has(`S${index + 1}`));
  if (drop.size === 0 || kept.length === 0) {
    return { sources: [...sources], map: { ...map, unusable: [] }, dropped: 0 };
  }
  const renumbered = new Map<string, string>();
  sources.forEach((_, index) => {
    const label = `S${index + 1}`;
    if (!drop.has(label)) renumbered.set(label, `S${renumbered.size + 1}`);
  });
  const relabel = (labels: readonly string[]) =>
    labels.flatMap((label) => {
      const next = renumbered.get(label);
      return next ? [next] : [];
    });
  return {
    sources: kept,
    map: {
      claims: map.claims.map((claim) => ({ ...claim, sources: relabel(claim.sources) })),
      conflicts: map.conflicts.map((conflict) => ({
        ...conflict,
        sources: relabel(conflict.sources)
      })),
      gaps: map.gaps,
      unusable: []
    },
    dropped: drop.size
  };
}

export interface EvidenceResult {
  map: EvidenceMap | null;
  /** Why there is no map — reported in the verdict instead of a silent "not cross-checked". */
  failure?: string;
}

/** One capped planner call over the labeled findings. */
export async function buildEvidenceMap(
  planner: ResearchPlanner,
  input: {
    topic: string;
    focus: string;
    /** The user's own words: what "on the topic" means when the topic paraphrase drifted. */
    userRequest?: string;
    today: string;
    findings: string;
    labels: readonly string[];
  }
): Promise<EvidenceResult> {
  const brief = [
    ...(input.userRequest ? [`User's request (verbatim): ${input.userRequest}`] : []),
    `Topic: ${input.topic}`,
    ...(input.focus ? [`Focus: ${input.focus}`] : []),
    `Today: ${input.today}`,
    "",
    "Findings per source:",
    input.findings
  ].join("\n");
  const call: { diagnostics?: ResearchPlannerDiagnostics } = {};
  const reply = await planner(EVIDENCE_SYSTEM_PROMPT, brief, {
    replyTokens: EVIDENCE_REPLY_TOKENS,
    maxInputChars: scaleToolBudget(EVIDENCE_MAX_INPUT_BASE_CHARS),
    replySchema: EVIDENCE_REPLY_SCHEMA,
    onDiagnostics: (report) => {
      call.diagnostics = report;
    }
  });
  if (!reply) {
    return {
      map: null,
      failure: call.diagnostics ? describePlannerFailure(call.diagnostics) : "no reply"
    };
  }
  const map = parseEvidenceMap(reply, new Set(input.labels));
  if (!map) {
    console.warn(
      `[deep-research] evidence map unusable: ${reply.length} chars, starts ${JSON.stringify(truncate(reply, 120, ""))}`
    );
    return { map: null, failure: "the reply was not a usable claims list" };
  }
  return { map };
}

/**
 * Claims that use a topic word the run searched for and never found:
 * the cross-check read digests written toward the topic, so such a claim may
 * be the topic echoed, not a page stated. It is shown with the word and never
 * counts as confirmed.
 */
export function markUnseenClaims(
  map: EvidenceMap | null,
  unseen: readonly string[]
): EvidenceMap | null {
  if (!map || unseen.length === 0) return map;
  return {
    ...map,
    claims: map.claims.map((claim) => {
      const words = unseenWordsIn(claim.claim, unseen);
      return words.length > 0 ? { ...claim, unseen: words } : claim;
    })
  };
}

/** Corroboration counts: a claim is confirmed when its sources span 2+ sites. */
export function evidenceCorroboration(
  map: EvidenceMap | null,
  siteByLabel: ReadonlyMap<string, string>
): ResearchCorroboration | null {
  if (!map) return null;
  const corroborated = map.claims.filter(
    (claim) =>
      !claim.unseen?.length &&
      new Set(claim.sources.map((label) => siteByLabel.get(label) ?? label)).size >= 2
  ).length;
  return { claims: map.claims.length, corroborated, conflicts: map.conflicts.length };
}

function labelList(labels: readonly string[]): string {
  return labels.map((label) => `[${label}]`).join("");
}

/** Markdown block for the tool result and the run report. */
export function renderEvidenceMap(
  map: EvidenceMap,
  siteByLabel: ReadonlyMap<string, string>
): string {
  const lines: string[] = ["Evidence map (claims → sources; confirmed = 2+ independent sites):"];
  for (const claim of map.claims) {
    const sites = new Set(claim.sources.map((label) => siteByLabel.get(label) ?? label)).size;
    const verdict = claim.unseen?.length
      ? ` (no page read contains ${claim.unseen.map((word) => `“${word}”`).join(", ")})`
      : sites >= 2
        ? " ✓ confirmed"
        : " (single source)";
    lines.push(`- ${claim.claim} ${labelList(claim.sources)}${verdict}`);
  }
  if (map.conflicts.length > 0) {
    lines.push("", "Conflicts between sources — state both sides to the user:");
    for (const conflict of map.conflicts) {
      lines.push(`- ${conflict.issue} ${labelList(conflict.sources)}`.trimEnd());
    }
  }
  if (map.gaps.length > 0) {
    lines.push("", "Not covered by any source:");
    for (const gap of map.gaps) lines.push(`- ${gap}`);
  }
  return lines.join("\n");
}
