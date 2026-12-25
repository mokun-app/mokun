/**
 * Rendering of a deep_research run: the labeled source list, per-source
 * findings sized by water-filling, the notes on skipped pages and early stops,
 * and the per-run report file. Pure — the handler owns the run.
 */

import { progressHostLabel } from "../../../display-catalog/tool-progress.js";
import {
  latinEquivalentCutIndex,
  latinEquivalentLength
} from "../../../utils/text-segmentation.js";
import { waterFillAllocations } from "../../../utils/water-fill.js";
import type { WebPageReadStatus } from "./web-fetch-handler.js";

const MIN_SOURCE_FINDING_CHARS = 280;

export interface ResearchSource {
  url: string;
  title: string;
  site: string;
  publishedAt?: string;
  excerpt: string;
  /** The site's icon, read with the page (`web-page-favicon.ts`). */
  favicon?: string;
}

export type SkipCounts = Record<Exclude<WebPageReadStatus, "read"> | "off_entity", number>;
export type StopReason = "cancelled" | "time" | "page_budget";

/** Read chrome that costs budget without carrying a finding. */
const FINDING_CHROME_LINE_RE = /^\[(?:digest of page, goal: .*|engine: .*|redirected: .*|… .*)\]$/;

export function findingContent(body: string): string {
  return body
    .split("\n")
    .filter((line) => !FINDING_CHROME_LINE_RE.test(line.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clipAtLine(text: string, maxChars: number): string {
  if (latinEquivalentLength(text) <= maxChars) return text;
  const cut = text.slice(0, latinEquivalentCutIndex(text, maxChars));
  const lineEnd = cut.lastIndexOf("\n");
  return `${(lineEnd >= cut.length * 0.6 ? cut.slice(0, lineEnd) : cut).trimEnd()} …`;
}

/**
 * One block per source, labeled with its citation id, each clipped to its
 * water-filled share of `pool` (Latin-character equivalents) — every source
 * the run read stays visible.
 */
export function renderSourceFindings(
  sources: ReadonlyArray<{ url: string }>,
  findingsByUrl: ReadonlyMap<string, string>,
  pool: number
): string {
  const entries = sources.map((source, index) => ({
    label: `S${index + 1}`,
    host: progressHostLabel(source.url),
    content: findingContent(findingsByUrl.get(source.url) ?? "")
  }));
  const headers = entries.map((entry) => `### ${entry.label} · ${entry.host}`);
  const contentPool = pool - headers.reduce((sum, header) => sum + header.length + 3, 0);
  // The floor never oversubscribes a small pool: many sources share it evenly.
  const floor = Math.min(
    MIN_SOURCE_FINDING_CHARS,
    Math.floor(Math.max(0, contentPool) / Math.max(1, entries.length))
  );
  const grants = waterFillAllocations(
    entries.map((entry) => latinEquivalentLength(entry.content)),
    contentPool,
    floor
  );
  return entries
    .map((entry, index) =>
      entry.content && grants[index]! > 0
        ? `${headers[index]}\n${clipAtLine(entry.content, grants[index]!)}`
        : headers[index]!
    )
    .join("\n\n");
}

export function sourceLine(source: ResearchSource, index: number): string {
  const date = source.publishedAt ? ` (${source.publishedAt.slice(0, 10)})` : "";
  return `[S${index + 1}] ${source.title}${date} — ${source.url}`;
}

export function skippedNote(skipped: SkipCounts): string {
  const parts = [
    skipped.not_relevant ? `${skipped.not_relevant} not relevant` : "",
    skipped.blocked ? `${skipped.blocked} blocked` : "",
    skipped.failed ? `${skipped.failed} failed` : "",
    skipped.off_entity ? `${skipped.off_entity} about another entity` : ""
  ].filter(Boolean);
  return parts.length > 0 ? ` (skipped: ${parts.join(", ")})` : "";
}

export function stopNote(reason: StopReason, timeBudgetMs: number, pageBudget: number): string {
  if (reason === "cancelled") return "Stopped: the run was cancelled — the results are partial.";
  if (reason === "time") {
    return `Stopped at the ${Math.round(timeBudgetMs / 60_000)}-minute time budget — the results are partial.`;
  }
  return `Reached the ${pageBudget}-page reading budget.`;
}

export function runReportMarkdown(input: {
  topic: string;
  focus: string;
  entity: string;
  today: string;
  queries: readonly string[];
  sources: readonly ResearchSource[];
  confidenceLine: string;
  evidence: string;
  /** The corrected framing the gap planner adopted, when it differs from `topic`. */
  reframedTo?: string;
}): string {
  return [
    `# Deep research: ${input.topic}`,
    "",
    `Date: ${input.today}`,
    ...(input.focus ? [`Focus: ${input.focus}`] : []),
    ...(input.entity ? [`Entity: ${input.entity}`] : []),
    ...(input.reframedTo ? [`Framing corrected to: ${input.reframedTo}`] : []),
    input.confidenceLine,
    "",
    "## Queries run",
    ...input.queries.map((query) => `- ${query}`),
    "",
    "## Sources",
    ...input.sources.map(sourceLine),
    ...(input.evidence ? ["", `## Evidence map`, "", input.evidence] : []),
    ...input.sources.flatMap((source, index) => [
      "",
      `## S${index + 1} · ${source.url}`,
      "",
      findingContent(source.excerpt)
    ]),
    ""
  ].join("\n");
}
