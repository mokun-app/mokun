/**
 * A workspace's memories as one Markdown document a person can read, keep and
 * open in a notes app: every live memory under its category, with its dates,
 * what it replaced and the memories on the same theme as links to their
 * headings (`[[#topic]]`).
 *
 * The document is a view. The database stays the store; nothing reads the file
 * back.
 */

import { formatMemoryNamedDay, formatMemoryRecordedDay } from "./memory-record-format.js";
import { sameFactText } from "./memory-compactor.js";
import type { MemoryService } from "./memory-service.js";
import type { MemoryRecord } from "./types.js";

/** Same-theme memories linked from one entry. */
const MAX_RELATED_LISTED = 5; // @provenance cap
/** Earlier versions listed under one entry, newest first. */
const MAX_EARLIER_LISTED = 5; // @provenance cap
/** Earlier versions read before the same-fact filter picks the ones to list. */
const EARLIER_VERSIONS_READ = 20; // @provenance cap

export interface MemoryExport {
  markdown: string;
  /** Live memories in the document. */
  count: number;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function entryLines(
  memory: MemoryRecord,
  earlier: readonly MemoryRecord[],
  relatedTopics: readonly string[]
): string[] {
  const lines = [`### ${oneLine(memory.topic)}`, "", memory.content.trim(), ""];
  lines.push(`- recorded: ${formatMemoryRecordedDay(memory.createdAt)}`);
  if (memory.validFrom !== undefined) {
    lines.push(`- since: ${formatMemoryNamedDay(memory.validFrom)}`);
  }
  lines.push(`- source: ${memory.source}`);
  if (memory.fromOutsideContent === true) lines.push("- outside content: yes");
  if (memory.tags.length > 0) lines.push(`- tags: ${memory.tags.map(oneLine).join(", ")}`);
  if (relatedTopics.length > 0) {
    lines.push(`- related: ${relatedTopics.map((topic) => `[[#${topic}]]`).join(", ")}`);
  }
  for (const previous of earlier) {
    lines.push(
      `- replaced ${formatMemoryRecordedDay(previous.deletedAt ?? 0)} (recorded ${formatMemoryRecordedDay(previous.createdAt)}): ${oneLine(previous.content)}`
    );
  }
  lines.push("");
  return lines;
}

/** The Markdown document of `workspaceHash`'s live memories, titled `title`, dated `now`. */
export async function exportMemoriesMarkdown(
  service: MemoryService,
  workspaceHash: string,
  title: string,
  now: number = Date.now()
): Promise<MemoryExport> {
  const memories = service.getStore().getAllForWorkspace(workspaceHash);
  const topicOf = new Map(memories.map((memory) => [memory.id, oneLine(memory.topic)]));
  const related = await service.embeddings.relatedTo(
    memories.map((memory) => memory.id),
    [workspaceHash],
    MAX_RELATED_LISTED
  );

  const lines = [
    `# ${oneLine(title)}`,
    "",
    `${memories.length} memories, exported ${formatMemoryRecordedDay(now)}.`,
    ""
  ];
  let category: string | undefined;
  for (const memory of memories) {
    if (memory.category !== category) {
      category = memory.category;
      lines.push(`## ${category}`, "");
    }
    const earlier = service
      .replacedBy(memory.id, EARLIER_VERSIONS_READ)
      .filter((previous) => !sameFactText(previous, memory))
      .slice(0, MAX_EARLIER_LISTED);
    const relatedTopics = (related.get(memory.id) ?? [])
      .map((entry) => topicOf.get(entry.memoryId))
      .filter((topic): topic is string => topic !== undefined && topic !== topicOf.get(memory.id));
    lines.push(...entryLines(memory, earlier, [...new Set(relatedTopics)]));
  }
  return { markdown: `${lines.join("\n").trimEnd()}\n`, count: memories.length };
}
