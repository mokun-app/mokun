/** The end of a deep_research run: cross-check what was read, write the report and shape the result. */

import { reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { currentToolContextBudget, scaleToolBudget } from "../../../utils/tool-call-context.js";
import { resolveToolResultHistoryCharLimit } from "../../tool-result-budget.js";
import { RESEARCH_NOTES_REL, writeResearchRunReport } from "../../web/web-research-ledger.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import type { ResearchPlanner } from "./web-digest.js";
import { scoreResearchConfidence } from "../../web/web-research-confidence.js";
import {
  renderSourceFindings,
  runReportMarkdown,
  skippedNote,
  sourceLine,
  stopNote,
  type ResearchSource,
  type SkipCounts,
  type StopReason
} from "./deep-research-report.js";
import {
  buildEvidenceMap,
  evidenceCorroboration,
  markUnseenClaims,
  renderEvidenceMap,
  withoutUnusableSources,
  type EvidenceMap
} from "./deep-research-evidence.js";
import type { RunConfig, RunState } from "./deep-research-rounds.js";
import { withPageIcons } from "./web-fetch-handler.js";
import {
  DEEP_RESEARCH_MAX_TOTAL_FETCHES,
  DEEP_RESEARCH_TIME_BUDGET_MS
} from "./deep-research-round-control.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";

/**
 * Findings pools, shared per source by water-filling: a prefix slice of the
 * joined digests lets the first source eat the whole pool.
 * The result's pool is what the live context budget leaves after the control
 * lines, source list and evidence map; the full readings go to the run report.
 * The planner pool (Latin-character equivalents) is an input to the local
 * model's prompt: sized for the default window, scaled to the live one.
 */
const EVIDENCE_POOL_CHARS = 12_000; // @provenance derived

const RESULT_FINDINGS_FLOOR_CHARS = 1_500;

const RESULT_SAFETY_CHARS = 400;

/**
 * The result's control lines, sources and evidence. They come first: if the
 * history plane still has to shorten the result, it keeps the head.
 */
function resultHead(input: {
  roundsRun: number;
  sources: readonly ResearchSource[];
  skipped: SkipCounts;
  confidenceLine: string;
  stopReason: StopReason | null;
  topic: string;
  workingTopic: string;
  fullFindings: string;
  unseen: readonly string[];
  evidenceBlock: string;
}): string {
  const { roundsRun, sources, skipped, confidenceLine, stopReason, topic, workingTopic } = input;
  const { fullFindings, unseen, evidenceBlock } = input;
  return [
    `Deep research complete: ${roundsRun} round(s), ${sources.length} sources read${skippedNote(skipped)}.`,
    confidenceLine,
    ...(stopReason
      ? [stopNote(stopReason, DEEP_RESEARCH_TIME_BUDGET_MS, DEEP_RESEARCH_MAX_TOTAL_FETCHES)]
      : []),
    ...(workingTopic !== topic
      ? [
          `Framing corrected during research: the sources and the user's request define the subject as “${workingTopic}”, not “${topic}”. Later rounds researched the corrected framing — answer on it and say so.`
        ]
      : []),
    `${fullFindings} These sources are already read: never web_fetch them again; workspace_read the report for more detail.`,
    ...(unseen.length > 0 ? [unseenNote(unseen)] : []),
    "Next: synthesize the answer for the user from this result. Cite inline with the source labels below, e.g. [S1] or [S2, S5]; where sources conflict, say so and give both sides. An aspect listed under “Not covered by any source” has no source here: say it stays open, never fill it from memory. A report written to a file ends with the source list below (label, title, link), so every label it cites resolves; the answer in chat cites inline and carries no list, since the interface shows the sources. Do not run more searches unless the user asks a follow-up.",
    "",
    "Sources:",
    ...sources.map(sourceLine),
    ...(evidenceBlock ? ["", evidenceBlock] : []),
    "",
    "Key findings per source (trimmed to a fair share each):"
  ].join("\n");
}

/** The result line for topic words none of the run's pages or search results contain. */
function unseenNote(unseen: readonly string[]): string {
  return `Searched for, but no search result and no page read contains: ${unseen.join(", ")}. A name among them is likely misspelled or guessed: say it could not be verified and state nothing about it as fact.`;
}

/**
 * One cross-check over every source read (the evidence map), then the sources
 * it judged to hold nothing on the topic dropped and the rest renumbered —
 * before the list is labeled for the model, counted, or written to the report.
 */
async function crossCheckSources(
  planner: ResearchPlanner | undefined,
  sources: readonly ResearchSource[],
  input: { topic: string; focus: string; userRequest: string; today: string; ended: boolean }
): Promise<{
  sources: ResearchSource[];
  map: EvidenceMap | null;
  uncheckedReason?: string;
  dropped: number;
}> {
  let map: EvidenceMap | null = null;
  let uncheckedReason: string | undefined;
  if (!planner) uncheckedReason = "no cross-check model";
  else if (sources.length < 2) uncheckedReason = "fewer than two sources";
  else if (input.ended) uncheckedReason = "the run ended first";
  else {
    reportToolProgress({
      activity: phrase("progress.cross_checking", { count: sources.length })
    });
    const result = await buildEvidenceMap(planner, {
      topic: input.topic,
      focus: input.focus,
      ...(input.userRequest ? { userRequest: input.userRequest } : {}),
      today: input.today,
      findings: renderSourceFindings(
        sources,
        new Map(sources.map((source) => [source.url, source.excerpt])),
        scaleToolBudget(EVIDENCE_POOL_CHARS)
      ),
      labels: sources.map((_, index) => `S${index + 1}`)
    });
    map = result.map;
    uncheckedReason = result.failure;
  }
  const usable = withoutUnusableSources(sources, map);
  return { ...usable, ...(uncheckedReason ? { uncheckedReason } : {}) };
}

/** The run report file, and the result line that names where the full findings are. */
async function writeFindingsReport(
  workspaceRoot: string,
  deps: WebToolHandlerDeps,
  state: RunState,
  cfg: RunConfig,
  topic: string,
  confidenceLine: string,
  evidenceBlock: string
): Promise<string> {
  const notesPath =
    typeof deps.researchNotesPath === "string" && deps.researchNotesPath.trim()
      ? deps.researchNotesPath.trim()
      : undefined;
  let reportRel: string | null = null;
  try {
    reportRel = await writeResearchRunReport({
      workspaceRoot,
      topic,
      markdown: runReportMarkdown({
        topic,
        focus: cfg.focus,
        entity: cfg.entity,
        today: cfg.today,
        queries: state.priorQueries,
        sources: state.sources,
        confidenceLine,
        evidence: evidenceBlock,
        ...(state.workingTopic !== topic ? { reframedTo: state.workingTopic } : {})
      }),
      ...(notesPath ? { notesPath } : {}),
      ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {})
    });
  } catch (error) {
    // The report is a convenience; the notes ledger already holds every page read.
    console.warn(`[deep-research] run report not written: ${unknownErrorMessage(error)}`);
  }
  return reportRel
    ? `Full findings: ${reportRel} — one "## S<n> · <url>" section per source, plus the evidence map.`
    : `Full findings: ${notesPath ?? RESEARCH_NOTES_REL} — one "## <url>" section per source.`;
}

/** Cross-check what was read, write the report and shape the result the main model synthesizes from. */
export async function finishRun(
  workspaceRoot: string,
  deps: WebToolHandlerDeps,
  state: RunState,
  cfg: RunConfig,
  topic: string,
  ended: boolean
): Promise<string> {
  const { sources, skipped, workingTopic } = state;
  const checked = await crossCheckSources(cfg.planner, sources, {
    topic: workingTopic,
    focus: cfg.focus,
    userRequest: cfg.userRequest,
    today: cfg.today,
    ended
  });
  const unseen = state.corpus.unseenWords(`${workingTopic} ${cfg.focus}`, state.priorQueries);
  const evidence = markUnseenClaims(checked.map, unseen);
  const uncheckedReason = checked.uncheckedReason;
  sources.splice(0, sources.length, ...checked.sources);
  skipped.not_relevant += checked.dropped;
  const labels = sources.map((_, index) => `S${index + 1}`);
  const siteByLabel = new Map(labels.map((label, index) => [label, sources[index]!.site]));
  const findingsByUrl = new Map(sources.map((source) => [source.url, source.excerpt]));
  const confidence = scoreResearchConfidence({
    sources,
    corroboration: evidenceCorroboration(evidence, siteByLabel),
    ...(uncheckedReason ? { uncheckedReason } : {})
  });
  const confidenceLine = `Confidence: ${confidence.band} (${confidence.score}) — ${confidence.reasons.join("; ")}.`;
  const evidenceBlock = evidence ? renderEvidenceMap(evidence, siteByLabel) : "";
  const fullFindings = await writeFindingsReport(
    workspaceRoot,
    deps,
    state,
    cfg,
    topic,
    confidenceLine,
    evidenceBlock
  );

  const head = resultHead({
    roundsRun: state.roundsRun,
    sources,
    skipped,
    confidenceLine,
    stopReason: state.stopReason,
    topic,
    workingTopic,
    fullFindings,
    unseen,
    evidenceBlock
  });
  const contextBudgetTokens = currentToolContextBudget();
  const limit = resolveToolResultHistoryCharLimit(
    "deep_research",
    contextBudgetTokens !== undefined ? { contextBudgetTokens } : {}
  );
  const pool = Math.max(RESULT_FINDINGS_FLOOR_CHARS, limit - head.length - RESULT_SAFETY_CHARS);
  return withPageIcons(`${head}\n${renderSourceFindings(sources, findingsByUrl, pool)}`, sources);
}
