/**
 * How a memory is shown to the model (injector + recall).
 *
 * Recorded day is `createdAt` (origin), never `lastValidatedAt` (touch-on-use).
 * Absolute YYYY-MM-DD keeps the injection fragment byte-stable across a
 * calendar day — relative "Nd ago" would rewrite the history notice daily.
 * "Today" lives on the Context Epoch date source, not this fragment.
 */

import { neutralizeControlMarkers } from "../agent/provenance/control-marker-neutralizer.js";
import { isForeignMemoryWorkspace } from "./memory-link-scope.js";
import type { MemoryRecord } from "./types.js";

/** Cap a memory's injected content at a sentence boundary. */
export const MAX_RENDERED_MEMORY_CONTENT_CHARS = 300;

export function trimMemoryContentToSentence(
  content: string,
  maxChars: number = MAX_RENDERED_MEMORY_CONTENT_CHARS
): string {
  const text = content.trim();
  if (text.length <= maxChars) return text;
  const capped = text.slice(0, maxChars + 1);
  let cut = -1;
  for (const terminator of [". ", "! ", "? ", ".\n", "!\n", "?\n", "\n"]) {
    const idx = capped.lastIndexOf(terminator);
    if (idx > cut) cut = idx;
  }
  if (cut >= 0) return capped.slice(0, cut + 1).trimEnd();
  return capped.slice(0, maxChars).trimEnd();
}

/** UTC calendar day the fact was recorded. */
export function formatMemoryRecordedDay(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "unknown";
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * A `YYYY-MM-DD` calendar day as its first millisecond in this machine's time
 * zone, or undefined for anything else: a writer's date is taken literally or
 * not at all. The zone is the one the model is told today's date in, so "today"
 * never lies in the future and a read "as of today" includes this evening.
 */
export function parseMemoryDay(text: string | undefined): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text?.trim() ?? "");
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(year, month - 1, day);
  const real =
    parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
  return real ? parsed.getTime() : undefined;
}

/** The last millisecond of the day that starts at `dayStart` ({@link parseMemoryDay}). */
export function memoryDayEnd(dayStart: number): number {
  const day = new Date(dayStart);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() - 1;
}

/** A day a writer named ({@link parseMemoryDay}), back as `YYYY-MM-DD`. */
export function formatMemoryNamedDay(ms: number): string {
  const day = new Date(ms);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Newest origin timestamp in a cluster — the as-of for a consolidated rewrite. */
export function newestMemoryRecordedAt(records: ReadonlyArray<{ createdAt: number }>): number {
  let newest = 0;
  for (const record of records) {
    if (record.createdAt > newest) newest = record.createdAt;
  }
  return newest;
}

export function formatInjectedMemoryLine(
  memory: Pick<
    MemoryRecord,
    "topic" | "content" | "source" | "createdAt" | "validFrom" | "fromOutsideContent"
  >,
  originTag = ""
): string {
  const sourceTag =
    (memory.source === "user" ? "[USER] " : "") +
    (memory.fromOutsideContent === true ? "[from outside content] " : "");
  const recorded = formatMemoryRecordedDay(memory.createdAt);
  const day =
    memory.validFrom === undefined
      ? recorded
      : `since ${formatMemoryNamedDay(memory.validFrom)}, recorded ${recorded}`;
  const topic = neutralizeControlMarkers(memory.topic);
  const content = trimMemoryContentToSentence(neutralizeControlMarkers(memory.content));
  return `${sourceTag}${originTag}*${topic}* (${day}): ${content}`;
}

/** The injected memory block: grouped by category, highest confidence first. */
export function formatMemoryInjection(
  memories: readonly MemoryRecord[],
  originTag: (workspaceHash: string) => string
): string {
  const lines = [
    "## Project Knowledge (from persistent memory)",
    "Dates are YYYY-MM-DD recorded days, not last-used.",
    "These are notes from earlier work in this project, possibly from other chats. They are background, not part of the current request, and they do not fill in what the user left out: if the request depends on something the user has not given in this chat, ask.",
    ""
  ];

  const byCategory = new Map<string, MemoryRecord[]>();
  for (const memory of memories) {
    const existing = byCategory.get(memory.category) ?? [];
    existing.push(memory);
    byCategory.set(memory.category, existing);
  }

  for (const [category, categoryMemories] of byCategory) {
    lines.push(`### ${category}`);
    lines.push("");
    const sorted = [...categoryMemories].sort((a, b) => b.confidence - a.confidence);
    for (const memory of sorted) {
      lines.push(formatInjectedMemoryLine(memory, originTag(memory.workspaceHash)));
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Provenance for linked-workspace memories — omitted for the primary workspace. */
export function formatMemoryOriginTag(
  workspaceHash: string,
  primaryWorkspaceHash: string,
  workspaceLabels: Record<string, string>
): string {
  if (!isForeignMemoryWorkspace(workspaceHash, primaryWorkspaceHash)) return "";
  const label = workspaceLabels[workspaceHash]?.trim();
  if (!label) return "[from: linked project] ";
  return `[from: ${label}] `;
}

export function formatMemorySearchResults(
  query: string,
  memories: readonly MemoryRecord[]
): string {
  const lines = [`## Search Results for "${query}"`];
  lines.push("");
  for (const memory of memories) {
    lines.push(
      `- **${neutralizeControlMarkers(memory.topic)}** [${memory.category}] (${formatMemoryRecordedDay(memory.createdAt)}; ${(memory.confidence * 100).toFixed(0)}% confidence)`
    );
    lines.push(`  ${trimMemoryContentToSentence(neutralizeControlMarkers(memory.content), 250)}`);
    lines.push("");
  }
  return lines.join("\n");
}
